import { NextResponse } from 'next/server';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import {
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
  parseBackendSuccessEnvelope,
} from '@/lib/bff/envelope';
import { projectLobbyDisplayResponse } from '@/lib/bff/public-projections';
import { getServerEnv } from '@/lib/env';

/**
 * Unauthenticated Lobby Display snapshot BFF route. Derives `X-Tenant-Code`
 * strictly from `[tenantSlug]` and projects every card onto the 3-field
 * public allowlist (`ticketCode`, `serviceName`, `counterLabel`) plus
 * ordering/state fields, stripping all customer and staff PII.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ tenantSlug: string }> }
) {
  void request;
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
      'Hệ thống màn hình sảnh chưa sẵn sàng. Vui lòng thử lại sau.'
    );
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${backendUrl}/api/v1/public/queue/display`, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'omit',
      headers: {
        Accept: 'application/json',
        'X-Tenant-Code': parsedTenantCode.data,
      },
    });
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Không thể kết nối đến hệ thống màn hình sảnh. Vui lòng thử lại sau.'
    );
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return buildBffErrorResponse(
      upstream.status === 503 ? 503 : 502,
      'SYS_001',
      'Phản hồi màn hình sảnh không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  if (!upstream.ok) {
    return buildMappedBackendErrorResponse({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });
  }

  const envelope = parseBackendSuccessEnvelope(payload);
  const projected = projectLobbyDisplayResponse(envelope ? envelope.data : payload);
  if (!projected) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Phản hồi màn hình sảnh không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  return NextResponse.json(
    {
      success: true,
      data: projected,
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
