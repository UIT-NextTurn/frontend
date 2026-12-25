import 'server-only';

import { NextResponse } from 'next/server';

import type { AuthUserSummary } from '@/features/auth/auth-session.schema';
import {
  refreshBffSessionAfterUnauthorized,
  resolveBffSessionCookies,
} from '@/lib/bff/auth-token-proxy';
import {
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
  mapBackendErrorEnvelope,
  parseBackendSuccessEnvelope,
} from '@/lib/bff/envelope';
import { getServerEnv } from '@/lib/env';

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
  const resolved = await resolveBffSessionCookies();
  if (!resolved.ok) {
    return resolved;
  }

  const { accessToken, session } = resolved;
  if (session.primaryRole !== 'SUPERADMIN') {
    return {
      ok: false,
      response: buildBffErrorResponse(
        403,
        'SYS_009',
        'Bạn không có quyền truy cập khu vực Quản trị viên nền tảng.'
      ),
    };
  }

  let backendUrl: string;
  try {
    backendUrl = getServerEnv().backendUrl;
  } catch {
    return {
      ok: false,
      response: buildBffErrorResponse(
        503,
        'SYS_001',
        'Nền tảng quản trị chưa sẵn sàng. Vui lòng thử lại sau.'
      ),
    };
  }

  return {
    ok: true,
    accessToken,
    session,
    backendUrl,
  };
}

async function executePlatformAdminBackendFetch(
  url: string,
  method: ProxyPlatformAdminBackendInput['method'],
  accessToken: string,
  body: unknown
): Promise<ProxyPlatformAdminBackendResult> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${accessToken}`,
  };

  const init: RequestInit = {
    method,
    cache: 'no-store',
    credentials: 'omit',
    headers,
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  let upstream: Response;
  try {
    upstream = await fetch(url, init);
  } catch {
    return {
      ok: false,
      status: 503,
      payload: null,
      retryAfterHeader: null,
      networkError: true,
    };
  }

  if (upstream.status === 204) {
    return {
      ok: true,
      status: 204,
      payload: null,
      noContent: true,
    };
  }

  const retryAfterHeader = upstream.headers.get('retry-after');
  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return {
      ok: false,
      status: upstream.status,
      payload: null,
      retryAfterHeader,
      invalidJson: true,
    };
  }

  if (!upstream.ok) {
    return {
      ok: false,
      status: upstream.status,
      payload,
      retryAfterHeader,
    };
  }

  return {
    ok: true,
    status: upstream.status,
    payload,
  };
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
  const url = new URL(`${input.auth.backendUrl}${input.path}`);
  if (input.query instanceof URLSearchParams) {
    input.query.forEach((value, key) => {
      if (value !== '') {
        url.searchParams.set(key, value);
      }
    });
  } else if (input.query) {
    for (const [key, value] of Object.entries(input.query)) {
      if (value !== undefined && value !== '') {
        url.searchParams.set(key, value);
      }
    }
  }

  const firstAttempt = await executePlatformAdminBackendFetch(
    url.toString(),
    input.method,
    input.auth.accessToken,
    input.body
  );

  if (!firstAttempt.ok && firstAttempt.status === 401 && !firstAttempt.networkError) {
    const refreshed = await refreshBffSessionAfterUnauthorized(input.auth.accessToken);
    if (refreshed && refreshed.session.primaryRole === 'SUPERADMIN') {
      return executePlatformAdminBackendFetch(
        url.toString(),
        input.method,
        refreshed.tokenData.accessToken,
        input.body
      );
    }
  }

  return firstAttempt;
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
