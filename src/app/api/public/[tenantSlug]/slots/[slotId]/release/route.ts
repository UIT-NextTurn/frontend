import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { buildMappedBookingErrorResponse } from '@/features/booking/booking-bff-errors';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import {
  buildPublicJsonResponse,
  buildPublicProxyErrorResponse,
  proxyPublicBackend,
} from '@/lib/bff/public-backend-proxy';
import { enforceCustomerRateLimits, extractClientIp } from '@/lib/bff/rate-limit';

const releaseBodySchema = z.strictObject({
  holdingToken: z.string().trim().min(1, 'Mã giữ chỗ không hợp lệ.'),
});

/**
 * Releases a temporary `Slot Holding` via `POST /api/v1/public/calendar/slots/{slotId}/release`.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ tenantSlug: string; slotId: string }> }
) {
  const csrfFailure = enforceCsrfProtection(request, { allowEmbeddedCrossSiteIframe: true });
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

  const proxied = await proxyPublicBackend({
    path: `/api/v1/public/calendar/slots/${encodeURIComponent(cleanSlotId)}/release`,
    method: 'POST',
    tenantCode: parsedTenant.data,
    body: { holdingToken: parsedBody.data.holdingToken },
    messages: {
      configError: 'Nền tảng đặt lịch chưa sẵn sàng. Vui lòng thử lại sau.',
      networkError: 'Không thể kết nối để hủy giữ chỗ. Vui lòng thử lại sau.',
      invalidJson: 'Phản hồi hủy giữ chỗ không hợp lệ. Vui lòng thử lại sau.',
    },
  });
  if (!proxied.ok) {
    return buildPublicProxyErrorResponse(proxied, buildMappedBookingErrorResponse);
  }

  return buildPublicJsonResponse({ released: true });
}
