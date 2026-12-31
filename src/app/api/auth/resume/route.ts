import { NextResponse } from 'next/server';

import {
  buildLoginRedirectUrl,
  isAdminRoutePath,
  type LoginRedirectReason,
  resolvePostLoginDestination,
  sanitizeNextPath,
} from '@/lib/auth/login-redirect';
import {
  clearSessionCookies,
  getServerAuthCookies,
  setSessionCookies,
} from '@/lib/auth/session-cookies';
import { refreshServerSession } from '@/lib/bff/auth-token-proxy';
import { resolveRequestOrigin } from '@/lib/bff/request-origin';

function resolveLoginFallback(
  safeNext: string | null,
  reason: LoginRedirectReason = 'expired'
): string {
  return buildLoginRedirectUrl({
    portal: safeNext && isAdminRoutePath(safeNext) ? 'admin' : 'tenant',
    reason,
    nextPath: safeNext,
  });
}

function redirectToLogin(
  origin: string,
  loginPath: string,
  shouldClearCookies: boolean
): NextResponse {
  const response = NextResponse.redirect(new URL(loginPath, origin), 307);
  response.headers.set('Cache-Control', 'no-store');
  if (shouldClearCookies) {
    clearSessionCookies(response);
  }
  return response;
}

/**
 * Seamlessly refreshes an expired staff access token using the httpOnly
 * `nt_refresh_token` cookie and redirects back to the requested portal route.
 * Clears session cookies and redirects with `reason=expired` only when the
 * refresh cookie is missing or authentication is rejected (`shouldClearCookies: true`).
 * On transient upstream/network outages (`shouldClearCookies: false`), preserves
 * existing cookies and redirects with `reason=unavailable` so a redirect loop
 * cannot occur and the user can retry resuming the session.
 */
export async function GET(request: Request) {
  const origin = resolveRequestOrigin(request);
  const requestUrl = new URL(request.url);
  const safeNext = sanitizeNextPath(requestUrl.searchParams.get('next'));

  const { refreshToken } = await getServerAuthCookies();
  if (!refreshToken) {
    return redirectToLogin(origin, resolveLoginFallback(safeNext, 'expired'), true);
  }

  const refreshed = await refreshServerSession(refreshToken);
  if (!refreshed.ok) {
    if (refreshed.shouldClearCookies) {
      return redirectToLogin(origin, resolveLoginFallback(safeNext, 'expired'), true);
    }

    return redirectToLogin(origin, resolveLoginFallback(safeNext, 'unavailable'), false);
  }

  const destination =
    resolvePostLoginDestination(
      refreshed.session.primaryRole,
      refreshed.session.tenantCode,
      safeNext
    ) ?? refreshed.redirectPath;
  const response = NextResponse.redirect(new URL(destination, origin), 307);
  response.headers.set('Cache-Control', 'no-store');
  setSessionCookies(response, refreshed.tokenData, refreshed.session);
  return response;
}
