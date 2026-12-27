import 'server-only';

import type { NextResponse } from 'next/server';

import type { AuthUserSummary } from '@/features/auth/auth-session.schema';
import {
  backendErrorEnvelopeSchema,
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
} from '@/lib/bff/envelope';
import {
  buildUpstreamUrl,
  buildZodValidationErrorResponse,
  executeAuthenticatedJsonFetch,
  executeWithUnauthorizedRetry,
  readJsonBody,
  requirePortalSession,
  resolveLazyBackendUrl,
} from '@/lib/bff/portal-auth-proxy';

export { buildZodValidationErrorResponse, readJsonBody };

const TENANT_ADMIN_ROLES = new Set(['TENANT_ADMIN']);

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
  return requirePortalSession({
    request,
    requireCsrf: options.requireCsrf,
    allowedRoles: TENANT_ADMIN_ROLES,
    requireTenantCode: true,
    forbiddenMessage: 'Bạn không có quyền thực hiện thao tác này.',
  });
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

function isAuthorizedTenantAdminSession(session: AuthUserSummary): boolean {
  return TENANT_ADMIN_ROLES.has(session.primaryRole) && Boolean(session.tenantCode);
}

/**
 * Proxies a Tenant Administrator request to the upstream Spring Boot API,
 * injecting `Authorization` and server-derived `X-Tenant-Code`.
 * On an upstream 401 (e.g., clock skew), refreshes tokens once and retries.
 */
export async function proxyTenantBackend(
  input: ProxyTenantBackendInput
): Promise<ProxyTenantBackendResult> {
  const backendUrl = resolveLazyBackendUrl();
  if (!backendUrl) {
    return {
      ok: false,
      status: 500,
      payload: null,
      retryAfterHeader: null,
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
      }),
    isAuthorizedSession: isAuthorizedTenantAdminSession,
    executeRetry: (refreshed) =>
      executeAuthenticatedJsonFetch({
        url,
        method: input.method,
        accessToken: refreshed.tokenData.accessToken,
        tenantCode: refreshed.session.tenantCode as string,
        body: input.body,
      }),
  });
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
  const backendUrl = resolveLazyBackendUrl();
  if (!backendUrl) {
    return {
      ok: false,
      status: 500,
      payload: null,
      retryAfterHeader: null,
      configError: true,
    };
  }

  const url = buildUpstreamUrl(backendUrl, input.path, input.query);

  return executeWithUnauthorizedRetry({
    initialAccessToken: input.accessToken,
    executeInitial: () =>
      executeTenantBackendDownloadFetch(url, input.accessToken, input.tenantCode),
    isAuthorizedSession: isAuthorizedTenantAdminSession,
    executeRetry: (refreshed) =>
      executeTenantBackendDownloadFetch(
        url,
        refreshed.tokenData.accessToken,
        refreshed.session.tenantCode as string
      ),
  });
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
