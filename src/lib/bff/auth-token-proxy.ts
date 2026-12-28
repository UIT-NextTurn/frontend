import 'server-only';

import { LRUCache } from 'lru-cache';
import { NextResponse } from 'next/server';
import { z } from 'zod';

import {
  type AuthUserSummary,
  authUserSummarySchema,
  type BackendAuthTokenData,
  backendAuthTokenDataSchema,
  computePortalDestination,
} from '@/features/auth/auth-session.schema';
import {
  clearPostLoginNextCookie,
  clearServerSessionCookies,
  clearSessionCookies,
  getServerAuthCookies,
  isJwtExpired,
  setServerSessionCookies,
  setSessionCookies,
} from '@/lib/auth/session-cookies';
import { resolvePostLoginDestination } from '@/lib/auth/login-redirect';
import { buildBffErrorResponse, buildMappedAuthErrorResponse } from '@/lib/bff/envelope';
import { getServerEnv } from '@/lib/env';

const backendTokenSuccessSchema = z.object({
  success: z.literal(true),
  data: backendAuthTokenDataSchema,
});

const RECENTLY_REFRESHED_TTL_MS = 5_000;
export const MAX_RECENTLY_REFRESHED_TOKENS = 10_000;
const RECENTLY_REFRESHED_STORE_SYMBOL = Symbol.for('nextturn.bff.recentlyRefreshedAccessTokens');
const inFlightRefreshes = new Map<string, Promise<RefreshServerSessionResult>>();

interface GlobalWithRecentlyRefreshedStore {
  [RECENTLY_REFRESHED_STORE_SYMBOL]?: LRUCache<string, number>;
}

function getRecentlyRefreshedStore(): LRUCache<string, number> {
  const globalObject = globalThis as GlobalWithRecentlyRefreshedStore;
  if (!globalObject[RECENTLY_REFRESHED_STORE_SYMBOL]) {
    globalObject[RECENTLY_REFRESHED_STORE_SYMBOL] = new LRUCache<string, number>({
      max: MAX_RECENTLY_REFRESHED_TOKENS,
      ttl: RECENTLY_REFRESHED_TTL_MS,
    });
  }
  return globalObject[RECENTLY_REFRESHED_STORE_SYMBOL];
}

export interface ProxyAuthTokenOptions {
  endpointPath: '/api/v1/auth/token' | '/api/v1/auth/refresh';
  requestBody: Record<string, string>;
  clearCookiesPolicy: 'always' | 'auth-rejected';
  savedNextPath?: string | null;
  clearPostLoginNext?: boolean;
}

export interface RefreshServerSessionSuccess {
  ok: true;
  tokenData: BackendAuthTokenData;
  session: AuthUserSummary;
  redirectPath: string;
}

export interface RefreshServerSessionFailure {
  ok: false;
  reason: 'config' | 'network' | 'invalid-json' | 'upstream-error' | 'invalid-payload';
  status: number;
  shouldClearCookies: boolean;
  upstreamStatus?: number;
  payload?: unknown;
  retryAfterHeader?: string | null;
  invalidPayloadMessage?: string;
}

export type RefreshServerSessionResult = RefreshServerSessionSuccess | RefreshServerSessionFailure;

export function markRecentlyRefreshedAccessToken(
  accessToken: string,
  nowMs: number = Date.now()
): void {
  getRecentlyRefreshedStore().set(accessToken, nowMs + RECENTLY_REFRESHED_TTL_MS);
}

export function isRecentlyRefreshedAccessToken(
  accessToken: string,
  nowMs: number = Date.now()
): boolean {
  const store = getRecentlyRefreshedStore();
  const expiresAt = store.get(accessToken);
  if (expiresAt === undefined) {
    return false;
  }
  if (expiresAt <= nowMs) {
    store.delete(accessToken);
    return false;
  }
  return true;
}

/**
 * Clears the in-memory recently-refreshed access token cache (for tests).
 */
export function resetRecentlyRefreshedAccessTokens(): void {
  getRecentlyRefreshedStore().clear();
}

function maybeClearCookies(
  response: NextResponse,
  policy: ProxyAuthTokenOptions['clearCookiesPolicy'],
  status: number
): NextResponse {
  if (policy === 'always' || status === 401 || status === 403) {
    clearSessionCookies(response);
  }

  return response;
}

async function executeAuthTokenRequest(
  endpointPath: '/api/v1/auth/token' | '/api/v1/auth/refresh',
  requestBody: Record<string, string>
): Promise<RefreshServerSessionResult> {
  let backendUrl: string;
  try {
    backendUrl = getServerEnv().backendUrl;
  } catch {
    return {
      ok: false,
      reason: 'config',
      status: 503,
      shouldClearCookies: false,
    };
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${backendUrl}${endpointPath}`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(requestBody),
    });
  } catch {
    return {
      ok: false,
      reason: 'network',
      status: 503,
      shouldClearCookies: false,
    };
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    const status = upstream.status === 503 ? 503 : 502;
    return {
      ok: false,
      reason: 'invalid-json',
      status,
      shouldClearCookies: false,
      upstreamStatus: upstream.status,
    };
  }

  if (!upstream.ok) {
    const status = upstream.status;
    return {
      ok: false,
      reason: 'upstream-error',
      status,
      shouldClearCookies: status === 401 || status === 403,
      upstreamStatus: status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    };
  }

  const verifiedToken = backendTokenSuccessSchema.safeParse(payload);
  if (!verifiedToken.success) {
    return {
      ok: false,
      reason: 'invalid-payload',
      status: 502,
      shouldClearCookies: false,
      invalidPayloadMessage: 'Dữ liệu phiên đăng nhập không hợp lệ.',
    };
  }

  const tokenData = verifiedToken.data.data;
  const redirectPath = computePortalDestination(tokenData.primaryRole, tokenData.tenantCode);
  const parsedSummary = authUserSummarySchema.safeParse({
    userId: tokenData.userId,
    email: tokenData.email,
    fullName: tokenData.fullName?.trim() || tokenData.email,
    primaryRole: tokenData.primaryRole,
    roles: tokenData.roles,
    tenantCode: tokenData.tenantCode?.trim() ?? null,
  });

  if (!redirectPath || !parsedSummary.success) {
    return {
      ok: false,
      reason: 'invalid-payload',
      status: 502,
      shouldClearCookies: false,
      invalidPayloadMessage: 'Thiếu thông tin cơ sở hoặc vai trò hợp lệ cho phiên đăng nhập.',
    };
  }

  return {
    ok: true,
    tokenData,
    session: parsedSummary.data,
    redirectPath,
  };
}

/**
 * Calls `POST /api/v1/auth/refresh` on the backend, validates the token response,
 * and deduplicates concurrent in-flight refreshes per refresh token in memory.
 */
export function refreshServerSession(refreshToken: string): Promise<RefreshServerSessionResult> {
  const existing = inFlightRefreshes.get(refreshToken);
  if (existing) {
    return existing;
  }

  const refreshPromise = executeAuthTokenRequest('/api/v1/auth/refresh', {
    refreshToken,
  }).finally(() => {
    if (inFlightRefreshes.get(refreshToken) === refreshPromise) {
      inFlightRefreshes.delete(refreshToken);
    }
  });

  inFlightRefreshes.set(refreshToken, refreshPromise);
  return refreshPromise;
}

export type ResolvedBffSessionResult =
  | {
      ok: true;
      accessToken: string;
      session: AuthUserSummary;
      refreshed: boolean;
    }
  | {
      ok: false;
      response: NextResponse;
    };

/**
 * Reads server auth cookies for a BFF Route Handler and transparently refreshes
 * missing or expired access tokens using `nt_refresh_token`. Persists rotated
 * cookies onto the outgoing response on success, clears cookies only on 401/403
 * rejection, and preserves cookies on transient 5xx/network outages.
 */
export async function resolveBffSessionCookies(): Promise<ResolvedBffSessionResult> {
  const { accessToken, refreshToken, session } = await getServerAuthCookies();

  if (accessToken && !isJwtExpired(accessToken) && session) {
    return {
      ok: true,
      accessToken,
      session,
      refreshed: false,
    };
  }

  if (!refreshToken) {
    await clearServerSessionCookies();
    const response = buildBffErrorResponse(
      401,
      'SYS_008',
      'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
    );
    clearSessionCookies(response);
    return { ok: false, response };
  }

  const refreshed = await refreshServerSession(refreshToken);
  if (!refreshed.ok) {
    if (refreshed.shouldClearCookies) {
      await clearServerSessionCookies();
      const response = buildBffErrorResponse(
        401,
        'SYS_008',
        'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
      );
      clearSessionCookies(response);
      return { ok: false, response };
    }

    return {
      ok: false,
      response: buildBffErrorResponse(
        503,
        'SYS_001',
        'Dịch vụ đăng nhập hiện tạm thời gián đoạn. Vui lòng thử lại sau.'
      ),
    };
  }

  await setServerSessionCookies(refreshed.tokenData, refreshed.session);
  markRecentlyRefreshedAccessToken(refreshed.tokenData.accessToken);

  return {
    ok: true,
    accessToken: refreshed.tokenData.accessToken,
    session: refreshed.session,
    refreshed: true,
  };
}

/**
 * Attempts a single server-side session refresh after an upstream 401 response
 * (for example, clock skew on an in-flight access token). Returns the refreshed
 * session when authorized, or `null` when refresh is unavailable, skipped, or fails.
 */
export async function refreshBffSessionAfterUnauthorized(
  failedAccessToken: string
): Promise<RefreshServerSessionSuccess | null> {
  if (isRecentlyRefreshedAccessToken(failedAccessToken)) {
    await clearServerSessionCookies();
    return null;
  }

  let refreshToken: string | null = null;
  try {
    refreshToken = (await getServerAuthCookies()).refreshToken;
  } catch {
    return null;
  }

  if (!refreshToken) {
    await clearServerSessionCookies();
    return null;
  }

  const refreshed = await refreshServerSession(refreshToken);
  if (!refreshed.ok) {
    if (refreshed.shouldClearCookies) {
      await clearServerSessionCookies();
    }
    return null;
  }

  await setServerSessionCookies(refreshed.tokenData, refreshed.session);
  markRecentlyRefreshedAccessToken(refreshed.tokenData.accessToken);
  return refreshed;
}

/**
 * Proxies OIDC token exchange or refresh requests and stores resulting tokens in httpOnly cookies.
 */
export async function proxyAuthTokenExchange({
  endpointPath,
  requestBody,
  clearCookiesPolicy,
  savedNextPath,
  clearPostLoginNext = false,
}: ProxyAuthTokenOptions): Promise<NextResponse> {
  const finalizeResponse = (response: NextResponse): NextResponse => {
    if (clearPostLoginNext) {
      clearPostLoginNextCookie(response);
    }
    return response;
  };

  const result =
    endpointPath === '/api/v1/auth/refresh' && typeof requestBody.refreshToken === 'string'
      ? await refreshServerSession(requestBody.refreshToken)
      : await executeAuthTokenRequest(endpointPath, requestBody);

  if (!result.ok) {
    switch (result.reason) {
      case 'config':
        return finalizeResponse(
          buildBffErrorResponse(
            503,
            'SYS_001',
            'Nền tảng xác thực chưa sẵn sàng. Vui lòng thử lại sau.'
          )
        );
      case 'network':
        return finalizeResponse(
          maybeClearCookies(
            buildBffErrorResponse(
              503,
              'SYS_001',
              'Không thể kết nối đến nền tảng xác thực. Vui lòng thử lại.'
            ),
            clearCookiesPolicy,
            503
          )
        );
      case 'invalid-json':
        return finalizeResponse(
          maybeClearCookies(
            buildBffErrorResponse(
              result.status,
              result.status === 503 ? 'AUTH_011' : 'SYS_001',
              'Phản hồi xác thực không hợp lệ. Vui lòng thử lại.'
            ),
            clearCookiesPolicy,
            result.status
          )
        );
      case 'upstream-error': {
        const errorResponse = buildMappedAuthErrorResponse(
          result.upstreamStatus ?? result.status,
          result.payload,
          result.retryAfterHeader
        );
        return finalizeResponse(
          maybeClearCookies(errorResponse, clearCookiesPolicy, errorResponse.status)
        );
      }
      case 'invalid-payload': {
        const errorResponse = buildBffErrorResponse(
          502,
          'AUTH_012',
          result.invalidPayloadMessage ?? 'Dữ liệu phiên đăng nhập không hợp lệ.'
        );
        clearSessionCookies(errorResponse);
        return finalizeResponse(errorResponse);
      }
    }
  }

  const redirectPath =
    resolvePostLoginDestination(
      result.session.primaryRole,
      result.session.tenantCode,
      savedNextPath
    ) ?? result.redirectPath;

  const response = NextResponse.json(
    {
      success: true,
      data: {
        user: result.session,
        redirectPath,
      },
    },
    { status: 200 }
  );

  setSessionCookies(response, result.tokenData, result.session);
  return finalizeResponse(response);
}
