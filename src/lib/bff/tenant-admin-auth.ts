import 'server-only';

import type { NextResponse } from 'next/server';
import type { z } from 'zod';

import type { AuthUserSummary } from '@/features/auth/auth-session.schema';
import {
  refreshBffSessionAfterUnauthorized,
  resolveBffSessionCookies,
} from '@/lib/bff/auth-token-proxy';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import {
  backendErrorEnvelopeSchema,
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
} from '@/lib/bff/envelope';
import { getServerEnv, ServerEnvError } from '@/lib/env';

export type TenantAdminAuthResult =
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
 * Enforces an authenticated TENANT_ADMIN session and optional same-origin CSRF
 * protection for state-changing BFF Route Handlers under `/api/tenant/*`.
 * `X-Tenant-Code` is always derived server-side from `session.tenantCode`.
 */
export async function requireTenantAdminSession(
  request: Request,
  options: { requireCsrf?: boolean } = {}
): Promise<TenantAdminAuthResult> {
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
  if (session.primaryRole !== 'TENANT_ADMIN' || !session.tenantCode) {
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

export interface ProxyTenantBackendInput {
  path: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  accessToken: string;
  tenantCode: string;
  query?: Record<string, string | undefined>;
  body?: unknown;
}

export type ProxyTenantBackendResult =
  | {
      ok: true;
      status: number;
      payload: unknown;
    }
  | {
      ok: false;
      status: number;
      payload: unknown;
      retryAfterHeader: string | null;
      networkError?: boolean;
      configError?: boolean;
    };

async function executeTenantBackendFetch(
  url: string,
  method: ProxyTenantBackendInput['method'],
  accessToken: string,
  tenantCode: string,
  body: unknown
): Promise<ProxyTenantBackendResult> {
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
      };
    }

    return {
      ok: true,
      status: response.status,
      payload,
    };
  } catch {
    return {
      ok: false,
      status: 502,
      payload: null,
      retryAfterHeader: null,
      networkError: true,
    };
  }
}

/**
 * Proxies a Tenant Administrator request to the upstream Spring Boot API,
 * injecting `Authorization` and server-derived `X-Tenant-Code`.
 * On an upstream 401 (e.g., clock skew), refreshes tokens once and retries.
 */
export async function proxyTenantBackend(
  input: ProxyTenantBackendInput
): Promise<ProxyTenantBackendResult> {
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

  const firstAttempt = await executeTenantBackendFetch(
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
      refreshed.session.primaryRole === 'TENANT_ADMIN' &&
      refreshed.session.tenantCode
    ) {
      return executeTenantBackendFetch(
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

export interface ProxyTenantBackendDownloadInput {
  path: string;
  accessToken: string;
  tenantCode: string;
  query?: Record<string, string | undefined>;
}

export type ProxyTenantBackendDownloadResult =
  | {
      ok: true;
      status: number;
      body: ArrayBuffer;
      contentType: string | null;
      contentDisposition: string | null;
    }
  | {
      ok: false;
      status: number;
      payload: unknown;
      retryAfterHeader: string | null;
      networkError?: boolean;
      configError?: boolean;
    };

async function executeTenantBackendDownloadFetch(
  url: string,
  accessToken: string,
  tenantCode: string
): Promise<ProxyTenantBackendDownloadResult> {
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: '*/*',
        Authorization: `Bearer ${accessToken}`,
        'X-Tenant-Code': tenantCode,
      },
      cache: 'no-store',
    });
    const retryAfterHeader = response.headers.get('retry-after');

    if (!response.ok) {
      let payload: unknown = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      return {
        ok: false,
        status: response.status,
        payload,
        retryAfterHeader,
      };
    }

    const body = await response.arrayBuffer();
    return {
      ok: true,
      status: response.status,
      body,
      contentType: response.headers.get('content-type'),
      contentDisposition: response.headers.get('content-disposition'),
    };
  } catch {
    return {
      ok: false,
      status: 502,
      payload: null,
      retryAfterHeader: null,
      networkError: true,
    };
  }
}

/**
 * Proxies a Tenant Administrator binary download request to the upstream Spring
 * Boot API, preserving upstream download headers while injecting auth and tenant
 * headers server-side.
 */
export async function proxyTenantBackendDownload(
  input: ProxyTenantBackendDownloadInput
): Promise<ProxyTenantBackendDownloadResult> {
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

  const firstAttempt = await executeTenantBackendDownloadFetch(
    url.toString(),
    input.accessToken,
    input.tenantCode
  );

  if (!firstAttempt.ok && firstAttempt.status === 401 && !firstAttempt.networkError) {
    const refreshed = await refreshBffSessionAfterUnauthorized(input.accessToken);
    if (
      refreshed &&
      refreshed.session.primaryRole === 'TENANT_ADMIN' &&
      refreshed.session.tenantCode
    ) {
      return executeTenantBackendDownloadFetch(
        url.toString(),
        refreshed.tokenData.accessToken,
        refreshed.session.tenantCode
      );
    }
  }

  return firstAttempt;
}

/**
 * Reads an upstream error envelope's errorCode and raw message for domain-specific mapping.
 */
export function readUpstreamError(payload: unknown): {
  errorCode: string | undefined;
  rawMessage: string | undefined;
} {
  const parsed = backendErrorEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    return { errorCode: undefined, rawMessage: undefined };
  }
  return {
    errorCode: parsed.data.errorCode,
    rawMessage: parsed.data.message,
  };
}

/**
 * Maps a failed `proxyTenantBackend` call into a standardized Vietnamese BFF JSON response,
 * with optional per-errorCode message overrides.
 */
export function buildTenantProxyErrorResponse(
  failure: Extract<ProxyTenantBackendResult, { ok: false }>,
  domainMessages: Record<string, (rawMessage: string | undefined) => string> = {}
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

  const { errorCode, rawMessage } = readUpstreamError(failure.payload);
  if (errorCode && Object.prototype.hasOwnProperty.call(domainMessages, errorCode)) {
    const message = domainMessages[errorCode](rawMessage);
    return buildMappedBackendErrorResponse(
      {
        upstreamStatus: failure.status,
        payload: failure.payload,
        retryAfterHeader: failure.retryAfterHeader,
      },
      { message }
    );
  }

  return buildMappedBackendErrorResponse({
    upstreamStatus: failure.status,
    payload: failure.payload,
    retryAfterHeader: failure.retryAfterHeader,
  });
}

/**
 * Safely parses a JSON request body, returning null if malformed.
 */
export async function readJsonBody(request: Request): Promise<unknown | null> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

/**
 * Formats a failed Zod parse into a standardized `400 SYS_002` BFF response
 * carrying a `data: Record<string, string>` field-error map for React Hook Form.
 */
export function buildZodValidationErrorResponse(error: z.ZodError, message: string): NextResponse {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === 'string' && !fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }

  return buildBffErrorResponse(400, 'SYS_002', message, { data: fieldErrors });
}
