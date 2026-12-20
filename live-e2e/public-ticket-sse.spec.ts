import { expect, test } from '@playwright/test';

import {
  LIVE_E2E_OPT_IN_REASON,
  LIVE_TERMINAL_TICKET_CODE_MISSING_REASON,
  evaluatePublicTicketGateReasons,
  isLiveE2eEnabled,
} from '../src/lib/acceptance/live-gates';
import {
  PUBLIC_TICKET_STREAM_EVENT_NAMES,
  buildPublicTicketStreamUrl,
  createPublicTicketRecoveryPolicy,
  readPublicTicketSnapshotFromRestPayload,
  type PublicTicketSnapshot,
} from '../src/lib/sse/public-ticket';
import {
  fetchBackendJson,
  getLiveBackendOrigin,
  getLiveGateState,
  getLiveTenantCode,
  getLiveTerminalTicketCode,
  getLiveTicketCode,
} from './support/live-staging';
import { parseSseEventId, readSseEvents, type SseEvent } from './support/sse';

const DEFAULT_CAPTURE_TIMEOUT_MS = 15_000;

function readCaptureTimeoutMs(): number {
  const parsed = Number(process.env.NEXTTURN_LIVE_TICKET_CAPTURE_MS ?? '');
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_CAPTURE_TIMEOUT_MS;
}

function isTerminalStatus(status: string): boolean {
  return status === 'COMPLETED' || status === 'NO_SHOW';
}

function isDeltaEvent(event: SseEvent): boolean {
  return event.event !== null && event.event !== 'INITIAL_SNAPSHOT';
}

function isKnownPublicTicketEventName(name: string): boolean {
  return PUBLIC_TICKET_STREAM_EVENT_NAMES.some((allowedName) => allowedName === name);
}

interface LiveTicketSnapshotResult {
  status: number;
  snapshot: PublicTicketSnapshot | null;
}

async function fetchLiveTicketSnapshot(
  backendOrigin: string,
  tenantCode: string,
  ticketCode: string
): Promise<LiveTicketSnapshotResult> {
  const { response, payload } = await fetchBackendJson(
    backendOrigin,
    `/api/v1/public/tickets/${encodeURIComponent(ticketCode)}?tenantCode=${encodeURIComponent(tenantCode)}`,
    { method: 'GET', headers: { Accept: 'application/json' } }
  );
  return {
    status: response.status,
    snapshot: readPublicTicketSnapshotFromRestPayload(payload),
  };
}

function readEventDataRecord(event: SseEvent): Record<string, unknown> {
  let payload: unknown;
  try {
    payload = JSON.parse(event.data) as unknown;
  } catch {
    throw new Error(`SSE event ${event.event ?? '(unnamed)'} did not carry valid JSON data.`);
  }

  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new Error(`SSE event ${event.event ?? '(unnamed)'} data was not a JSON object.`);
  }
  return payload as Record<string, unknown>;
}

test.describe('Live nextturn-dev Public Queue Ticket SSE', () => {
  test.beforeEach(() => {
    test.skip(!isLiveE2eEnabled(), LIVE_E2E_OPT_IN_REASON);
  });

  test('delivers ordered delta frames against nextturn-dev', async () => {
    const gateState = await getLiveGateState();
    const ticketCode = getLiveTicketCode();
    const reasons = evaluatePublicTicketGateReasons({
      env: process.env,
      preflight: gateState.preflight,
      backendCapability: gateState.backendCapability,
      ticketCode,
    });
    if (reasons.length > 0) {
      test.skip(true, reasons.join(' '));
    }

    const backendOrigin = getLiveBackendOrigin();
    const tenantCode = getLiveTenantCode();
    const snapshotResult = await fetchLiveTicketSnapshot(backendOrigin, tenantCode, ticketCode);

    if (snapshotResult.status === 404) {
      test.skip(
        true,
        `Queue Ticket ${ticketCode} was not found on nextturn-dev for tenant ${tenantCode}. Confirm NEXTTURN_LIVE_TICKET_CODE.`
      );
    }
    expect(
      snapshotResult.status,
      `Public Queue Ticket snapshot returned ${snapshotResult.status} for ${ticketCode}`
    ).toBe(200);
    const snapshot = snapshotResult.snapshot;
    if (!snapshot) {
      throw new Error(`Public Queue Ticket snapshot for ${ticketCode} was not a valid ticket.`);
    }

    if (isTerminalStatus(snapshot.status)) {
      test.skip(
        true,
        `Queue Ticket ${ticketCode} is already terminal (${snapshot.status}); set NEXTTURN_LIVE_TICKET_CODE to an active Queue Ticket code for ordered delta verification.`
      );
    }

    const streamUrl = new URL(
      buildPublicTicketStreamUrl({ tenantCode, ticketCode }),
      backendOrigin
    );
    const controller = new AbortController();
    const captureTimeoutMs = readCaptureTimeoutMs();

    try {
      const response = await fetch(streamUrl, {
        method: 'GET',
        headers: { Accept: 'text/event-stream' },
        signal: controller.signal,
      });

      expect(
        response.status,
        `Public Queue Ticket stream returned ${response.status} for ${ticketCode}`
      ).toBe(200);
      expect(response.headers.get('content-type')).toContain('text/event-stream');
      expect(response.headers.get('cache-control')).toContain('no-cache');

      const events = await readSseEvents(response, {
        timeoutMs: captureTimeoutMs,
        shouldStop: (receivedEvents) => receivedEvents.filter(isDeltaEvent).length >= 2,
      });

      const initialEvent = events[0];
      expect(
        initialEvent?.event,
        'Public Queue Ticket stream must start with INITIAL_SNAPSHOT'
      ).toBe('INITIAL_SNAPSHOT');
      expect(events.some((event) => event.retry === 3000)).toBe(true);

      let expectedBootId: string | null = null;
      let previousSequence = -1;
      for (const event of events) {
        if (event.id === null) {
          continue;
        }
        const cursor = parseSseEventId(event.id);
        expect(cursor, `SSE id ${event.id} must match <bootId>.<sequence>`).not.toBeNull();
        if (!cursor) {
          continue;
        }

        if (expectedBootId === null) {
          expectedBootId = cursor.bootId;
          previousSequence = cursor.sequence;
          continue;
        }

        if (cursor.bootId !== expectedBootId) {
          expect(event.event, 'A changed bootId requires an INITIAL_SNAPSHOT reset frame').toBe(
            'INITIAL_SNAPSHOT'
          );
          expectedBootId = cursor.bootId;
          previousSequence = cursor.sequence;
          continue;
        }

        expect(
          cursor.sequence,
          `Public Queue Ticket event ${event.id} arrived out of order after sequence ${previousSequence}`
        ).toBeGreaterThan(previousSequence);
        previousSequence = cursor.sequence;
      }

      const deltaEvents = events.filter(isDeltaEvent);
      if (deltaEvents.length === 0) {
        if (controller.signal.aborted) {
          throw new Error(
            `Public Queue Ticket stream aborted before emitting a delta frame for ${ticketCode}.`
          );
        }
        test.skip(
          true,
          `No delta frames were observed for Queue Ticket ${ticketCode} within ${captureTimeoutMs} ms. Drive the Queue Ticket through a state transition while the spec is connected (or raise NEXTTURN_LIVE_TICKET_CAPTURE_MS) and rerun.`
        );
      }

      for (const delta of deltaEvents) {
        expect(delta.id, `Delta frame ${delta.event ?? ''} must carry an SSE id`).not.toBeNull();
        if (delta.event === null || !isKnownPublicTicketEventName(delta.event)) {
          throw new Error(
            `Unexpected Public Queue Ticket SSE event name: ${delta.event ?? '(none)'}`
          );
        }
        const payload = readEventDataRecord(delta);
        expect(payload.ticketCode, `Delta frame for ${ticketCode} must match the ticket`).toBe(
          ticketCode
        );
        expect(typeof payload.status, 'Delta frame must include a Queue Ticket status').toBe(
          'string'
        );
      }
    } finally {
      controller.abort();
    }
  });

  test('terminal Queue Ticket closes with 204 and does not schedule a reconnect', async () => {
    const gateState = await getLiveGateState();
    const activeTicketCode = getLiveTicketCode();
    const configuredTerminalCode = getLiveTerminalTicketCode();
    const ticketCode = configuredTerminalCode || activeTicketCode;
    const reasons = evaluatePublicTicketGateReasons({
      env: process.env,
      preflight: gateState.preflight,
      backendCapability: gateState.backendCapability,
      ticketCode,
    });
    if (reasons.length > 0) {
      test.skip(true, ticketCode ? reasons.join(' ') : LIVE_TERMINAL_TICKET_CODE_MISSING_REASON);
    }
    if (!ticketCode) {
      throw new Error('Live terminal Queue Ticket code was not resolved.');
    }

    const backendOrigin = getLiveBackendOrigin();
    const tenantCode = getLiveTenantCode();
    const snapshotResult = await fetchLiveTicketSnapshot(backendOrigin, tenantCode, ticketCode);

    if (snapshotResult.status === 404) {
      test.skip(
        true,
        `Queue Ticket ${ticketCode} was not found on nextturn-dev for tenant ${tenantCode}. Confirm NEXTTURN_LIVE_TICKET_CODE or NEXTTURN_LIVE_TERMINAL_TICKET_CODE.`
      );
    }
    expect(
      snapshotResult.status,
      `Public Queue Ticket snapshot returned ${snapshotResult.status} for ${ticketCode}`
    ).toBe(200);
    const snapshot = snapshotResult.snapshot;
    if (!snapshot) {
      throw new Error(`Public Queue Ticket snapshot for ${ticketCode} was not a valid ticket.`);
    }

    if (!isTerminalStatus(snapshot.status)) {
      if (!configuredTerminalCode) {
        test.skip(
          true,
          `Queue Ticket ${ticketCode} is ${snapshot.status}, not terminal. Set NEXTTURN_LIVE_TERMINAL_TICKET_CODE to a COMPLETED or NO_SHOW Queue Ticket code on nextturn-dev to verify the terminal 204 closure.`
        );
      }
      throw new Error(
        `NEXTTURN_LIVE_TERMINAL_TICKET_CODE=${ticketCode} resolved to non-terminal status ${snapshot.status}.`
      );
    }

    const streamUrl = new URL(
      buildPublicTicketStreamUrl({ tenantCode, ticketCode }),
      backendOrigin
    );
    const streamResponse = await fetch(streamUrl, {
      method: 'GET',
      headers: { Accept: 'text/event-stream' },
      signal: AbortSignal.timeout(10_000),
    });
    expect(
      streamResponse.status,
      `Terminal Public Queue Ticket stream for ${ticketCode} must return 204`
    ).toBe(204);
    expect(streamResponse.headers.get('content-type') ?? '').not.toContain('text/event-stream');
    expect(await streamResponse.text()).toBe('');

    let snapshotFetches = 0;
    const policy = createPublicTicketRecoveryPolicy({
      tenantCode,
      ticketCode,
      fetchSnapshot: async ({ tenantCode: contextTenant, ticketCode: contextTicket }) => {
        snapshotFetches += 1;
        const liveSnapshot = await fetchLiveTicketSnapshot(
          backendOrigin,
          contextTenant,
          contextTicket
        );
        if (!liveSnapshot.snapshot) {
          throw new Error(
            `Public Queue Ticket snapshot for ${contextTicket} was not a valid ticket.`
          );
        }
        return liveSnapshot.snapshot;
      },
    });

    const decision = await policy.onClosed({
      closedCount: 1,
      cursor: null,
      url: streamUrl.toString(),
    });
    expect(
      decision,
      'A terminal Public Queue Ticket snapshot must stop recovery without a reconnect'
    ).toEqual({ action: 'terminal' });
    expect(snapshotFetches).toBe(1);
  });
});
