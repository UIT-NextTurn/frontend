import { NextResponse } from 'next/server';
import { z } from 'zod';

import {
  authUserSummarySchema,
  backendAuthTokenDataSchema,
  computePortalDestination,
} from '@/features/auth/auth-session.schema';
import {
  clearSessionCookies,
  getServerAuthCookies,
  setSessionCookies,
} from '@/lib/auth/session-cookies';
import { resolveExpectedOrigin } from '@/lib/bff/expected-origin';
import { getServerEnv } from '@/lib/env';

const backendTokenSuccessSchema = z.object({
  success: z.literal(true),
  data: backendAuthTokenDataSchema,
});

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

  let backendUrl: string;
  try {
    backendUrl = getServerEnv().backendUrl;
  } catch {
    return redirectToLoginAndClear(origin, loginPath);
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${backendUrl}/api/v1/auth/refresh`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ refreshToken }),
    });
  } catch {
    return redirectToLoginAndClear(origin, loginPath);
  }

  if (!upstream.ok) {
    return redirectToLoginAndClear(origin, loginPath);
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return redirectToLoginAndClear(origin, loginPath);
  }

  const verifiedToken = backendTokenSuccessSchema.safeParse(payload);
  if (!verifiedToken.success) {
    return redirectToLoginAndClear(origin, loginPath);
  }

  const tokenData = verifiedToken.data.data;
  const fallbackPortal = computePortalDestination(tokenData.primaryRole, tokenData.tenantCode);
  const parsedSummary = authUserSummarySchema.safeParse({
    userId: tokenData.userId,
    email: tokenData.email,
    fullName: tokenData.fullName?.trim() || tokenData.email,
    primaryRole: tokenData.primaryRole,
    roles: tokenData.roles,
    tenantCode: tokenData.tenantCode?.trim() ?? null,
  });

  if (!fallbackPortal || !parsedSummary.success) {
    return redirectToLoginAndClear(origin, loginPath);
  }

  const destination = safeNext ?? fallbackPortal;
  const response = NextResponse.redirect(new URL(destination, origin), 307);
  response.headers.set('Cache-Control', 'no-store');
  setSessionCookies(response, tokenData, parsedSummary.data);
  return response;
}
