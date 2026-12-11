import { NextResponse } from 'next/server';
import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { buildMappedBookingErrorResponse } from '@/features/booking/booking-bff-errors';
import { loadMonthSlotAvailability } from '@/features/booking/slot-availability-service';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { getServerEnv } from '@/lib/env';

const monthSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Tháng đặt hẹn không đúng định dạng.');

const calendarSettingsEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.object({
    minLeadTimeHours: z.number().int().nonnegative().default(0),
    maxAdvanceBookingDays: z.number().int().nonnegative().default(30),
  }),
});

/**
 * Checks per-date Time Slot availability for a single calendar month (`YYYY-MM`)
 * within the Tenant's `maxAdvanceBookingDays` booking window so Step 1 can grey out
 * unavailable dates without browser 404 noise or multi-month over-fetching.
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

  const rawMonth = searchParams.get('month')?.trim() ?? '';
  const parsedMonth = monthSchema.safeParse(rawMonth);
  if (!parsedMonth.success) {
    const message = parsedMonth.error.issues[0]?.message ?? 'Tháng đặt hẹn không hợp lệ.';
    return buildBffErrorResponse(400, 'SYS_002', message, {
      data: { month: message },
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

  let settingsUpstream: Response;
  try {
    settingsUpstream = await fetch(`${backendUrl}/api/v1/public/calendar/settings`, {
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

  let settingsPayload: unknown;
  try {
    settingsPayload = await settingsUpstream.json();
  } catch {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Phản hồi cấu hình lịch hẹn không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  if (!settingsUpstream.ok) {
    return buildMappedBookingErrorResponse({
      upstreamStatus: settingsUpstream.status,
      payload: settingsPayload,
      retryAfterHeader: settingsUpstream.headers.get('retry-after'),
    });
  }

  const parsedSettings = calendarSettingsEnvelopeSchema.safeParse(settingsPayload);
  if (!parsedSettings.success) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Phản hồi cấu hình lịch hẹn không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  const data = await loadMonthSlotAvailability({
    backendUrl,
    tenantCode: parsedTenant.data,
    serviceId,
    month: parsedMonth.data,
    minLeadTimeHours: parsedSettings.data.data.minLeadTimeHours,
    maxAdvanceBookingDays: parsedSettings.data.data.maxAdvanceBookingDays,
  });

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
