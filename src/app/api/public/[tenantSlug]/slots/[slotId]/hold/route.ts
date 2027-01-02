import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { buildMappedBookingErrorResponse } from '@/features/booking/booking-bff-errors';
import { slotHoldingSchema } from '@/features/booking/booking.schema';
import { getServerBookingContactAssertion } from '@/lib/auth/booking-contact-assertion';
import { getServerCustomerSessionForTenant } from '@/lib/auth/customer-session';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import {
  buildPublicJsonResponse,
  buildPublicProxyErrorResponse,
  proxyPublicBackend,
} from '@/lib/bff/public-backend-proxy';
import { enforceCustomerRateLimits, extractClientIp } from '@/lib/bff/rate-limit';
import { getCustomerSessionSecretConfig } from '@/lib/env';
import {
  buildWidgetSessionExpiredResponse,
  resolveServerWidgetSessionForTenant,
} from '@/lib/widget/widget-session';

const DEFAULT_HOLDING_MINUTES = 10;

const holdEnvelopeSchema = z.object({
  success: z.literal(true),
  data: slotHoldingSchema,
});

const holdRequestBodySchema = z.object({
  bookingMode: z.enum(['self', 'delegated']).optional().default('self'),
});

/**
 * Acquires a temporary 10-minute pooled `Slot Holding` after enforcing CSRF,
 * rate limits, and a valid Tenant-scoped Customer session.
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
      scope: 'customer:slots:hold',
      dimension: 'ip',
      identifier: extractClientIp(request),
      limit: 30,
      windowMs: 60_000,
    },
  ]);
  if (rateLimitFailure) {
    return rateLimitFailure;
  }

  let secretConfig: ReturnType<typeof getCustomerSessionSecretConfig>;
  try {
    secretConfig = getCustomerSessionSecretConfig();
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Nền tảng đặt lịch chưa sẵn sàng. Vui lòng thử lại sau.'
    );
  }

  let bookingMode: 'self' | 'delegated' = 'self';
  try {
    const rawBody: unknown = await request.json();
    const parsedBody = holdRequestBodySchema.safeParse(rawBody);
    if (parsedBody.success) {
      bookingMode = parsedBody.data.bookingMode;
    }
  } catch {
    // Empty or non-JSON body defaults to self-booking mode.
  }

  if (bookingMode === 'delegated') {
    const assertionResult = await getServerBookingContactAssertion({
      tenantCode: parsedTenant.data,
      secretConfig,
      request,
    });
    if (!assertionResult.ok) {
      return buildBffErrorResponse(
        401,
        'AUTH_008',
        'Vui lòng xác minh email người nhận trước khi giữ chỗ.'
      );
    }
  } else {
    const widgetLookup = await resolveServerWidgetSessionForTenant(request, parsedTenant.data, {
      secretConfig,
    });
    if (widgetLookup.status !== 'authenticated') {
      if (widgetLookup.status !== 'absent' && widgetLookup.transport === 'memory') {
        return buildWidgetSessionExpiredResponse();
      }
      const sessionLookup = await getServerCustomerSessionForTenant(parsedTenant.data, {
        secretConfig,
      });
      if (sessionLookup.status !== 'authenticated') {
        const assertionResult = await getServerBookingContactAssertion({
          tenantCode: parsedTenant.data,
          secretConfig,
          request,
        });
        if (!assertionResult.ok) {
          if (widgetLookup.status !== 'absent') {
            return buildWidgetSessionExpiredResponse();
          }
          return buildBffErrorResponse(
            401,
            'AUTH_008',
            'Vui lòng xác minh email trước khi giữ chỗ.'
          );
        }
      }
    }
  }

  const proxied = await proxyPublicBackend({
    path: `/api/v1/public/appointments/slots/${encodeURIComponent(cleanSlotId)}/hold`,
    method: 'POST',
    tenantCode: parsedTenant.data,
    body: { holdingMinutes: DEFAULT_HOLDING_MINUTES },
    messages: {
      configError: 'Nền tảng đặt lịch chưa sẵn sàng. Vui lòng thử lại sau.',
      networkError: 'Không thể kết nối để giữ chỗ khung giờ. Vui lòng thử lại sau.',
      invalidJson: 'Phản hồi giữ chỗ khung giờ không hợp lệ. Vui lòng thử lại sau.',
    },
  });
  if (!proxied.ok) {
    return buildPublicProxyErrorResponse(proxied, buildMappedBookingErrorResponse);
  }

  const parsedHold = holdEnvelopeSchema.safeParse(proxied.payload);
  if (!parsedHold.success) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Phản hồi giữ chỗ khung giờ không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  return buildPublicJsonResponse(parsedHold.data.data);
}
