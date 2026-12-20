import type { ServerResponse } from 'node:http';

import type {
  MockBackendState,
  MockLobbyDisplayRecord,
  MockPublicTicketRecord,
  MockSseController,
} from './mock-backend-types';

function formatSseFrame(id: string, eventName: string, payload: unknown): string {
  return `id: ${id}\nevent: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
}

function buildPublicTicketStreamPayload(ticket: MockPublicTicketRecord): Record<string, unknown> {
  return {
    ticketCode: ticket.ticketCode,
    status: ticket.status,
    currentServingNumber: ticket.currentServingNumber,
    queuePosition: ticket.queuePosition,
    peopleAheadCount: ticket.peopleAheadCount,
    estimatedWaitMinutes: ticket.estimatedWaitMinutes,
    approachingTurnAlert: ticket.approachingTurnAlert,
    counterLabel: ticket.counterLabel,
    alertMessage: null,
    highPriorityCall: ticket.status === 'CALLING',
    vibrateAlert: ticket.status === 'CALLING',
    feedbackToken: ticket.feedbackToken,
    feedbackExpiresAt: ticket.feedbackExpiresAt,
    timestamp: new Date().toISOString(),
    // Intentionally echo PII so E2E verifies browser-side SSE projection strips it.
    customerName: ticket.customerName,
    customerPhone: ticket.customerPhone,
    providerName: ticket.providerName,
  };
}

function isTerminalStatus(status: MockPublicTicketRecord['status']): boolean {
  return status === 'COMPLETED' || status === 'NO_SHOW';
}

/**
 * Deterministic in-process SSE hub for mocked Lobby Display, Tenant Dashboard,
 * and Public Queue Ticket streams.
 */
export function createMockSseHub(): MockSseController {
  const lobbyClients = new Set<ServerResponse>();
  const tenantDashboardClients = new Set<ServerResponse>();
  const ticketClients = new Map<string, Set<ServerResponse>>();
  let eventSeq = 0;

  function nextCursor(): string {
    eventSeq += 1;
    return `boot-e2e:${eventSeq}`;
  }

  function removeTicketClient(ticketCode: string, response: ServerResponse): void {
    const clients = ticketClients.get(ticketCode);
    if (!clients) {
      return;
    }
    clients.delete(response);
    if (clients.size === 0) {
      ticketClients.delete(ticketCode);
    }
  }

  function writeSseHeaders(response: ServerResponse): void {
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    response.flushHeaders();
  }

  return {
    handleLobbyStream(response: ServerResponse, state: MockBackendState): void {
      state.lobbyStreamConnectCount += 1;
      writeSseHeaders(response);
      lobbyClients.add(response);

      const frame = formatSseFrame(nextCursor(), 'INITIAL_DISPLAY', {
        display: state.lobbyDisplay,
      });
      response.write(frame);

      response.on('close', () => {
        lobbyClients.delete(response);
      });
    },

    handleTenantDashboardStream(response: ServerResponse, state: MockBackendState): void {
      state.tenantDashboardStreamConnectCount += 1;
      writeSseHeaders(response);
      tenantDashboardClients.add(response);

      if (state.tenantDashboardInitialEvent) {
        const frame = formatSseFrame(
          nextCursor(),
          'INITIAL_SNAPSHOT',
          state.tenantDashboardInitialEvent
        );
        response.write(frame);
      }

      response.on('close', () => {
        tenantDashboardClients.delete(response);
      });
    },

    handlePublicTicketStream(
      ticketCode: string,
      response: ServerResponse,
      state: MockBackendState
    ): void {
      const prevCount = state.ticketStreamConnectCounts.get(ticketCode) ?? 0;
      state.ticketStreamConnectCounts.set(ticketCode, prevCount + 1);

      const ticket = state.tickets.get(ticketCode);
      if (!ticket) {
        response.writeHead(404, { 'Content-Type': 'application/json' });
        response.end(
          JSON.stringify({
            success: false,
            errorCode: 'TICKET_001',
            message: 'Ticket not found',
          })
        );
        return;
      }

      if (state.ticketStreamReturn204.has(ticketCode) || isTerminalStatus(ticket.status)) {
        response.writeHead(204, { 'Cache-Control': 'no-store' });
        response.end();
        return;
      }

      writeSseHeaders(response);
      let clients = ticketClients.get(ticketCode);
      if (!clients) {
        clients = new Set();
        ticketClients.set(ticketCode, clients);
      }
      clients.add(response);

      const frame = formatSseFrame(
        nextCursor(),
        'INITIAL_SNAPSHOT',
        buildPublicTicketStreamPayload(ticket)
      );
      response.write(frame);

      response.on('close', () => {
        removeTicketClient(ticketCode, response);
      });
    },

    emitLobbyEvent(
      eventName: string,
      display: MockLobbyDisplayRecord,
      state: MockBackendState
    ): void {
      state.lobbyDisplay = display;
      const frame = formatSseFrame(nextCursor(), eventName, { display });
      for (const client of lobbyClients) {
        if (!client.writableEnded) {
          client.write(frame);
        }
      }
    },

    emitTenantDashboardEvent(eventName: string, payload: Record<string, unknown>): void {
      const frame = formatSseFrame(nextCursor(), eventName, payload);
      for (const client of tenantDashboardClients) {
        if (!client.writableEnded) {
          client.write(frame);
        }
      }
    },

    emitTicketEvent(
      ticketCode: string,
      eventName: string,
      patch: Partial<MockPublicTicketRecord>,
      state: MockBackendState
    ): void {
      const existing = state.tickets.get(ticketCode);
      if (!existing) {
        return;
      }
      const updated: MockPublicTicketRecord = {
        ...existing,
        ...patch,
      };
      state.tickets.set(ticketCode, updated);

      const clients = ticketClients.get(ticketCode);
      if (!clients) {
        return;
      }
      const frame = formatSseFrame(
        nextCursor(),
        eventName,
        buildPublicTicketStreamPayload(updated)
      );
      for (const client of clients) {
        if (!client.writableEnded) {
          client.write(frame);
        }
      }
    },

    closeTicketStreams(ticketCode: string): void {
      const clients = ticketClients.get(ticketCode);
      if (!clients) {
        return;
      }
      for (const client of clients) {
        if (!client.writableEnded) {
          client.end();
        }
      }
      ticketClients.delete(ticketCode);
    },

    async waitForLobbyClient(timeoutMs = 10_000): Promise<void> {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (lobbyClients.size > 0) {
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error('Timed out waiting for Lobby Display SSE client to connect.');
    },

    async waitForTenantDashboardClient(timeoutMs = 10_000): Promise<void> {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (tenantDashboardClients.size > 0) {
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error('Timed out waiting for Tenant Dashboard SSE client to connect.');
    },

    async waitForTicketClient(ticketCode: string, timeoutMs = 10_000): Promise<void> {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if ((ticketClients.get(ticketCode)?.size ?? 0) > 0) {
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error(`Timed out waiting for Public Queue Ticket SSE client for ${ticketCode}.`);
    },

    getLobbyClientCount(): number {
      return lobbyClients.size;
    },

    getTenantDashboardClientCount(): number {
      return tenantDashboardClients.size;
    },

    getTicketClientCount(ticketCode: string): number {
      return ticketClients.get(ticketCode)?.size ?? 0;
    },

    closeAll(): void {
      for (const client of lobbyClients) {
        if (!client.writableEnded) {
          client.end();
        }
      }
      lobbyClients.clear();

      for (const client of tenantDashboardClients) {
        if (!client.writableEnded) {
          client.end();
        }
      }
      tenantDashboardClients.clear();

      for (const clients of ticketClients.values()) {
        for (const client of clients) {
          if (!client.writableEnded) {
            client.end();
          }
        }
      }
      ticketClients.clear();
      eventSeq = 0;
    },
  };
}
