import { NextResponse } from 'next/server';
import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { buildMappedBookingErrorResponse } from '@/features/booking/booking-bff-errors';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { enforceCustomerRateLimits, extractClientIp } from '@/lib/bff/rate-limit';
import { getServerEnv } from '@/lib/env';

const releaseBodySchema = z
  .object({
    holdingToken: z.string().trim().min(1, 'Mã giữ chỗ không hợp lệ.'),
  })
  .strict();

/**
 * Releases a temporary `Slot Holding` via `POST /api/v1/public/calendar/slots/{slotId}/release`.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ tenantSlug: string; slotId: string }> }
) {
  const csrfFailure = enforceCsrfProtection(request);
  if (csrfFailure) {
    return csrfFailure;
  }

  const { tenantSlug, slotId } = await params;
  const parsedTenant = tenantCodeSchema.safeParse(tenantSlug);
  if (!parsedTenant.success) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã cơ sở không hợp lệ.');
  }

  const cleanSlotId = slotId.trim();
  if (!cleanSlotId) {
    return buildBffErrorResponse(400, 'SYS_002', 'Khung giờ không hợp lệ.');
  }

  const rateLimitFailure = enforceCustomerRateLimits([
    {
      scope: 'customer:slots:release',
      dimension: 'ip',
      identifier: extractClientIp(request),
      limit: 30,
      windowMs: 60_000,
    },
  ]);
  if (rateLimitFailure) {
    return rateLimitFailure;
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return buildBffErrorResponse(400, 'SYS_002', 'Dữ liệu hủy giữ chỗ không hợp lệ.');
  }

  const parsedBody = releaseBodySchema.safeParse(rawBody);
  if (!parsedBody.success) {
    const message = parsedBody.error.issues[0]?.message ?? 'Mã giữ chỗ không hợp lệ.';
    return buildBffErrorResponse(400, 'SYS_002', message, {
      data: { holdingToken: message },
    });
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
      `${backendUrl}/api/v1/public/calendar/slots/${encodeURIComponent(cleanSlotId)}/release`,
      {
        method: 'POST',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Tenant-Code': parsedTenant.data,
        },
        credentials: 'omit',
        body: JSON.stringify({ holdingToken: parsedBody.data.holdingToken }),
      }
    );
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Không thể kết nối để hủy giữ chỗ. Vui lòng thử lại sau.'
    );
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return buildBffErrorResponse(
      upstream.status === 503 ? 503 : 502,
      'SYS_001',
      'Phản hồi hủy giữ chỗ không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  if (!upstream.ok) {
    return buildMappedBookingErrorResponse({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });
  }

  return NextResponse.json(
    {
      success: true,
      data: { released: true },
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
