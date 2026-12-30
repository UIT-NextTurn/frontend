import { NextResponse } from 'next/server';

import { fetchPlatformAdminLoginUrl } from '@/features/auth/admin-entry-service';
import {
  clearPostLoginNextCookie,
  clearSessionCookies,
  getServerAuthCookies,
} from '@/lib/auth/session-cookies';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import { resolveRequestOrigin } from '@/lib/bff/request-origin';
import { isSafeHttpUrl } from '@/lib/bff/safe-url';
import { getServerEnv } from '@/lib/env';

const OIDC_AUTH_SUFFIX = '/protocol/openid-connect/auth';
const OIDC_LOGOUT_SUFFIX = '/protocol/openid-connect/logout';

function buildKeycloakSsoLogoutUrl(loginUrl: string, postLogoutRedirectUri: string): string | null {
  if (!isSafeHttpUrl(loginUrl) || !isSafeHttpUrl(postLogoutRedirectUri)) {
    return null;
  }

  const parsed = new URL(loginUrl);
  if (!parsed.pathname.endsWith(OIDC_AUTH_SUFFIX)) {
    return null;
  }

  const clientId = parsed.searchParams.get('client_id')?.trim();
  if (!clientId) {
    return null;
  }

  const logoutUrl = new URL(
    `${parsed.origin}${parsed.pathname.slice(0, -OIDC_AUTH_SUFFIX.length)}${OIDC_LOGOUT_SUFFIX}`
  );
  logoutUrl.searchParams.set('client_id', clientId);
  logoutUrl.searchParams.set('post_logout_redirect_uri', postLogoutRedirectUri);
  return logoutUrl.toString();
}

export async function POST(request: Request) {
  const csrfFailure = enforceCsrfProtection(request);
  if (csrfFailure) {
    return csrfFailure;
  }

  const { accessToken, refreshToken } = await getServerAuthCookies();
  let backendReachable = false;

  try {
    const { backendUrl } = getServerEnv();
    await fetch(`${backendUrl}/api/v1/auth/logout`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(refreshToken ? { refreshToken } : {}),
    });
    backendReachable = true;
  } catch {
    // Clearing local session cookies must succeed even if backend logout fails.
  }

  // Without a refresh token, backend back-channel logout cannot clear the Keycloak browser SSO cookie.
  let ssoLogoutUrl: string | undefined;
  if (!refreshToken && backendReachable) {
    const loginUrlResult = await fetchPlatformAdminLoginUrl();
    if (loginUrlResult.ok) {
      const postLogoutRedirectUri = `${resolveRequestOrigin(request)}/login`;
      ssoLogoutUrl =
        buildKeycloakSsoLogoutUrl(loginUrlResult.loginUrl, postLogoutRedirectUri) ?? undefined;
    }
  }

  const response = NextResponse.json(
    {
      success: true,
      data: {
        redirectPath: '/login',
        ...(ssoLogoutUrl ? { ssoLogoutUrl } : {}),
      },
    },
    { status: 200 }
  );

  clearSessionCookies(response);
  clearPostLoginNextCookie(response);
  return response;
}
