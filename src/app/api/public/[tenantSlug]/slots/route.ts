import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { buildMappedBookingErrorResponse } from '@/features/booking/booking-bff-errors';
import { timeSlotSchema } from '@/features/booking/booking.schema';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import {
  buildPublicJsonResponse,
  buildPublicProxyErrorResponse,
  proxyPublicBackend,
} from '@/lib/bff/public-backend-proxy';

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

  const proxied = await proxyPublicBackend({
    path: '/api/v1/public/appointments/slots',
    query: {
      serviceId,
      appointmentDate: parsedDate.data,
    },
    tenantCode: parsedTenant.data,
    messages: {
      configError: 'Nền tảng đặt lịch chưa sẵn sàng. Vui lòng thử lại sau.',
      networkError: 'Không thể kết nối đến nền tảng đặt lịch. Vui lòng thử lại sau.',
      invalidJson: 'Phản hồi danh sách khung giờ không hợp lệ. Vui lòng thử lại sau.',
    },
  });
  if (!proxied.ok) {
    return buildPublicProxyErrorResponse(proxied, buildMappedBookingErrorResponse);
  }

  const parsedSlots = slotsEnvelopeSchema.safeParse(proxied.payload);
  if (!parsedSlots.success) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Phản hồi danh sách khung giờ không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  return buildPublicJsonResponse(parsedSlots.data.data);
}
