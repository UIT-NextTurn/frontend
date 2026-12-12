import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { getCustomerSessionSecretConfig } from '@/lib/env';
import { resolveWidgetTenantConfig } from '@/lib/widget/widget-config';
import { isWidgetOriginAllowed } from '@/lib/widget/widget-origin';
import {
  toPublicWidgetSession,
  verifyWidgetSessionToken,
  WIDGET_SESSION_COOKIE_NAME,
  WIDGET_SESSION_HEADER_NAME,
} from '@/lib/widget/widget-session';

const WIDGET_SESSION_EXPIRED_MESSAGE = 'Phiên tiện ích đặt lịch đã hết hạn. Vui lòng kết nối lại.';

export interface WidgetSessionRouteContext {
  params: Promise<{ tenantSlug: string }>;
}

function expiredSessionResponse() {
  const response = buildBffErrorResponse(
    401,
    'WIDGET_SESSION_EXPIRED',
    WIDGET_SESSION_EXPIRED_MESSAGE
  );
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

/**
 * Verifies Widget session continuity for `[tenantSlug]`.
 * Checks the `nt_widget_session` cookie first and falls back to
 * `X-NextTurn-Widget-Session` only when no cookie is present.
 */
export async function GET(request: Request, context: WidgetSessionRouteContext) {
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

  let secretConfig: ReturnType<typeof getCustomerSessionSecretConfig>;
  try {
    secretConfig = getCustomerSessionSecretConfig();
  } catch {
    return buildBffErrorResponse(
      503,
      'WIDGET_BACKEND_UNAVAILABLE',
      'Hệ thống phiên tiện ích chưa sẵn sàng. Vui lòng thử lại sau.'
    );
  }

  const configResult = resolveWidgetTenantConfig(tenantCode);
  if (!configResult.ok) {
    return expiredSessionResponse();
  }

  const cookieStore = await cookies();
  const cookieToken = cookieStore.get(WIDGET_SESSION_COOKIE_NAME)?.value?.trim();
  const headerToken = request.headers.get(WIDGET_SESSION_HEADER_NAME)?.trim();

  // Cookie takes strict precedence: never fall back to header when a cookie exists.
  const hasCookie = Boolean(cookieToken);
  const rawToken = hasCookie ? cookieToken : headerToken;
  if (!rawToken) {
    return expiredSessionResponse();
  }

  const verification = verifyWidgetSessionToken(rawToken, {
    tenantCode,
    secretConfig,
  });
  if (!verification.ok) {
    return expiredSessionResponse();
  }

  if (
    !isWidgetOriginAllowed(verification.session.originDomain, configResult.config.allowedOrigins)
  ) {
    return expiredSessionResponse();
  }

  const requestedOrigin = new URL(request.url).searchParams.get('originDomain');
  if (
    requestedOrigin !== null &&
    !isWidgetOriginAllowed(requestedOrigin, [verification.session.originDomain])
  ) {
    return expiredSessionResponse();
  }

  return NextResponse.json(
    {
      success: true,
      data: {
        active: true,
        cookieActive: hasCookie,
        transport: hasCookie ? 'cookie' : 'memory',
        session: toPublicWidgetSession(verification.session),
      },
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}
