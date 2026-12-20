import { parseBackendTimestamp } from '@/lib/bff/timestamp';

/**
 * Parses an upstream server clock value as UTC. Accepts the TRK-01 backend
 * timestamp shapes plus RFC 1123 HTTP `Date` headers and ISO-8601 strings.
 */
export function parseServerTimeUtc(value: string | null | undefined): Date | null {
  if (!value) {
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  const backendParsed = parseBackendTimestamp(trimmed);
  if (backendParsed) {
    return backendParsed;
  }

  const epochMs = Date.parse(trimmed);
  return Number.isNaN(epochMs) ? null : new Date(epochMs);
}

/**
 * Converts an upstream HTTP `Date` response header into the ISO UTC string
 * returned as `serverTimeUtc` by Counter BFF read routes.
 */
export function normalizeServerTimeFromDateHeader(
  dateHeader: string | null | undefined
): string | null {
  const parsed = parseServerTimeUtc(dateHeader);
  return parsed ? parsed.toISOString() : null;
}

/**
 * Computes `serverClockOffsetMs = serverNow - clientNow` from `serverTimeUtc`.
 * Returns null when the upstream clock is unavailable.
 */
export function computeServerClockOffsetMs(
  serverTimeUtc: string | null | undefined,
  clientNowMs: number = Date.now()
): number | null {
  const serverNow = parseServerTimeUtc(serverTimeUtc);
  if (!serverNow) {
    return null;
  }

  return serverNow.getTime() - clientNowMs;
}

/**
 * Returns the server-adjusted current time in epoch milliseconds, falling back
 * to the raw client clock when the offset is unavailable.
 */
export function resolveServerAdjustedNowMs(
  serverClockOffsetMs: number | null,
  clientNowMs: number = Date.now()
): number {
  return clientNowMs + (serverClockOffsetMs ?? 0);
}

/**
 * Formats the shared UTC `workDate` query value (`YYYY-MM-DD`) for today's
 * tickets fetch.
 */
export function toUtcWorkDate(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}
