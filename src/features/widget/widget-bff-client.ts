import { z } from 'zod';

import { clearWidgetClosureToken, getWidgetClosureToken } from './widget-session-closure';

export const WIDGET_SESSION_HEADER_NAME = 'X-NextTurn-Widget-Session';

export type WidgetSessionExpiredReason = 'session_expired' | 'cookie_missing';

type SessionExpiredListener = (reason: WidgetSessionExpiredReason) => void;

const listenersByTenant = new Map<string, Set<SessionExpiredListener>>();

const widgetErrorEnvelopeSchema = z.object({
  success: z.literal(false).optional(),
  errorCode: z.string().optional(),
});

/**
 * Builds request headers for Widget BFF calls, attaching
 * `X-NextTurn-Widget-Session` strictly from the module-private closure when
 * third-party cookies are blocked.
 */
export function buildWidgetBffHeaders(tenantSlug: string, existingHeaders?: HeadersInit): Headers {
  const headers = new Headers(existingHeaders);
  const closureToken = getWidgetClosureToken(tenantSlug);
  if (closureToken) {
    headers.set(WIDGET_SESSION_HEADER_NAME, closureToken);
  }
  return headers;
}

/**
 * Registers a listener notified whenever a Widget BFF call observes
 * `401 WIDGET_SESSION_EXPIRED` for `tenantSlug`.
 */
export function subscribeWidgetSessionExpired(
  tenantSlug: string,
  listener: SessionExpiredListener
): () => void {
  let listeners = listenersByTenant.get(tenantSlug);
  if (!listeners) {
    listeners = new Set();
    listenersByTenant.set(tenantSlug, listeners);
  }
  listeners.add(listener);

  return () => {
    const activeListeners = listenersByTenant.get(tenantSlug);
    if (!activeListeners) {
      return;
    }
    activeListeners.delete(listener);
    if (activeListeners.size === 0) {
      listenersByTenant.delete(tenantSlug);
    }
  };
}

function notifyWidgetSessionExpired(tenantSlug: string, reason: WidgetSessionExpiredReason): void {
  const listeners = listenersByTenant.get(tenantSlug);
  if (!listeners) {
    return;
  }
  for (const listener of [...listeners]) {
    listener(reason);
  }
}

/**
 * Executes a Widget BFF request with `credentials: 'include'`, injects
 * `X-NextTurn-Widget-Session` from the closure when active, and triggers
 * silent re-handshake listeners when the BFF returns `401 WIDGET_SESSION_EXPIRED`.
 */
export async function widgetFetch(
  tenantSlug: string,
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const hadClosureToken = getWidgetClosureToken(tenantSlug) !== null;
  const headers = buildWidgetBffHeaders(tenantSlug, init.headers);

  const response = await fetch(input, {
    ...init,
    credentials: 'include',
    cache: 'no-store',
    headers,
  });

  if (response.status === 401) {
    let errorCode: string | undefined;
    try {
      const target = typeof response.clone === 'function' ? response.clone() : response;
      const payload: unknown = await target.json();
      const parsed = widgetErrorEnvelopeSchema.safeParse(payload);
      if (parsed.success) {
        errorCode = parsed.data.errorCode;
      }
    } catch {
      errorCode = undefined;
    }

    if (errorCode === 'WIDGET_SESSION_EXPIRED') {
      clearWidgetClosureToken(tenantSlug);
      notifyWidgetSessionExpired(
        tenantSlug,
        hadClosureToken ? 'session_expired' : 'cookie_missing'
      );
    }
  }

  return response;
}

/**
 * Revokes the current Widget session via `POST /api/widget/[tenantSlug]/logout`
 * and clears the module-private closure token immediately.
 */
export async function logoutWidgetSession(tenantSlug: string): Promise<void> {
  const headers = buildWidgetBffHeaders(tenantSlug);
  clearWidgetClosureToken(tenantSlug);

  try {
    await fetch(`/api/widget/${encodeURIComponent(tenantSlug)}/logout`, {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      headers,
    });
  } catch {
    // Closure token is already cleared; ignore transient network errors on logout.
  }
}
