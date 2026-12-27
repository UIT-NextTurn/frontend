import { NextResponse } from 'next/server';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import {
  getServerCustomerSessionForTenant,
  slideCustomerTenantSession,
  toPublicCustomerSession,
} from '@/lib/auth/customer-session';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { getCustomerSessionSecretConfig } from '@/lib/env';
import {
  buildWidgetSessionExpiredResponse,
  resolveServerWidgetSessionForTenant,
  toPublicWidgetCustomerSession,
} from '@/lib/widget/widget-session';

/**
 * Inspects the active Customer or Widget session for a specific Tenant
 * (`?tenantCode=`) without exposing backend tokens or `userId`, sliding the
 * 400-day Customer TTL only on OTP Customer sessions.
 */
export async function GET(request: Request) {
  const rawTenantCode = new URL(request.url).searchParams.get('tenantCode');
  const parsedTenant = tenantCodeSchema.safeParse(rawTenantCode);
  if (!parsedTenant.success) {
    const message = parsedTenant.error.issues[0].message;
    return buildBffErrorResponse(400, 'SYS_002', message, {
      data: { tenantCode: message },
    });
  }

  let secretConfig: ReturnType<typeof getCustomerSessionSecretConfig>;
  try {
    secretConfig = getCustomerSessionSecretConfig();
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Nền tảng phiên khách hàng chưa sẵn sàng. Vui lòng thử lại sau.'
    );
  }

  const tenantCode = parsedTenant.data;
  const widgetLookup = await resolveServerWidgetSessionForTenant(request, tenantCode, {
    secretConfig,
  });
  if (widgetLookup.status === 'authenticated') {
    return NextResponse.json(
      {
        success: true,
        data: {
          status: 'authenticated',
          tenantCode,
          session: toPublicWidgetCustomerSession(widgetLookup.session),
        },
      },
      {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  }
  if (widgetLookup.status !== 'absent' && widgetLookup.transport === 'memory') {
    return buildWidgetSessionExpiredResponse();
  }

  const lookup = await getServerCustomerSessionForTenant(tenantCode, { secretConfig });
  if (lookup.status !== 'authenticated') {
    if (widgetLookup.status !== 'absent') {
      return buildWidgetSessionExpiredResponse();
    }
    return NextResponse.json(
      {
        success: true,
        data: {
          status: lookup.status,
          tenantCode,
          session: null,
        },
      },
      {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  }

  const cookieStaging = new NextResponse(null);
  const slidSession =
    (await slideCustomerTenantSession(cookieStaging, lookup.store, tenantCode, {
      secretConfig,
    })) ?? lookup.session;

  const response = NextResponse.json(
    {
      success: true,
      data: {
        status: 'authenticated',
        tenantCode,
        session: toPublicCustomerSession(slidSession),
      },
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    }
  );

  for (const setCookieHeader of cookieStaging.headers.getSetCookie()) {
    response.headers.append('Set-Cookie', setCookieHeader);
  }

  return response;
}
