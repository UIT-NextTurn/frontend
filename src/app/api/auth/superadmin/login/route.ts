import { NextResponse } from 'next/server';

import { fetchPlatformAdminLoginUrl } from '@/features/auth/admin-entry-service';
import { isAdminRoutePath, sanitizeNextPath } from '@/lib/auth/login-redirect';
import { clearPostLoginNextCookie, setPostLoginNextCookie } from '@/lib/auth/session-cookies';
import { resolveExpectedOrigin } from '@/lib/bff/expected-origin';

export const dynamic = 'force-dynamic';

const OUTAGE_PATH = '/admin/login?error=outage';

function redirectNoStore(target: string | URL): NextResponse {
  const response = NextResponse.redirect(target);
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

/**
 * Initiates the Platform Administrator OIDC flow through the BFF so the backend origin never
 * reaches the browser. Failures return to the entry pane with a retryable outage state.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const requestUrl = new URL(request.url);
  const safeNext = sanitizeNextPath(requestUrl.searchParams.get('next'));
  const adminNextPath = safeNext && isAdminRoutePath(safeNext) ? safeNext : null;

  const result = await fetchPlatformAdminLoginUrl();

  if (!result.ok) {
    const outageUrl = new URL(OUTAGE_PATH, resolveExpectedOrigin(request));
    if (adminNextPath) {
      outageUrl.searchParams.set('next', adminNextPath);
    }
    return redirectNoStore(outageUrl);
  }

  const response = redirectNoStore(result.loginUrl);
  if (adminNextPath) {
    setPostLoginNextCookie(response, adminNextPath);
  } else {
    clearPostLoginNextCookie(response);
  }
  return response;
}
