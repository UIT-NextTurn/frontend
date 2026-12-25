import type { SseRecoveryPolicy } from './lifecycle';
import { isPublicTicketStatus, type PublicTicketStatus } from './public-ticket';
import { isRecord, readNumber, readString } from './projection';

/** Same-origin public Lobby Display stream path (ADR-0002). */
export const LOBBY_STREAM_PATH = '/api/v1/public/queue/display/stream';

/** Named frames the Lobby stream can deliver, including the fallback name. */
export const LOBBY_STREAM_EVENT_NAMES = [
  'INITIAL_DISPLAY',
  'TICKET_CALLED',
  'TICKET_RECALLED',
  'TICKET_SERVING',
  'TICKET_COMPLETED',
  'TICKET_AUTO_COMPLETED',
  'TICKET_NO_SHOW',
  'lobby-update',
] as const;

/** Lobby recreates its EventSource after 1 s, 2 s, and 4 s. */
export const LOBBY_RECOVERY_DELAYS_MS = [1_000, 2_000, 4_000] as const;

/** After the retry budget is spent the Lobby retries every 60 s indefinitely. */
export const LOBBY_LOST_RETRY_DELAY_MS = 60_000;

/** A Lobby card carrying only the fields the board may render or order by. */
export interface LobbyTicket {
  ticketCode: string;
  serviceName: string;
  counterLabel: string | null;
  status: PublicTicketStatus | null;
  recallCount: number | null;
  calledAt: string | null;
  servedAt: string | null;
}

/** The projected Lobby board state; customer identity is never carried. */
export interface LobbyDisplay {
  tenantCode: string | null;
  workDate: string | null;
  callingTickets: LobbyTicket[];
  servingTickets: LobbyTicket[];
  generatedAt: string | null;
}

export interface LobbyStreamUpdate {
  isReset: boolean;
  payload: unknown;
}

/**
 * Builds the unauthenticated Lobby stream URL on the current origin. The
 * browser-native connection carries the tenant code as a query parameter.
 */
export function buildLobbyStreamUrl(tenantCode: string): string {
  const search = new URLSearchParams({ tenantCode });
  return `${LOBBY_STREAM_PATH}?${search.toString()}`;
}

/**
 * Lobby has no bootstrap and no manual refresh: recreate at 1 s, 2 s, and 4 s,
 * then stay in `lost` while retrying every 60 seconds indefinitely.
 */
export function createLobbyRecoveryPolicy(): SseRecoveryPolicy {
  return {
    onClosed: ({ closedCount }) => {
      const delayMs = LOBBY_RECOVERY_DELAYS_MS[closedCount - 1];
      if (delayMs !== undefined) {
        return { action: 'reconnect', delayMs };
      }

      return { action: 'lost', retryDelayMs: LOBBY_LOST_RETRY_DELAY_MS };
    },
  };
}

function readTicketStatus(record: Record<string, unknown>): PublicTicketStatus | null {
  const status = readString(record, 'status');
  return isPublicTicketStatus(status) ? status : null;
}

function readTicket(value: unknown): LobbyTicket | null {
  if (!isRecord(value)) {
    return null;
  }

  const ticketCode = readString(value, 'ticketCode');
  const serviceName = readString(value, 'serviceName');
  if (!ticketCode || !serviceName) {
    return null;
  }

  return {
    ticketCode,
    serviceName,
    counterLabel: readString(value, 'counterLabel'),
    status: readTicketStatus(value),
    recallCount: readNumber(value, 'recallCount'),
    calledAt: readString(value, 'calledAt'),
    servedAt: readString(value, 'servedAt'),
  };
}

function readTicketList(value: unknown): LobbyTicket[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const tickets: LobbyTicket[] = [];
  for (const row of value) {
    const ticket = readTicket(row);
    if (ticket) {
      tickets.push(ticket);
    }
  }
  return tickets;
}

/**
 * Projects a raw Lobby Display payload onto the board allowlist. Fields outside
 * the allowlist, including customer identity, are dropped rather than merged.
 */
export function readLobbyDisplay(value: unknown): LobbyDisplay | null {
  if (!isRecord(value)) {
    return null;
  }

  return {
    tenantCode: readString(value, 'tenantCode'),
    workDate: readString(value, 'workDate'),
    callingTickets: readTicketList(value.callingTickets),
    servingTickets: readTicketList(value.servingTickets),
    generatedAt: readString(value, 'generatedAt'),
  };
}

/** Reads the full display snapshot carried by a Lobby stream payload. */
export function readLobbyDisplayFromPayload(payload: unknown): LobbyDisplay | null {
  if (!isRecord(payload)) {
    return null;
  }

  return readLobbyDisplay(payload.display);
}

/**
 * Reads the affected ticket carried by a Lobby stream payload through the
 * public `LobbyTicket` allowlist, dropping unknown fields and customer PII.
 */
export function readLobbyTicketFromPayload(payload: unknown): LobbyTicket | null {
  if (!isRecord(payload)) {
    return null;
  }

  return readTicket(payload.ticket);
}

/** Reads the optional announcement message carried by a Lobby stream payload. */
export function readLobbyAnnouncementFromPayload(payload: unknown): string | null {
  if (!isRecord(payload)) {
    return null;
  }

  return readString(payload, 'announcementMessage');
}

/**
 * Applies one stream frame to the board. A frame that carries a display
 * replaces the board wholesale; a reset without a display clears it.
 */
export function applyLobbyStreamUpdate(
  previous: LobbyDisplay | null,
  update: LobbyStreamUpdate
): LobbyDisplay | null {
  const display = readLobbyDisplayFromPayload(update.payload);
  if (display) {
    return display;
  }

  return update.isReset ? null : previous;
}
