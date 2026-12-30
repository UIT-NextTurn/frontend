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

export const DEFAULT_TENANT_TIMEZONE = 'UTC';

/**
 * Validates an IANA timezone string using `Intl.DateTimeFormat`, falling back
 * to `DEFAULT_TENANT_TIMEZONE` (`UTC`) when missing, blank, or invalid.
 */
export function resolveValidTimeZone(value: string | null | undefined): string {
  const trimmed = value?.trim();
  if (!trimmed) {
    return DEFAULT_TENANT_TIMEZONE;
  }

  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed });
    return trimmed;
  } catch {
    return DEFAULT_TENANT_TIMEZONE;
  }
}

function formatDatePartsInTimeZone(date: Date, timeZone: string): string | null {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const year = parts.find((part) => part.type === 'year')?.value;
    const month = parts.find((part) => part.type === 'month')?.value;
    const day = parts.find((part) => part.type === 'day')?.value;
    if (year && month && day) {
      return `${year}-${month}-${day}`;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Formats `workDate` (`YYYY-MM-DD`) in the Tenant operational timezone
 * (`UTC` by default, matching backend `TenantTimeUtils`), falling back to `UTC`
 * when `Intl.DateTimeFormat` rejects an invalid timezone string.
 */
export function toTenantWorkDate(
  nowMs: number = Date.now(),
  timeZone: string = DEFAULT_TENANT_TIMEZONE
): string {
  const date = new Date(nowMs);
  const normalizedZone = timeZone.trim() || DEFAULT_TENANT_TIMEZONE;
  const formatted =
    formatDatePartsInTimeZone(date, normalizedZone) ??
    (normalizedZone !== DEFAULT_TENANT_TIMEZONE
      ? formatDatePartsInTimeZone(date, DEFAULT_TENANT_TIMEZONE)
      : null);
  if (formatted) {
    return formatted;
  }

  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
