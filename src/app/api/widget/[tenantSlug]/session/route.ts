import { NextResponse } from 'next/server';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { getCustomerSessionSecretConfig } from '@/lib/env';
import { fetchWidgetTenantPublicConfig } from '@/lib/widget/widget-config';
import { isWidgetOriginAllowed } from '@/lib/widget/widget-origin';
import {
  buildWidgetSessionExpiredResponse,
  resolveServerWidgetSessionForTenant,
  toPublicWidgetSession,
} from '@/lib/widget/widget-session';

export interface WidgetSessionRouteContext {
  params: Promise<{ tenantSlug: string }>;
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
      'Nền tảng phiên tiện ích chưa sẵn sàng. Vui lòng thử lại sau.'
    );
  }

  const configResult = await fetchWidgetTenantPublicConfig(tenantCode);
  if (!configResult.ok || !configResult.config.configured) {
    return buildWidgetSessionExpiredResponse();
  }

  const lookup = await resolveServerWidgetSessionForTenant(request, tenantCode, {
    secretConfig,
  });
  if (lookup.status !== 'authenticated') {
    return buildWidgetSessionExpiredResponse();
  }

  if (!isWidgetOriginAllowed(lookup.session.originDomain, configResult.config.allowedOrigins)) {
    return buildWidgetSessionExpiredResponse();
  }

  const requestedOrigin = new URL(request.url).searchParams.get('originDomain');
  if (
    requestedOrigin !== null &&
    !isWidgetOriginAllowed(requestedOrigin, [lookup.session.originDomain])
  ) {
    return buildWidgetSessionExpiredResponse();
  }

  return NextResponse.json(
    {
      success: true,
      data: {
        active: true,
        cookieActive: lookup.transport === 'cookie',
        transport: lookup.transport,
        session: toPublicWidgetSession(lookup.session),
      },
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}
