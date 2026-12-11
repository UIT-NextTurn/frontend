import { NextResponse } from 'next/server';
import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { buildMappedBookingErrorResponse } from '@/features/booking/booking-bff-errors';
import { timeSlotSchema } from '@/features/booking/booking.schema';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { getServerEnv } from '@/lib/env';

const appointmentDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày đặt hẹn không đúng định dạng.');

const slotsEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.array(timeSlotSchema),
});

/**
 * Proxies available Time Slots for a Service and date from `/api/v1/public/appointments/slots`,
 * preserving any backend-provided `availableServicePointIds` without fabricating them.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ tenantSlug: string }> }
) {
  const { tenantSlug } = await params;
  const parsedTenant = tenantCodeSchema.safeParse(tenantSlug);
  if (!parsedTenant.success) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã cơ sở không hợp lệ.');
  }

  const { searchParams } = new URL(request.url);
  const serviceId = searchParams.get('serviceId')?.trim() ?? '';
  if (!serviceId) {
    const message = 'Vui lòng chọn dịch vụ.';
    return buildBffErrorResponse(400, 'SYS_002', message, {
      data: { serviceId: message },
    });
  }

  const rawDate =
    searchParams.get('appointmentDate')?.trim() ?? searchParams.get('date')?.trim() ?? '';
  const parsedDate = appointmentDateSchema.safeParse(rawDate);
  if (!parsedDate.success) {
    const message = parsedDate.error.issues[0]?.message ?? 'Ngày đặt hẹn không hợp lệ.';
    return buildBffErrorResponse(400, 'SYS_002', message, {
      data: { appointmentDate: message },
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

  const query = new URLSearchParams({
    serviceId,
    appointmentDate: parsedDate.data,
  }).toString();

  let upstream: Response;
  try {
    upstream = await fetch(`${backendUrl}/api/v1/public/appointments/slots?${query}`, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'X-Tenant-Code': parsedTenant.data,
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
      'Phản hồi danh sách khung giờ không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  if (!upstream.ok) {
    return buildMappedBookingErrorResponse({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });
  }

  const parsedSlots = slotsEnvelopeSchema.safeParse(payload);
  if (!parsedSlots.success) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Phản hồi danh sách khung giờ không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  return NextResponse.json(
    {
      success: true,
      data: parsedSlots.data.data,
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
