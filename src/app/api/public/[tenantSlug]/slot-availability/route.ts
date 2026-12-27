import { NextResponse } from 'next/server';
import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { buildMappedBookingErrorResponse } from '@/features/booking/booking-bff-errors';
import { fetchCachedCalendarSettings } from '@/features/booking/calendar-settings-service';
import { loadMonthSlotAvailability } from '@/features/booking/slot-availability-service';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { getServerEnv } from '@/lib/env';

const monthSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Tháng đặt hẹn không đúng định dạng.');

/**
 * Checks Time Slot availability for a single calendar month (`YYYY-MM`)
 * within the Tenant's `maxAdvanceBookingDays` booking window via the bulk
 * backend availability endpoint so Step 1 can grey out unavailable dates
 * without browser 404 noise or per-day fan-out.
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
      'Nền tảng đặt lịch chưa sẵn sàng. Vui lòng thử lại sau.'
    );
  }

  const settingsResult = await fetchCachedCalendarSettings(backendUrl, parsedTenant.data);
  if (!settingsResult.ok) {
    if (settingsResult.kind === 'mapped' && settingsResult.upstreamError) {
      return buildMappedBookingErrorResponse(settingsResult.upstreamError);
    }

    return buildBffErrorResponse(
      settingsResult.status,
      'SYS_001',
      settingsResult.kind === 'invalid_upstream'
        ? 'Phản hồi cấu hình lịch hẹn không hợp lệ. Vui lòng thử lại sau.'
        : (settingsResult.message ??
            'Không thể kết nối đến nền tảng đặt lịch. Vui lòng thử lại sau.')
    );
  }

  const data = await loadMonthSlotAvailability({
    backendUrl,
    tenantCode: parsedTenant.data,
    serviceId,
    month: parsedMonth.data,
    minLeadTimeHours: settingsResult.settings.minLeadTimeHours,
    maxAdvanceBookingDays: settingsResult.settings.maxAdvanceBookingDays,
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
