import 'server-only';

import type { NextResponse } from 'next/server';

import type { AuthUserSummary } from '@/features/auth/auth-session.schema';
import { buildCounterQueueErrorResponse } from '@/lib/bff/counter-queue-errors';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import {
  buildUpstreamUrl,
  buildZodValidationErrorResponse as buildCounterValidationErrorResponse,
  executeAuthenticatedJsonFetch,
  executeWithUnauthorizedRetry,
  readJsonBody as readCounterJsonBody,
  requirePortalSession,
  resolveLazyBackendUrl,
} from '@/lib/bff/portal-auth-proxy';

export { buildCounterValidationErrorResponse, readCounterJsonBody };

const COUNTER_STAFF_ROLES = new Set(['COUNTER_STAFF', 'TENANT_ADMIN']);

export type CounterSessionAuthResult =
  | {
      ok: true;
      accessToken: string;
      tenantCode: string;
      session: AuthUserSummary;
    }
  | {
      ok: false;
      response: NextResponse;
    };

/**
 * Enforces an authenticated COUNTER_STAFF or TENANT_ADMIN Tenant Staff session
 * and optional same-origin CSRF protection for Counter Staff BFF Route Handlers.
 * `X-Tenant-Code` is always derived server-side from `session.tenantCode`.
 */
export async function requireCounterSession(
  request: Request,
  options: { requireCsrf?: boolean } = {}
): Promise<CounterSessionAuthResult> {
  return requirePortalSession({
    request,
    requireCsrf: options.requireCsrf,
    allowedRoles: COUNTER_STAFF_ROLES,
    requireTenantCode: true,
    forbiddenMessage: 'Bạn không có quyền thực hiện thao tác này.',
  });
}

export interface ProxyCounterBackendInput {
  path: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH';
  accessToken: string;
  tenantCode: string;
  query?: Record<string, string | undefined>;
  body?: unknown;
}

export type ProxyCounterBackendResult =
  | {
      ok: true;
      status: number;
      payload: unknown;
      dateHeader: string | null;
    }
  | {
      ok: false;
      status: number;
      payload: unknown;
      retryAfterHeader: string | null;
      dateHeader: string | null;
      networkError?: boolean;
      configError?: boolean;
    };

/**
 * Proxies a Counter Staff request to the upstream Spring Boot API, injecting
 * `Authorization` and server-derived `X-Tenant-Code` while exposing the
 * upstream `Date` header for server-clock offset computation.
 * On an upstream 401 (e.g., clock skew), refreshes tokens once and retries.
 */
export async function proxyCounterBackend(
  input: ProxyCounterBackendInput
): Promise<ProxyCounterBackendResult> {
  const backendUrl = resolveLazyBackendUrl();
  if (!backendUrl) {
    return {
      ok: false,
      status: 500,
      payload: null,
      retryAfterHeader: null,
      dateHeader: null,
      configError: true,
    };
  }

  const url = buildUpstreamUrl(backendUrl, input.path, input.query);

  return executeWithUnauthorizedRetry({
    initialAccessToken: input.accessToken,
    executeInitial: () =>
      executeAuthenticatedJsonFetch({
        url,
        method: input.method,
        accessToken: input.accessToken,
        tenantCode: input.tenantCode,
        body: input.body,
        captureDateHeader: true,
      }),
    isAuthorizedSession: (session) =>
      COUNTER_STAFF_ROLES.has(session.primaryRole) && Boolean(session.tenantCode),
    executeRetry: (refreshed) =>
      executeAuthenticatedJsonFetch({
        url,
        method: input.method,
        accessToken: refreshed.tokenData.accessToken,
        tenantCode: refreshed.session.tenantCode as string,
        body: input.body,
        captureDateHeader: true,
      }),
  });
}

/**
 * Translates a failed Counter Staff backend proxy call into a plain Vietnamese BFF
 * error response.
 */
export function buildCounterProxyErrorResponse(
  failure: Extract<ProxyCounterBackendResult, { ok: false }>
): NextResponse {
  if (failure.configError) {
    return buildBffErrorResponse(
      500,
      'SYS_005',
      'Cấu hình máy chủ chưa sẵn sàng. Vui lòng liên hệ quản trị nền tảng.'
    );
  }

  if (failure.networkError) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Không thể kết nối tới máy chủ. Vui lòng thử lại sau.'
    );
  }

  return buildCounterQueueErrorResponse({
    upstreamStatus: failure.status,
    payload: failure.payload,
    retryAfterHeader: failure.retryAfterHeader,
  });
}
