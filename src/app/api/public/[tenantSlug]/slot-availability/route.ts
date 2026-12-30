import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { buildMappedBookingErrorResponse } from '@/features/booking/booking-bff-errors';
import { loadMonthSlotAvailability } from '@/features/booking/slot-availability-service';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import {
  buildPublicJsonResponse,
  buildPublicProxyErrorResponse,
  proxyPublicBackend,
} from '@/lib/bff/public-backend-proxy';
import { resolveValidTimeZone } from '@/lib/bff/server-clock';

const monthSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Tháng đặt hẹn không đúng định dạng.');

const calendarSettingsEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.object({
    minLeadTimeHours: z.number().int().nonnegative().default(0),
    maxAdvanceBookingDays: z.number().int().nonnegative().default(30),
    timeZone: z
      .string()
      .nullish()
      .transform((value) => resolveValidTimeZone(value)),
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

  const proxied = await proxyPublicBackend({
    path: '/api/v1/public/calendar/settings',
    tenantCode: parsedTenant.data,
    messages: {
      configError: 'Nền tảng đặt lịch chưa sẵn sàng. Vui lòng thử lại sau.',
      networkError: 'Không thể kết nối đến nền tảng đặt lịch. Vui lòng thử lại sau.',
      invalidJson: 'Phản hồi cấu hình lịch hẹn không hợp lệ. Vui lòng thử lại sau.',
    },
  });
  if (!proxied.ok) {
    return buildPublicProxyErrorResponse(proxied, buildMappedBookingErrorResponse);
  }

  const parsedSettings = calendarSettingsEnvelopeSchema.safeParse(proxied.payload);
  if (!parsedSettings.success) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Phản hồi cấu hình lịch hẹn không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  const data = await loadMonthSlotAvailability({
    backendUrl: proxied.backendUrl,
    tenantCode: parsedTenant.data,
    serviceId,
    month: parsedMonth.data,
    minLeadTimeHours: parsedSettings.data.data.minLeadTimeHours,
    maxAdvanceBookingDays: parsedSettings.data.data.maxAdvanceBookingDays,
    timeZone: parsedSettings.data.data.timeZone,
  });

  return buildPublicJsonResponse(data);
}
