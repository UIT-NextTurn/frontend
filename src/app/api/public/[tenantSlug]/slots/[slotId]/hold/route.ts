import { NextResponse } from 'next/server';
import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { buildMappedBookingErrorResponse } from '@/features/booking/booking-bff-errors';
import { slotHoldingSchema } from '@/features/booking/booking.schema';
import { getServerBookingContactAssertion } from '@/lib/auth/booking-contact-assertion';
import { getServerCustomerSessionForTenant } from '@/lib/auth/customer-session';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { enforceCustomerRateLimits, extractClientIp } from '@/lib/bff/rate-limit';
import { getCustomerSessionSecretConfig, getServerEnv } from '@/lib/env';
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

  let backendUrl: string;
  let secretConfig: ReturnType<typeof getCustomerSessionSecretConfig>;
  try {
    backendUrl = getServerEnv().backendUrl;
    secretConfig = getCustomerSessionSecretConfig();
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Hệ thống đặt lịch chưa sẵn sàng. Vui lòng thử lại sau.'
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

  let upstream: Response;
  try {
    upstream = await fetch(
      `${backendUrl}/api/v1/public/appointments/slots/${encodeURIComponent(cleanSlotId)}/hold`,
      {
        method: 'POST',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Tenant-Code': parsedTenant.data,
        },
        credentials: 'omit',
        body: JSON.stringify({ holdingMinutes: DEFAULT_HOLDING_MINUTES }),
      }
    );
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Không thể kết nối để giữ chỗ khung giờ. Vui lòng thử lại sau.'
    );
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return buildBffErrorResponse(
      upstream.status === 503 ? 503 : 502,
      'SYS_001',
      'Phản hồi giữ chỗ khung giờ không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  if (!upstream.ok) {
    return buildMappedBookingErrorResponse({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });
  }

  const parsedHold = holdEnvelopeSchema.safeParse(payload);
  if (!parsedHold.success) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Phản hồi giữ chỗ khung giờ không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  return NextResponse.json(
    {
      success: true,
      data: parsedHold.data.data,
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
