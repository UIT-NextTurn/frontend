import { NextResponse } from 'next/server';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { bookingPolicyEnvelopeSchema } from '@/features/discovery/discovery.schemas';
import { buildBffErrorResponse, buildMappedBackendErrorResponse } from '@/lib/bff/envelope';
import { getServerEnv } from '@/lib/env';

/**
 * Public booking policy BFF proxy for the Tenant discovery screen. The Tenant
 * code comes from the route segment and is injected server-side. Only the three
 * policy numbers used by the banner are forwarded to the browser.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ tenantSlug: string }> }
) {
  const { tenantSlug } = await params;
  const parsedTenantCode = tenantCodeSchema.safeParse(tenantSlug);
  if (!parsedTenantCode.success) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã cơ sở không hợp lệ.');
  }

  let backendUrl: string;
  try {
    backendUrl = getServerEnv().backendUrl;
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Hệ thống đặt lịch chưa sẵn sàng. Vui lòng thử lại sau.'
    );
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${backendUrl}/api/v1/public/calendar/settings`, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'X-Tenant-Code': parsedTenantCode.data,
      },
      credentials: 'omit',
    });
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Không thể kết nối đến hệ thống đặt lịch. Vui lòng thử lại sau.'
    );
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return buildBffErrorResponse(
      upstream.status === 503 ? 503 : 502,
      'SYS_001',
      'Phản hồi chính sách đặt hẹn không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  if (!upstream.ok) {
    return buildMappedBackendErrorResponse({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });
  }

  const parsedPolicy = bookingPolicyEnvelopeSchema.safeParse(payload);
  if (!parsedPolicy.success) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Phản hồi chính sách đặt hẹn không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  return NextResponse.json(
    {
      success: true,
      data: parsedPolicy.data.data,
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
