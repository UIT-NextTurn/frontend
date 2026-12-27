import 'server-only';

import { NextResponse } from 'next/server';

import type { AuthUserSummary } from '@/features/auth/auth-session.schema';
import {
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
  mapBackendErrorEnvelope,
  parseBackendSuccessEnvelope,
} from '@/lib/bff/envelope';
import {
  buildUpstreamUrl,
  executeAuthenticatedJsonFetch,
  executeWithUnauthorizedRetry,
  requirePortalSession,
} from '@/lib/bff/portal-auth-proxy';

const PLATFORM_ADMIN_ROLES = new Set(['SUPERADMIN']);

export interface PlatformAdminBffSuccess {
  ok: true;
  accessToken: string;
  session: AuthUserSummary;
  backendUrl: string;
}

export interface PlatformAdminBffFailure {
  ok: false;
  response: NextResponse;
}

export type PlatformAdminBffAuthResult = PlatformAdminBffSuccess | PlatformAdminBffFailure;

export interface ProxyPlatformAdminBackendInput {
  auth: Pick<PlatformAdminBffSuccess, 'backendUrl' | 'accessToken'>;
  path: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  query?: Record<string, string | undefined> | URLSearchParams;
  body?: unknown;
}

export type ProxyPlatformAdminBackendResult =
  | {
      ok: true;
      status: number;
      payload: unknown;
      noContent?: boolean;
    }
  | {
      ok: false;
      status: number;
      payload: unknown;
      retryAfterHeader: string | null;
      networkError?: boolean;
      invalidJson?: boolean;
    };

export interface PlatformAdminDomainErrorOverride {
  status: number;
  message: string;
  extra?: Record<string, unknown>;
}

export interface BuildPlatformAdminProxyErrorOptions {
  networkErrorMessage: string;
  invalidJsonMessage: string;
  domainErrorOverrides?: Record<string, PlatformAdminDomainErrorOverride>;
}

/**
 * Verifies that the current BFF request carries an authenticated
 * `Platform Administrator` (`SUPERADMIN`) session and a configured backend URL.
 */
export async function requirePlatformAdminBff(): Promise<PlatformAdminBffAuthResult> {
  return requirePortalSession({
    allowedRoles: PLATFORM_ADMIN_ROLES,
    forbiddenMessage: 'Bạn không có quyền truy cập khu vực Quản trị viên nền tảng.',
    resolveBackendUrl: {
      configErrorMessage: 'Nền tảng quản trị chưa sẵn sàng. Vui lòng thử lại sau.',
    },
  });
}

/**
 * Proxies a Platform Administrator request to the upstream Spring Boot API
 * with `cache: 'no-store'`, `credentials: 'omit'`, `Accept: 'application/json'`,
 * and the authenticated Bearer token.
 * On an upstream 401 (e.g., clock skew), refreshes tokens once and retries.
 */
export async function proxyPlatformAdminBackend(
  input: ProxyPlatformAdminBackendInput
): Promise<ProxyPlatformAdminBackendResult> {
  const url = buildUpstreamUrl(input.auth.backendUrl, input.path, input.query);

  return executeWithUnauthorizedRetry({
    initialAccessToken: input.auth.accessToken,
    executeInitial: () =>
      executeAuthenticatedJsonFetch({
        url,
        method: input.method,
        accessToken: input.auth.accessToken,
        body: input.body,
        credentialsOmit: true,
        handleNoContent: true,
        invalidJsonPolicy: 'error',
        networkErrorStatus: 503,
      }),
    isAuthorizedSession: (session) => PLATFORM_ADMIN_ROLES.has(session.primaryRole),
    executeRetry: (refreshed) =>
      executeAuthenticatedJsonFetch({
        url,
        method: input.method,
        accessToken: refreshed.tokenData.accessToken,
        body: input.body,
        credentialsOmit: true,
        handleNoContent: true,
        invalidJsonPolicy: 'error',
        networkErrorStatus: 503,
      }),
  });
}

/**
 * Translates a failed `proxyPlatformAdminBackend` result into a standardized
 * Vietnamese BFF JSON error response, preserving `503 SYS_001` network errors,
 * `502`/`503 SYS_001` invalid-JSON errors, optional domain error-code overrides,
 * and `buildMappedBackendErrorResponse`.
 */
export function buildPlatformAdminProxyErrorResponse(
  failure: Extract<ProxyPlatformAdminBackendResult, { ok: false }>,
  options: BuildPlatformAdminProxyErrorOptions
): NextResponse {
  if (failure.networkError) {
    return buildBffErrorResponse(503, 'SYS_001', options.networkErrorMessage);
  }

  if (failure.invalidJson) {
    return buildBffErrorResponse(
      failure.status === 503 ? 503 : 502,
      'SYS_001',
      options.invalidJsonMessage
    );
  }

  if (options.domainErrorOverrides) {
    const mapped = mapBackendErrorEnvelope({
      upstreamStatus: failure.status,
      payload: failure.payload,
      retryAfterHeader: failure.retryAfterHeader,
    });

    if (Object.prototype.hasOwnProperty.call(options.domainErrorOverrides, mapped.errorCode)) {
      const override = options.domainErrorOverrides[mapped.errorCode];
      return buildBffErrorResponse(
        override.status,
        mapped.errorCode,
        override.message,
        override.extra
      );
    }
  }

  return buildMappedBackendErrorResponse({
    upstreamStatus: failure.status,
    payload: failure.payload,
    retryAfterHeader: failure.retryAfterHeader,
  });
}

/**
 * Unwraps a backend success envelope when present and returns a `no-store`
 * JSON success response for Platform Admin BFF routes.
 */
export function buildPlatformAdminSuccessResponse(
  payload: unknown,
  status: number = 200
): NextResponse {
  const envelope = parseBackendSuccessEnvelope(payload);
  const data = envelope ? envelope.data : payload;

  return NextResponse.json(
    {
      success: true,
      data,
    },
    {
      status,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
