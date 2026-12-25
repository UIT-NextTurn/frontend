import { NextResponse } from 'next/server';

import {
  clearSessionCookies,
  getServerAuthCookies,
  setSessionCookies,
} from '@/lib/auth/session-cookies';
import { refreshServerSession } from '@/lib/bff/auth-token-proxy';
import { resolveExpectedOrigin } from '@/lib/bff/expected-origin';

function sanitizeResumeNextPath(rawNext: string | null): string | null {
  if (!rawNext) {
    return null;
  }

  const trimmed = rawNext.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/api/') ||
    trimmed === '/login' ||
    trimmed.startsWith('/login?') ||
    trimmed === '/admin/login' ||
    trimmed.startsWith('/admin/login?')
  ) {
    return null;
  }

  return trimmed;
}

function resolveLoginFallback(safeNext: string | null): string {
  return safeNext?.startsWith('/admin') ? '/admin/login' : '/login';
}

function redirectToLoginAndClear(origin: string, loginPath: string): NextResponse {
  const response = NextResponse.redirect(new URL(loginPath, origin), 307);
  response.headers.set('Cache-Control', 'no-store');
  clearSessionCookies(response);
  return response;
}

/**
 * Seamlessly refreshes an expired staff access token using the httpOnly
 * `nt_refresh_token` cookie and redirects back to the requested portal route.
 * On any refresh failure, clears all session cookies and redirects to `/login`
 * (or `/admin/login`) so a redirect loop cannot occur.
 */
export async function GET(request: Request) {
  const origin = resolveExpectedOrigin(request);
  const requestUrl = new URL(request.url);
  const safeNext = sanitizeResumeNextPath(requestUrl.searchParams.get('next'));
  const loginPath = resolveLoginFallback(safeNext);

  const { refreshToken } = await getServerAuthCookies();
  if (!refreshToken) {
    return redirectToLoginAndClear(origin, loginPath);
  }

  const refreshed = await refreshServerSession(refreshToken);
  if (!refreshed.ok) {
    return redirectToLoginAndClear(origin, loginPath);
  }

  const destination = safeNext ?? refreshed.redirectPath;
  const response = NextResponse.redirect(new URL(destination, origin), 307);
  response.headers.set('Cache-Control', 'no-store');
  setSessionCookies(response, refreshed.tokenData, refreshed.session);
  return response;
}
