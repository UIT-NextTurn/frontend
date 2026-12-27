import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { enforceCustomerRateLimits, extractClientIp } from '@/lib/bff/rate-limit';
import { getCustomerSessionSecretConfig } from '@/lib/env';
import {
  clearWidgetSessionCookie,
  revokeWidgetSession,
  verifyWidgetSessionToken,
  WIDGET_SESSION_COOKIE_NAME,
  WIDGET_SESSION_HEADER_NAME,
} from '@/lib/widget/widget-session';

export interface WidgetLogoutRouteContext {
  params: Promise<{ tenantSlug: string }>;
}

/**
 * Revokes the active Widget session (`nt_widget_session` cookie or
 * `X-NextTurn-Widget-Session` memory token) until its natural expiration and
 * expires the `nt_widget_session` cookie (`Max-Age=0`) without modifying
 * Customer OTP or Tenant Staff cookies.
 */
export async function POST(request: Request, context: WidgetLogoutRouteContext) {
  const csrfFailure = enforceCsrfProtection(request);
  if (csrfFailure) {
    return csrfFailure;
  }

  const { tenantSlug } = await context.params;
  const parsedTenant = tenantCodeSchema.safeParse(tenantSlug);
  if (!parsedTenant.success) {
    return buildBffErrorResponse(
      400,
      'WIDGET_VALIDATION_FAILED',
      parsedTenant.error.issues[0]?.message ?? 'Mã cơ sở không hợp lệ.'
    );
  }
  const tenantCode = parsedTenant.data;

  const rateLimitFailure = enforceCustomerRateLimits([
    {
      scope: 'widget:logout',
      dimension: 'ip',
      identifier: extractClientIp(request),
      limit: 30,
      windowMs: 60_000,
    },
  ]);
  if (rateLimitFailure) {
    return rateLimitFailure;
  }

  const cookieStore = await cookies();
  const cookieToken = cookieStore.get(WIDGET_SESSION_COOKIE_NAME)?.value?.trim();
  const headerToken = request.headers.get(WIDGET_SESSION_HEADER_NAME)?.trim();
  const rawToken = cookieToken || headerToken;

  if (rawToken) {
    try {
      const secretConfig = getCustomerSessionSecretConfig();
      const verification = await verifyWidgetSessionToken(rawToken, {
        tenantCode,
        secretConfig,
      });
      if (verification.ok) {
        revokeWidgetSession(verification.session.sessionId, verification.session.expiresAt);
      }
    } catch {
      // Logout always clears the browser cookie even if server secret lookup fails.
    }
  }

  const response = NextResponse.json(
    {
      success: true,
      data: {
        loggedOut: true,
        tenantCode,
      },
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
  clearWidgetSessionCookie(response);

  return response;
}
