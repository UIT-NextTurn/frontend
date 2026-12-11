import { NextResponse } from 'next/server';

import { fetchPlatformAdminLoginUrl } from '@/features/auth/admin-entry-service';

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
  const result = await fetchPlatformAdminLoginUrl();

  if (!result.ok) {
    return redirectNoStore(new URL(OUTAGE_PATH, request.url));
  }

  return redirectNoStore(result.loginUrl);
}
