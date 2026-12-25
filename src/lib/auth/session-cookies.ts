import 'server-only';

import { cookies, headers } from 'next/headers';
import type { NextResponse } from 'next/server';

import {
  authUserSummarySchema,
  type AuthUserSummary,
  type BackendAuthTokenData,
  computePortalDestination,
} from '@/features/auth/auth-session.schema';

export const AUTH_COOKIE_NAMES = {
  accessToken: 'nt_access_token',
  refreshToken: 'nt_refresh_token',
  sessionMeta: 'nt_session_meta',
} as const;

export interface ServerAuthCookies {
  accessToken: string | null;
  refreshToken: string | null;
  session: AuthUserSummary | null;
}

function getBaseCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    secure: process.env.NODE_ENV === 'production',
  };
}

/**
 * Normalizes cookie maxAge seconds, returning undefined when absent or non-positive.
 */
export function normalizeMaxAge(seconds: number | undefined): number | undefined {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    return undefined;
  }

  return Math.floor(seconds);
}

/**
 * Writes accessToken, refreshToken, and session metadata into httpOnly cookies.
 */
export function setSessionCookies(
  response: NextResponse,
  tokenData: BackendAuthTokenData,
  summary: AuthUserSummary
): void {
  const baseOptions = getBaseCookieOptions();
  const accessMaxAge = normalizeMaxAge(tokenData.expiresIn);
  const refreshMaxAge = normalizeMaxAge(tokenData.refreshExpiresIn);

  response.cookies.set(AUTH_COOKIE_NAMES.accessToken, tokenData.accessToken, {
    ...baseOptions,
    ...(accessMaxAge ? { maxAge: accessMaxAge } : {}),
  });

  response.cookies.set(AUTH_COOKIE_NAMES.refreshToken, tokenData.refreshToken, {
    ...baseOptions,
    ...(refreshMaxAge ? { maxAge: refreshMaxAge } : {}),
  });

  response.cookies.set(AUTH_COOKIE_NAMES.sessionMeta, JSON.stringify(summary), {
    ...baseOptions,
    ...(refreshMaxAge ? { maxAge: refreshMaxAge } : {}),
  });
}

/**
 * Expires all authentication and session metadata cookies cleanly.
 */
export function clearSessionCookies(response: NextResponse): void {
  const expiredOptions = {
    ...getBaseCookieOptions(),
    maxAge: 0,
    expires: new Date(0),
  };

  response.cookies.set(AUTH_COOKIE_NAMES.accessToken, '', expiredOptions);
  response.cookies.set(AUTH_COOKIE_NAMES.refreshToken, '', expiredOptions);
  response.cookies.set(AUTH_COOKIE_NAMES.sessionMeta, '', expiredOptions);
}

/**
 * Persists refreshed authentication cookies onto the outgoing Route Handler
 * response through Next.js's mutable `cookies()` store when available.
 */
export async function setServerSessionCookies(
  tokenData: BackendAuthTokenData,
  summary: AuthUserSummary
): Promise<void> {
  try {
    const cookieStore = await cookies();
    if (typeof cookieStore.set !== 'function') {
      return;
    }

    const baseOptions = getBaseCookieOptions();
    const accessMaxAge = normalizeMaxAge(tokenData.expiresIn);
    const refreshMaxAge = normalizeMaxAge(tokenData.refreshExpiresIn);

    cookieStore.set(AUTH_COOKIE_NAMES.accessToken, tokenData.accessToken, {
      ...baseOptions,
      ...(accessMaxAge ? { maxAge: accessMaxAge } : {}),
    });

    cookieStore.set(AUTH_COOKIE_NAMES.refreshToken, tokenData.refreshToken, {
      ...baseOptions,
      ...(refreshMaxAge ? { maxAge: refreshMaxAge } : {}),
    });

    cookieStore.set(AUTH_COOKIE_NAMES.sessionMeta, JSON.stringify(summary), {
      ...baseOptions,
      ...(refreshMaxAge ? { maxAge: refreshMaxAge } : {}),
    });
  } catch {
    // Ignore outside a mutable Route Handler request scope (e.g., isolated unit tests).
  }
}

/**
 * Clears all authentication cookies on the outgoing Route Handler response
 * through Next.js's mutable `cookies()` store when available.
 */
export async function clearServerSessionCookies(): Promise<void> {
  try {
    const cookieStore = await cookies();
    if (typeof cookieStore.set !== 'function') {
      return;
    }

    const expiredOptions = {
      ...getBaseCookieOptions(),
      maxAge: 0,
      expires: new Date(0),
    };

    cookieStore.set(AUTH_COOKIE_NAMES.accessToken, '', expiredOptions);
    cookieStore.set(AUTH_COOKIE_NAMES.refreshToken, '', expiredOptions);
    cookieStore.set(AUTH_COOKIE_NAMES.sessionMeta, '', expiredOptions);
  } catch {
    // Ignore outside a mutable Route Handler request scope (e.g., isolated unit tests).
  }
}

/**
 * Parses server-side request cookies without exposing token values to client components.
 */
export async function getServerAuthCookies(): Promise<ServerAuthCookies> {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get(AUTH_COOKIE_NAMES.accessToken)?.value?.trim() || null;
  const refreshToken = cookieStore.get(AUTH_COOKIE_NAMES.refreshToken)?.value?.trim() || null;
  const rawMeta = cookieStore.get(AUTH_COOKIE_NAMES.sessionMeta)?.value;

  if (!rawMeta) {
    return { accessToken, refreshToken, session: null };
  }

  try {
    const parsedJson: unknown = JSON.parse(rawMeta);
    const parsedSession = authUserSummarySchema.safeParse(parsedJson);
    if (!parsedSession.success) {
      return { accessToken, refreshToken, session: null };
    }

    const destination = computePortalDestination(
      parsedSession.data.primaryRole,
      parsedSession.data.tenantCode
    );
    if (!destination) {
      return { accessToken, refreshToken, session: null };
    }

    return {
      accessToken,
      refreshToken,
      session: parsedSession.data,
    };
  } catch {
    return { accessToken, refreshToken, session: null };
  }
}

/**
 * Checks whether a 3-part JWT has a numeric `exp` claim that is already in the past.
 * Non-JWT strings (such as test placeholders) return `false`.
 */
export function isJwtExpired(
  token: string,
  nowSeconds: number = Math.floor(Date.now() / 1000)
): boolean {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) {
    return false;
  }

  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      exp?: unknown;
    };
    return (
      typeof payload.exp === 'number' && Number.isFinite(payload.exp) && payload.exp <= nowSeconds
    );
  } catch {
    return false;
  }
}

/**
 * Returns authenticated staff user metadata when a non-expired access token and session cookies are present.
 */
export async function getServerSession(): Promise<AuthUserSummary | null> {
  const { accessToken, session } = await getServerAuthCookies();
  if (!accessToken || !session || isJwtExpired(accessToken)) {
    return null;
  }

  return session;
}

/**
 * Returns a `/api/auth/resume?next=...` redirect target when `nt_refresh_token`
 * is still present after `nt_access_token` expires, preserving the current
 * portal path forwarded by `proxy.ts`.
 */
export async function resolveResumeRedirectIfRefreshable(
  fallbackPath: string
): Promise<string | null> {
  const { refreshToken } = await getServerAuthCookies();
  if (!refreshToken) {
    return null;
  }

  let nextPath = fallbackPath;
  try {
    const headerList = await headers();
    const forwardedPath = headerList?.get?.('x-nt-pathname')?.trim();
    if (forwardedPath && forwardedPath.startsWith('/') && !forwardedPath.startsWith('//')) {
      nextPath = forwardedPath;
    }
  } catch {
    // Fall back to portal root when headers() is unavailable (e.g., isolated unit tests).
  }

  return `/api/auth/resume?next=${encodeURIComponent(nextPath)}`;
}
