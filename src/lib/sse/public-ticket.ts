import type { SseRecoveryPolicy } from './lifecycle';

/** Same-origin Public Queue Ticket stream path (ADR-0002). */
export const PUBLIC_TICKET_STREAM_PATH = '/api/v1/public/tickets';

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

/**
 * Builds the unauthenticated Public Queue Ticket stream URL on the current
 * origin. The ticket code is the bearer credential and the tenant code
 * selects the Tenant.
 */
export function buildPublicTicketStreamUrl(
  tenantCode: string,
  ticketCode: string,
  cursor: string | null = null
): string {
  const search = new URLSearchParams({ tenantCode });
  if (cursor) {
    search.set('lastEventId', cursor);
  }

  return `${PUBLIC_TICKET_STREAM_PATH}/${encodeURIComponent(ticketCode)}/stream?${search.toString()}`;
}

/** Builds the single REST snapshot URL used to disambiguate an unexpected CLOSED. */
export function buildPublicTicketSnapshotUrl(tenantCode: string, ticketCode: string): string {
  const search = new URLSearchParams({ tenantCode });
  return `${PUBLIC_TICKET_STREAM_PATH}/${encodeURIComponent(ticketCode)}?${search.toString()}`;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === 'string' ? value : null;
}

function readNumber(record: Record<string, unknown>, key: string): number | null {
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readBoolean(record: Record<string, unknown>, key: string): boolean | null {
  const value = record[key];
  return typeof value === 'boolean' ? value : null;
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
  const status = value.status;
  if (!ticketCode || ticketCode.trim().length === 0 || !isPublicTicketStatus(status)) {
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

export interface PublicTicketSnapshotContext {
  tenantCode: string;
  ticketCode: string;
}

export type PublicTicketSnapshotFetcher = (
  context: PublicTicketSnapshotContext
) => Promise<PublicTicketSnapshot>;

/**
 * Fetches the one REST snapshot used to tell a terminal `204` apart from a
 * transport failure. The same-origin public endpoint needs no credentials, and
 * the response is projected before it reaches component state.
 */
export async function fetchPublicTicketSnapshot({
  tenantCode,
  ticketCode,
}: PublicTicketSnapshotContext): Promise<PublicTicketSnapshot> {
  const response = await fetch(buildPublicTicketSnapshotUrl(tenantCode, ticketCode), {
    method: 'GET',
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
    },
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
        snapshot = await fetchSnapshot({ tenantCode, ticketCode });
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
