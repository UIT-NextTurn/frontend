import { NextResponse } from 'next/server';

import {
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
  parseBackendSuccessEnvelope,
} from '@/lib/bff/envelope';
import { requirePlatformAdminBff } from '@/lib/bff/platform-admin-auth';

const ALLOWED_FILTERS = new Set(['ALL', 'TICKET_EXCEEDED', 'STAFF_WARNING']);

function sanitizeFilter(raw: string | null): 'ALL' | 'TICKET_EXCEEDED' | 'STAFF_WARNING' {
  const normalized = raw?.trim().toUpperCase() ?? 'ALL';
  return ALLOWED_FILTERS.has(normalized)
    ? (normalized as 'ALL' | 'TICKET_EXCEEDED' | 'STAFF_WARNING')
    : 'ALL';
}

/**
 * Unpaged Platform Quota Watchboard BFF route (`GET /api/admin/quotas`).
 * Proxies `GET /api/v1/central/dashboard/quotas` without BFF pagination.
 */
export async function GET(request: Request) {
  const auth = await requirePlatformAdminBff();
  if (!auth.ok) {
    return auth.response;
  }

  const filter = sanitizeFilter(new URL(request.url).searchParams.get('filter'));

  let upstream: Response;
  try {
    upstream = await fetch(
      `${auth.backendUrl}/api/v1/central/dashboard/quotas?filter=${encodeURIComponent(filter)}`,
      {
        method: 'GET',
        cache: 'no-store',
        credentials: 'omit',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${auth.accessToken}`,
        },
      }
    );
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Không thể kết nối đến bảng theo dõi hạn ngạch. Vui lòng thử lại sau.'
    );
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return buildBffErrorResponse(
      upstream.status === 503 ? 503 : 502,
      'SYS_001',
      'Phản hồi theo dõi hạn ngạch không hợp lệ.'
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
  return NextResponse.json(
    {
      success: true,
      data: envelope ? envelope.data : payload,
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
