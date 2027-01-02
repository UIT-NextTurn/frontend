import { z } from 'zod';

import {
  clearWidgetClosureToken,
  getWidgetBookingContactToken,
  getWidgetClosureToken,
  getWidgetLookupAttestation,
} from './widget-session-closure';

const WIDGET_SESSION_HEADER_NAME = 'X-NextTurn-Widget-Session';
const WIDGET_LOOKUP_ATTESTATION_HEADER_NAME = 'X-NextTurn-Lookup-Attestation';
const WIDGET_BOOKING_CONTACT_HEADER_NAME = 'X-NextTurn-Booking-Contact';

export type WidgetSessionExpiredReason = 'session_expired' | 'cookie_missing';

type SessionExpiredListener = (reason: WidgetSessionExpiredReason) => void;

const listenersByTenant = new Map<string, Set<SessionExpiredListener>>();

const widgetErrorEnvelopeSchema = z.object({
  success: z.literal(false).optional(),
  errorCode: z.string().optional(),
});

const sessionProbeResponseSchema = z.object({
  success: z.literal(true),
  data: z.object({
    active: z.literal(true),
    cookieActive: z.boolean(),
  }),
});

/**
 * Probes `GET /api/widget/[tenantSlug]/session` strictly with `credentials: 'include'`
 * and without `X-NextTurn-Widget-Session` (binding `?originDomain=` when provided).
 * Clears the closure token immediately when the cookie probe succeeds (`cookieActive: true`).
 */
export async function probeWidgetSessionCookie(
  tenantSlug: string,
  originDomain?: string
): Promise<'cookie' | 'memory'> {
  const query = originDomain ? `?originDomain=${encodeURIComponent(originDomain)}` : '';
  try {
    const probeResponse = await fetch(
      `/api/widget/${encodeURIComponent(tenantSlug)}/session${query}`,
      {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
      }
    );
    if (probeResponse.ok) {
      const probeJson: unknown = await probeResponse.json();
      const parsedProbe = sessionProbeResponseSchema.safeParse(probeJson);
      if (parsedProbe.success && parsedProbe.data.data.cookieActive) {
        clearWidgetClosureToken(tenantSlug);
        return 'cookie';
      }
    }
  } catch {
    return 'memory';
  }
  return 'memory';
}

/**
 * Builds request headers for Widget BFF calls, attaching
 * `X-NextTurn-Widget-Session` and optional `X-NextTurn-Lookup-Attestation`
 * strictly from the module-private closure when active.
 */
export function buildWidgetBffHeaders(
  tenantSlug: string,
  existingHeaders?: HeadersInit,
  appointmentCode?: string
): Headers {
  const headers = new Headers(existingHeaders);
  const closureToken = getWidgetClosureToken(tenantSlug);
  if (closureToken) {
    headers.set(WIDGET_SESSION_HEADER_NAME, closureToken);
  }
  if (appointmentCode) {
    const attestationToken = getWidgetLookupAttestation(tenantSlug, appointmentCode);
    if (attestationToken) {
      headers.set(WIDGET_LOOKUP_ATTESTATION_HEADER_NAME, attestationToken);
    }
  }
  const bookingContactToken = getWidgetBookingContactToken(tenantSlug);
  if (bookingContactToken) {
    headers.set(WIDGET_BOOKING_CONTACT_HEADER_NAME, bookingContactToken);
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

export interface WidgetFetchOptions {
  appointmentCode?: string;
}

/**
 * Executes a Widget BFF request with credentials, injects
 * `X-NextTurn-Widget-Session` (and optional `X-NextTurn-Lookup-Attestation`)
 * from the closure when active, and triggers silent re-handshake listeners
 * when the BFF returns `401 WIDGET_SESSION_EXPIRED`.
 */
export async function widgetFetch(
  tenantSlug: string,
  input: RequestInfo | URL,
  init: RequestInit = {},
  options: WidgetFetchOptions = {}
): Promise<Response> {
  const hadClosureToken = getWidgetClosureToken(tenantSlug) !== null;
  const headers = buildWidgetBffHeaders(tenantSlug, init.headers, options.appointmentCode);

  const response = await fetch(input, {
    credentials: 'include',
    cache: 'no-store',
    ...init,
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
