import { NextResponse } from 'next/server';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { publicServiceListEnvelopeSchema } from '@/features/discovery/discovery.schemas';
import { filterActiveServices } from '@/features/discovery/service-catalog';
import { buildBffErrorResponse, buildMappedBackendErrorResponse } from '@/lib/bff/envelope';
import { getServerEnv } from '@/lib/env';

const PUBLIC_SERVICE_PAGE_SIZE = 100;

/**
 * Public Service catalog BFF proxy for the Tenant discovery screen. The Tenant
 * code comes from the route segment and is injected server-side; the browser
 * never supplies the `X-Tenant-Code` header. INACTIVE Services are removed
 * before the response leaves the BFF, and only catalog fields survive parsing,
 * so Service Point assignments never reach the client.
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
    upstream = await fetch(
      `${backendUrl}/api/v1/public/services?page=0&size=${PUBLIC_SERVICE_PAGE_SIZE}&sort=serviceCode,asc`,
      {
        method: 'GET',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          'X-Tenant-Code': parsedTenantCode.data,
        },
        credentials: 'omit',
      }
    );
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
      'Phản hồi danh mục dịch vụ không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  if (!upstream.ok) {
    return buildMappedBackendErrorResponse({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });
  }

  const parsedCatalog = publicServiceListEnvelopeSchema.safeParse(payload);
  if (!parsedCatalog.success) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Phản hồi danh mục dịch vụ không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  return NextResponse.json(
    {
      success: true,
      data: filterActiveServices(parsedCatalog.data.data),
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
