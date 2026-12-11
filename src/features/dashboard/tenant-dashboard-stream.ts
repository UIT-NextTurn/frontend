import type { SseRecoveryPolicy } from '@/lib/sse/lifecycle';

/** Same-origin BFF route that runs the Tenant Dashboard SSE bootstrap. */
export const TENANT_DASHBOARD_BOOTSTRAP_PATH = '/api/dashboard/overview/bootstrap';

/** Same-origin authenticated Tenant Dashboard stream path (ADR-0002). */
export const TENANT_DASHBOARD_STREAM_PATH = '/api/v1/dashboard/overview/stream';

/** Where a `401` bootstrap response sends the browser when no override is supplied. */
export const DEFAULT_TENANT_DASHBOARD_LOGIN_PATH = '/login';

/** Named frames the Tenant Dashboard stream can deliver. */
export const TENANT_DASHBOARD_STREAM_EVENT_NAMES = [
  'INITIAL_SNAPSHOT',
  'TICKET_ISSUED',
  'TICKET_SERVING',
  'TICKET_COMPLETED',
  'TICKET_NO_SHOW',
  'APPOINTMENT_CANCELLED',
  'FEEDBACK_SUBMITTED',
  'SESSION_REVOKED',
] as const;

/**
 * Classification of one Tenant Dashboard BFF bootstrap `POST`.
 *
 * `rate-limited` and `unavailable` are surfaced separately so the resilience
 * ticket can add `Retry-After` and backoff handling without changing callers.
 */
export type TenantDashboardBootstrapResult =
  | { outcome: 'ready' }
  | { outcome: 'unauthorized' }
  | { outcome: 'rejected' }
  | { outcome: 'rate-limited' }
  | { outcome: 'unavailable'; status?: number };

export type TenantDashboardBootstrap = () => Promise<TenantDashboardBootstrapResult>;

export type TenantDashboardNavigate = (path: string) => void;

/** Default browser navigation used by the hook and the recovery policy. */
export function defaultTenantDashboardNavigate(path: string): void {
  if (typeof window !== 'undefined') {
    window.location.assign(path);
  }
}

/**
 * Runs the BFF bootstrap and classifies the response. The browser never receives
 * the `streamToken`: the BFF response is `204` and the `nt_stream_session`
 * cookie travels through `Set-Cookie` on this same-origin request.
 */
export async function bootstrapTenantDashboardStream(
  fetchImpl: typeof fetch = fetch
): Promise<TenantDashboardBootstrapResult> {
  let response: Response;
  try {
    response = await fetchImpl(TENANT_DASHBOARD_BOOTSTRAP_PATH, {
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
  } catch {
    return { outcome: 'unavailable' };
  }

  if (response.status >= 200 && response.status < 300) {
    return { outcome: 'ready' };
  }

  if (response.status === 401) {
    return { outcome: 'unauthorized' };
  }

  if (response.status === 429) {
    return { outcome: 'rate-limited' };
  }

  if (response.status >= 400 && response.status < 500) {
    return { outcome: 'rejected' };
  }

  return { outcome: 'unavailable', status: response.status };
}

export interface TenantDashboardRecoveryOptions {
  loginPath?: string;
  bootstrap?: TenantDashboardBootstrap;
  navigate?: TenantDashboardNavigate;
}

/**
 * Recovers an authenticated Dashboard stream after a native `CLOSED`:
 *
 * - `2XX` bootstrap reopens a cold-start `EventSource` with credentials.
 * - `401` routes to `loginPath` once and stops recovery.
 * - `403` and every other non-`429` `4XX` settle to `lost` without retry.
 *
 * `429`, network, and `5XX` budgets belong to the dashboard resilience ticket.
 */
export function createTenantDashboardRecoveryPolicy({
  loginPath = DEFAULT_TENANT_DASHBOARD_LOGIN_PATH,
  bootstrap = bootstrapTenantDashboardStream,
  navigate = defaultTenantDashboardNavigate,
}: TenantDashboardRecoveryOptions = {}): SseRecoveryPolicy {
  return {
    onClosed: async () => {
      const result = await bootstrap();

      switch (result.outcome) {
        case 'ready':
          return { action: 'reconnect', delayMs: 0 };
        case 'unauthorized':
          navigate(loginPath);
          return { action: 'lost' };
        case 'rejected':
        case 'rate-limited':
        case 'unavailable':
          return { action: 'lost' };
      }
    },
  };
}
