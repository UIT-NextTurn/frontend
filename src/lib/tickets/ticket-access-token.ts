const STORAGE_PREFIX = 'nt.ticketAccess.v1';

function buildKey(tenantCode: string, ticketCode: string): string {
  return `${STORAGE_PREFIX}:${tenantCode.trim().toLowerCase()}:${ticketCode.trim().toUpperCase()}`;
}

/**
 * Stores a signed per-ticket capability token in tab-scoped `sessionStorage`
 * so the active walk-in or recovered customer can authorize ticket-holder
 * fields (such as one-time CSAT `feedbackToken`) without persisting credentials
 * across browser sessions.
 */
export function saveTicketAccessToken(
  tenantCode: string,
  ticketCode: string,
  token: string | null | undefined
): void {
  if (typeof window === 'undefined' || !token || token.trim().length === 0) {
    return;
  }
  if (tenantCode.trim().length === 0 || ticketCode.trim().length === 0) {
    return;
  }
  try {
    window.sessionStorage.setItem(buildKey(tenantCode, ticketCode), token.trim());
  } catch {
    // Ignore storage quota or private-mode access errors.
  }
}

/**
 * Reads a transient per-ticket capability token from `sessionStorage`, or
 * returns `null` when unavailable.
 */
export function readTicketAccessToken(tenantCode: string, ticketCode: string): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  if (tenantCode.trim().length === 0 || ticketCode.trim().length === 0) {
    return null;
  }
  try {
    const raw = window.sessionStorage.getItem(buildKey(tenantCode, ticketCode));
    return raw && raw.trim().length > 0 ? raw.trim() : null;
  } catch {
    return null;
  }
}

/** Removes a transient per-ticket capability token from `sessionStorage`. */
export function clearTicketAccessToken(tenantCode: string, ticketCode: string): void {
  if (typeof window === 'undefined') {
    return;
  }
  if (tenantCode.trim().length === 0 || ticketCode.trim().length === 0) {
    return;
  }
  try {
    window.sessionStorage.removeItem(buildKey(tenantCode, ticketCode));
  } catch {
    // Ignore storage access errors.
  }
}
