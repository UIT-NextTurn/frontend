import 'server-only';

import type { NextResponse } from 'next/server';
import type { z } from 'zod';

import type { AuthUserSummary } from '@/features/auth/auth-session.schema';
import {
  refreshBffSessionAfterUnauthorized,
  resolveBffSessionCookies,
} from '@/lib/bff/auth-token-proxy';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { buildCounterQueueErrorResponse } from '@/lib/bff/counter-queue-errors';
import { getServerEnv, ServerEnvError } from '@/lib/env';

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
 * and optional same-origin CSRF protection for Counter BFF Route Handlers.
 * `X-Tenant-Code` is always derived server-side from `session.tenantCode`.
 */
export async function requireCounterSession(
  request: Request,
  options: { requireCsrf?: boolean } = {}
): Promise<CounterSessionAuthResult> {
  if (options.requireCsrf) {
    const csrfFailure = enforceCsrfProtection(request);
    if (csrfFailure) {
      return { ok: false, response: csrfFailure };
    }
  }

  const resolved = await resolveBffSessionCookies();
  if (!resolved.ok) {
    return resolved;
  }

  const { accessToken, session } = resolved;
  if (!COUNTER_STAFF_ROLES.has(session.primaryRole) || !session.tenantCode) {
    return {
      ok: false,
      response: buildBffErrorResponse(403, 'SYS_009', 'Bạn không có quyền thực hiện thao tác này.'),
    };
  }

  return {
    ok: true,
    accessToken,
    tenantCode: session.tenantCode,
    session,
  };
}

export interface ProxyCounterBackendInput {
  path: string;
  method: 'GET' | 'POST' | 'PUT';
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

async function executeCounterBackendFetch(
  url: string,
  method: ProxyCounterBackendInput['method'],
  accessToken: string,
  tenantCode: string,
  body: unknown
): Promise<ProxyCounterBackendResult> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${accessToken}`,
    'X-Tenant-Code': tenantCode,
  };

  const init: RequestInit = {
    method,
    headers,
    cache: 'no-store',
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  try {
    const response = await fetch(url, init);
    const retryAfterHeader = response.headers.get('retry-after');
    const dateHeader = response.headers.get('date');
    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        payload,
        retryAfterHeader,
        dateHeader,
      };
    }

    return {
      ok: true,
      status: response.status,
      payload,
      dateHeader,
    };
  } catch {
    return {
      ok: false,
      status: 502,
      payload: null,
      retryAfterHeader: null,
      dateHeader: null,
      networkError: true,
    };
  }
}

/**
 * Proxies a Counter Staff request to the upstream Spring Boot API, injecting
 * `Authorization` and server-derived `X-Tenant-Code` while exposing the
 * upstream `Date` header for server-clock offset computation.
 * On an upstream 401 (e.g., clock skew), refreshes tokens once and retries.
 */
export async function proxyCounterBackend(
  input: ProxyCounterBackendInput
): Promise<ProxyCounterBackendResult> {
  let backendUrl: string;
  try {
    backendUrl = getServerEnv().backendUrl;
  } catch (error) {
    if (error instanceof ServerEnvError) {
      return {
        ok: false,
        status: 500,
        payload: null,
        retryAfterHeader: null,
        dateHeader: null,
        configError: true,
      };
    }
    throw error;
  }

  const url = new URL(`${backendUrl}${input.path}`);
  if (input.query) {
    for (const [key, value] of Object.entries(input.query)) {
      if (value !== undefined && value !== '') {
        url.searchParams.set(key, value);
      }
    }
  }

  const firstAttempt = await executeCounterBackendFetch(
    url.toString(),
    input.method,
    input.accessToken,
    input.tenantCode,
    input.body
  );

  if (!firstAttempt.ok && firstAttempt.status === 401 && !firstAttempt.networkError) {
    const refreshed = await refreshBffSessionAfterUnauthorized(input.accessToken);
    if (
      refreshed &&
      COUNTER_STAFF_ROLES.has(refreshed.session.primaryRole) &&
      refreshed.session.tenantCode
    ) {
      return executeCounterBackendFetch(
        url.toString(),
        input.method,
        refreshed.tokenData.accessToken,
        refreshed.session.tenantCode,
        input.body
      );
    }
  }

  return firstAttempt;
}

/**
 * Translates a failed Counter backend proxy call into a plain Vietnamese BFF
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

/**
 * Safely parses a JSON request body, returning null if malformed.
 */
export async function readCounterJsonBody(request: Request): Promise<unknown | null> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

/**
 * Formats a failed Zod parse into a standardized `400 SYS_002` BFF response
 * carrying a `data: Record<string, string>` field-error map.
 */
export function buildCounterValidationErrorResponse(
  error: z.ZodError,
  message: string
): NextResponse {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === 'string' && !fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }

  return buildBffErrorResponse(400, 'SYS_002', message, { data: fieldErrors });
}
