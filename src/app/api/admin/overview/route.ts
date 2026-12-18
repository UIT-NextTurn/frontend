import { NextResponse } from 'next/server';

import {
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
  parseBackendSuccessEnvelope,
} from '@/lib/bff/envelope';
import { requirePlatformAdminBff } from '@/lib/bff/platform-admin-auth';

const ALLOWED_DAYS = new Set([7, 30, 90]);

function parseDaysParam(raw: string | null): 7 | 30 | 90 {
  if (!raw) {
    return 7;
  }
  const numeric = Number(raw);
  return ALLOWED_DAYS.has(numeric) ? (numeric as 7 | 30 | 90) : 7;
}

/**
 * Platform Overview telemetry BFF route (`GET /api/admin/overview?days=7|30|90`).
 * Proxies `GET /api/v1/central/dashboard/overview` using the authenticated
 * `Platform Administrator` Bearer token (no SSE subscription).
 */
export async function GET(request: Request) {
  const auth = await requirePlatformAdminBff();
  if (!auth.ok) {
    return auth.response;
  }

  const days = parseDaysParam(new URL(request.url).searchParams.get('days'));

  let upstream: Response;
  try {
    upstream = await fetch(`${auth.backendUrl}/api/v1/central/dashboard/overview?days=${days}`, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'omit',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${auth.accessToken}`,
      },
    });
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Không thể kết nối đến hệ thống tổng quan nền tảng. Vui lòng thử lại sau.'
    );
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return buildBffErrorResponse(
      upstream.status === 503 ? 503 : 502,
      'SYS_001',
      'Phản hồi tổng quan nền tảng không hợp lệ. Vui lòng thử lại sau.'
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
  const data = envelope ? envelope.data : payload;

  return NextResponse.json(
    {
      success: true,
      data,
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
