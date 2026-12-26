import type { SseRecoveryPolicy } from './lifecycle';
import { isRecord, readBoolean, readNumber, readString } from './projection';

/** Same-origin Public Queue Ticket stream path (ADR-0002). */
export const PUBLIC_TICKET_STREAM_PATH = '/api/v1/public/tickets';

/** Same-origin BFF path for the one Public Queue Ticket REST snapshot. */
export const PUBLIC_TICKET_SNAPSHOT_PATH = '/api/public/tickets';

/** Named frames the Public Queue Ticket stream can deliver, including the fallback name. */
export const PUBLIC_TICKET_STREAM_EVENT_NAMES = [
  'INITIAL_SNAPSHOT',
  'TICKET_ISSUED',
  'TICKET_CALLED',
  'TICKET_RECALLED',
  'TICKET_SERVING',
  'TICKET_COMPLETED',
  'TICKET_AUTO_COMPLETED',
  'TICKET_NO_SHOW',
  'queue-progress',
] as const;

/** The five Queue Ticket states the public contract can carry. */
export const PUBLIC_TICKET_STATUSES = [
  'WAITING',
  'CALLING',
  'SERVING',
  'COMPLETED',
  'NO_SHOW',
] as const;

export type PublicTicketStatus = (typeof PUBLIC_TICKET_STATUSES)[number];

/** Final states close the stream instead of reconnecting. */
export const TERMINAL_TICKET_STATUSES = ['COMPLETED', 'NO_SHOW'] as const;

export type TerminalTicketStatus = (typeof TERMINAL_TICKET_STATUSES)[number];

const PUBLIC_TICKET_STATUS_SET: ReadonlySet<string> = new Set(PUBLIC_TICKET_STATUSES);
const TERMINAL_TICKET_STATUS_SET: ReadonlySet<string> = new Set(TERMINAL_TICKET_STATUSES);

/** Narrows an arbitrary value to a Public Queue Ticket status. */
export function isPublicTicketStatus(value: unknown): value is PublicTicketStatus {
  return typeof value === 'string' && PUBLIC_TICKET_STATUS_SET.has(value);
}

/** Reports whether a Queue Ticket status ends the stream. */
export function isTerminalTicketStatus(value: unknown): value is TerminalTicketStatus {
  return typeof value === 'string' && TERMINAL_TICKET_STATUS_SET.has(value);
}

/** The ticket projection a live frame or the one recovery snapshot may render. */
export interface PublicTicketSnapshot {
  ticketCode: string;
  status: PublicTicketStatus;
  currentServingNumber: string | null;
  queuePosition: number | null;
  peopleAheadCount: number | null;
  estimatedWaitMinutes: number | null;
  approachingTurnAlert: boolean | null;
  counterLabel: string | null;
  alertMessage: string | null;
  highPriorityCall: boolean | null;
  vibrateAlert: boolean | null;
  feedbackToken: string | null;
  feedbackExpiresAt: string | null;
  timestamp: string | null;
}

/** The Tenant and Queue Ticket identity used by every public ticket URL. */
export interface PublicTicketContext {
  tenantCode: string;
  ticketCode: string;
  ticketAccessToken?: string | null;
}

/**
 * Builds the Public Queue Ticket stream URL on the current origin.
 * Includes the optional signed `ticketAccessToken` capability token when held
 * by the active customer so completion events can carry `feedbackToken`.
 */
export function buildPublicTicketStreamUrl(
  { tenantCode, ticketCode, ticketAccessToken }: PublicTicketContext,
  cursor: string | null = null
): string {
  const search = new URLSearchParams({ tenantCode });
  if (cursor) {
    search.set('lastEventId', cursor);
  }
  if (ticketAccessToken && ticketAccessToken.trim().length > 0) {
    search.set('ticketAccessToken', ticketAccessToken.trim());
  }

  return `${PUBLIC_TICKET_STREAM_PATH}/${encodeURIComponent(ticketCode)}/stream?${search.toString()}`;
}

/** Builds the single REST snapshot URL used to disambiguate an unexpected CLOSED. */
export function buildPublicTicketSnapshotUrl({
  tenantCode,
  ticketCode,
}: PublicTicketContext): string {
  const search = new URLSearchParams({ tenantCode });
  return `${PUBLIC_TICKET_SNAPSHOT_PATH}/${encodeURIComponent(ticketCode)}?${search.toString()}`;
}

/**
 * Appends the held cursor to an existing stream URL. An empty cursor keeps the
 * cold-start URL without a `lastEventId` parameter.
 */
export function withPublicTicketCursor(url: string, cursor: string | null): string {
  if (!cursor) {
    return url;
  }

  const parsed = new URL(url, 'http://localhost');
  parsed.searchParams.set('lastEventId', cursor);
  return url.startsWith('/')
    ? `${parsed.pathname}${parsed.search}${parsed.hash}`
    : parsed.toString();
}

function readPublicTicketStatus(value: unknown): PublicTicketStatus | null {
  return isPublicTicketStatus(value) ? value : null;
}

/**
 * Projects a raw live frame or REST ticket onto the public allowlist. Customer
 * and staff identity, internal ids, and any other unknown field are dropped.
 */
export function readPublicTicketSnapshot(value: unknown): PublicTicketSnapshot | null {
  if (!isRecord(value)) {
    return null;
  }

  const ticketCode = readString(value, 'ticketCode');
  const status = readPublicTicketStatus(value.status);
  if (!ticketCode || ticketCode.trim().length === 0 || !status) {
    return null;
  }

  return {
    ticketCode,
    status,
    currentServingNumber: readString(value, 'currentServingNumber'),
    queuePosition: readNumber(value, 'queuePosition'),
    peopleAheadCount: readNumber(value, 'peopleAheadCount'),
    estimatedWaitMinutes: readNumber(value, 'estimatedWaitMinutes'),
    approachingTurnAlert: readBoolean(value, 'approachingTurnAlert'),
    counterLabel: readString(value, 'counterLabel'),
    alertMessage: readString(value, 'alertMessage'),
    highPriorityCall: readBoolean(value, 'highPriorityCall'),
    vibrateAlert: readBoolean(value, 'vibrateAlert'),
    feedbackToken: readString(value, 'feedbackToken'),
    feedbackExpiresAt: readString(value, 'feedbackExpiresAt'),
    timestamp: readString(value, 'timestamp'),
  };
}

/** Unwraps the backend/BFF `data` envelope before projecting the ticket. */
export function readPublicTicketSnapshotFromRestPayload(
  value: unknown
): PublicTicketSnapshot | null {
  if (isRecord(value) && isRecord(value.data)) {
    return readPublicTicketSnapshot(value.data);
  }

  return readPublicTicketSnapshot(value);
}

export interface PublicTicketStreamUpdate {
  isReset: boolean;
  payload: unknown;
}

/**
 * Applies one stream frame to the Public Queue Ticket surface. A frame with a
 * valid projection replaces the card; a reset or changed boot epoch without one
 * clears the card instead of retaining the pre-reset ticket.
 */
export function applyPublicTicketStreamUpdate(
  previous: PublicTicketSnapshot | null,
  update: PublicTicketStreamUpdate
): PublicTicketSnapshot | null {
  const ticket = readPublicTicketSnapshot(update.payload);
  if (ticket) {
    return ticket;
  }

  return update.isReset ? null : previous;
}

export type PublicTicketSnapshotFetcher = (
  context: PublicTicketContext
) => Promise<PublicTicketSnapshot>;

/**
 * Fetches the one REST snapshot used to tell a terminal `204` apart from a
 * transport failure. The same-origin BFF Route Handler needs no credentials,
 * and the response is projected before it reaches component state.
 */
export async function fetchPublicTicketSnapshot({
  tenantCode,
  ticketCode,
  ticketAccessToken,
}: PublicTicketContext): Promise<PublicTicketSnapshot> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (ticketAccessToken && ticketAccessToken.trim().length > 0) {
    headers['X-Ticket-Access-Token'] = ticketAccessToken.trim();
  }

  const response = await fetch(buildPublicTicketSnapshotUrl({ tenantCode, ticketCode }), {
    method: 'GET',
    cache: 'no-store',
    credentials: 'omit',
    headers,
  });

  if (!response.ok) {
    throw new Error(`Public ticket snapshot request failed with status ${response.status}.`);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error('Public ticket snapshot response was not valid JSON.');
  }

  const snapshot = readPublicTicketSnapshotFromRestPayload(payload);
  if (!snapshot) {
    throw new Error('Public ticket snapshot response contained an invalid ticket.');
  }

  return snapshot;
}

export interface PublicTicketRecoveryPolicyOptions {
  tenantCode: string;
  ticketCode: string;
  ticketAccessToken?: string | null;
  fetchSnapshot?: PublicTicketSnapshotFetcher;
  onSnapshot?: (snapshot: PublicTicketSnapshot) => void;
}

export interface PublicTicketRecoveryPolicy extends SseRecoveryPolicy {
  /** Manual `Làm mới` restores the single-snapshot budget for a fresh episode. */
  reset(): void;
}

/**
 * Public Queue Ticket recovery from ISS-005 §3: the first unexpected CLOSED
 * runs exactly one REST snapshot. A terminal snapshot stops in `terminal`; an
 * active snapshot schedules one reconnect carrying the held cursor, or a cold
 * start when the cursor is empty. A failed snapshot, a second CLOSED in the
 * same episode, or any later CLOSED settles to `lost` without another fetch.
 */
export function createPublicTicketRecoveryPolicy({
  tenantCode,
  ticketCode,
  ticketAccessToken,
  fetchSnapshot = fetchPublicTicketSnapshot,
  onSnapshot,
}: PublicTicketRecoveryPolicyOptions): PublicTicketRecoveryPolicy {
  let snapshotAttempted = false;

  return {
    reset() {
      snapshotAttempted = false;
    },

    async onClosed({ closedCount, cursor, url }) {
      if (snapshotAttempted || closedCount > 1) {
        return { action: 'lost' };
      }

      snapshotAttempted = true;

      let snapshot: PublicTicketSnapshot;
      try {
        snapshot = await fetchSnapshot(
          ticketAccessToken
            ? { tenantCode, ticketCode, ticketAccessToken }
            : { tenantCode, ticketCode }
        );
      } catch {
        return { action: 'lost' };
      }

      onSnapshot?.(snapshot);

      if (isTerminalTicketStatus(snapshot.status)) {
        return { action: 'terminal' };
      }

      return {
        action: 'reconnect',
        delayMs: 0,
        url: withPublicTicketCursor(url, cursor),
      };
    },
  };
}
