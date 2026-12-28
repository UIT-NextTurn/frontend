import { NextResponse } from 'next/server';
import { z } from 'zod';

import {
  issueLookupAttestation,
  signLookupAttestation,
} from '@/features/appointments/lookup-attestation';
import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { buildMappedBookingErrorResponse } from '@/features/booking/booking-bff-errors';
import {
  backendAppointmentResponseSchema,
  buildCreatedAppointmentSummary,
  createAppointmentRequestSchema,
} from '@/features/booking/booking.schema';
import {
  type BookingContactAssertion,
  clearBookingContactAssertion,
  getServerBookingContactAssertion,
  markBookingContactAssertionConsumed,
  toPublicBookingContactSession,
} from '@/lib/auth/booking-contact-assertion';
import {
  applyCustomerSessionUpdate,
  getServerCustomerSessionForTenant,
  prepareCustomerClaimedPhoneUpdate,
  type PreparedCustomerSessionUpdate,
  toPublicCustomerSession,
} from '@/lib/auth/customer-session';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { enforceCustomerRateLimits, extractClientIp } from '@/lib/bff/rate-limit';
import { getCustomerSessionSecretConfig, getServerEnv } from '@/lib/env';
import {
  buildWidgetSessionExpiredResponse,
  resolveServerWidgetSessionForTenant,
  toPublicWidgetCustomerSession,
  type WidgetSessionPayload,
} from '@/lib/widget/widget-session';

const upstreamCreateEnvelopeSchema = z.object({
  success: z.literal(true),
  data: backendAppointmentResponseSchema,
});

/**
 * Creates a confirmed Appointment via `POST /api/v1/public/appointments`,
 * enforces verified session email ownership, binds claimed `customerPhone`
 * onto the Tenant session cookie, and strips `appointmentId`/`qrToken` before returning.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ tenantSlug: string }> }
) {
  const csrfFailure = enforceCsrfProtection(request);
  if (csrfFailure) {
    return csrfFailure;
  }

  const { tenantSlug } = await params;
  const parsedTenant = tenantCodeSchema.safeParse(tenantSlug);
  if (!parsedTenant.success) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã cơ sở không hợp lệ.');
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return buildBffErrorResponse(400, 'SYS_002', 'Dữ liệu đặt lịch không hợp lệ.');
  }

  const parsedInput = createAppointmentRequestSchema.safeParse(rawBody);
  if (!parsedInput.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsedInput.error.issues) {
      const key = String(issue.path[0] ?? 'customerName');
      if (!fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    const firstMessage = parsedInput.error.issues[0]?.message ?? 'Thông tin đặt lịch không hợp lệ.';
    return buildBffErrorResponse(400, 'SYS_002', firstMessage, {
      data: fieldErrors,
    });
  }

  const input = parsedInput.data;
  const rateLimitFailure = enforceCustomerRateLimits([
    {
      scope: 'customer:appointments:create',
      dimension: 'ip',
      identifier: extractClientIp(request),
      limit: 20,
      windowMs: 60_000,
    },
    {
      scope: 'customer:appointments:create',
      dimension: 'phone',
      identifier: input.customerPhone,
      limit: 10,
      windowMs: 300_000,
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
      'Nền tảng đặt lịch chưa sẵn sàng. Vui lòng thử lại sau.'
    );
  }

  const tenantCode = parsedTenant.data;
  const isDelegated = input.bookingMode === 'delegated';
  const widgetLookup = await resolveServerWidgetSessionForTenant(request, tenantCode, {
    secretConfig,
  });
  if (
    widgetLookup.status !== 'absent' &&
    widgetLookup.status !== 'authenticated' &&
    widgetLookup.transport === 'memory'
  ) {
    return buildWidgetSessionExpiredResponse();
  }

  const widgetSession: WidgetSessionPayload | null =
    widgetLookup.status === 'authenticated' ? widgetLookup.session : null;
  const sessionLookup =
    widgetSession === null
      ? await getServerCustomerSessionForTenant(tenantCode, { secretConfig })
      : { status: 'unauthenticated' as const, store: null, session: null };
  let delegatedAssertion: BookingContactAssertion | null = null;

  if (isDelegated) {
    const activeInitiatorEmail = widgetSession
      ? widgetSession.email.trim().toLowerCase()
      : sessionLookup.status === 'authenticated'
        ? sessionLookup.session.verifiedEmail.toLowerCase()
        : '';

    if (activeInitiatorEmail && input.customerEmail.toLowerCase() === activeInitiatorEmail) {
      const message = 'Email người nhận phải khác email phiên hiện tại.';
      return buildBffErrorResponse(400, 'SYS_002', message, {
        data: { customerEmail: message },
      });
    }

    const assertionResult = await getServerBookingContactAssertion({
      tenantCode,
      expectedEmail: input.customerEmail,
      secretConfig,
    });

    if (!assertionResult.ok) {
      if (assertionResult.reason === 'email_mismatch') {
        const message = 'Email đặt lịch phải trùng với email người nhận đã xác minh.';
        return buildBffErrorResponse(400, 'SYS_002', message, {
          data: { customerEmail: message },
        });
      }

      if (sessionLookup.status !== 'authenticated' && widgetLookup.status !== 'absent') {
        return buildWidgetSessionExpiredResponse();
      }

      const errorMessage =
        assertionResult.reason === 'replayed'
          ? 'Phiên xác minh người nhận đã được sử dụng. Vui lòng xác minh lại email người nhận.'
          : 'Vui lòng xác minh email người nhận trước khi đặt lịch hẹn.';
      const errorResponse = buildBffErrorResponse(401, 'AUTH_008', errorMessage);
      clearBookingContactAssertion(errorResponse, tenantCode);
      return errorResponse;
    }

    delegatedAssertion = assertionResult.assertion;
  } else if (widgetSession) {
    const assertedEmail = widgetSession.email.trim().toLowerCase();
    if (assertedEmail && input.customerEmail.toLowerCase() !== assertedEmail) {
      const message = 'Email đặt lịch phải trùng với email đã xác minh.';
      return buildBffErrorResponse(400, 'SYS_002', message, {
        data: { customerEmail: message },
      });
    }

    const assertedPhone = widgetSession.phoneNumber.trim();
    if (assertedPhone && input.customerPhone !== assertedPhone) {
      const message = 'Số điện thoại đặt lịch phải trùng với số điện thoại đã gắn với phiên.';
      return buildBffErrorResponse(400, 'SYS_002', message, {
        data: { customerPhone: message },
      });
    }
  } else {
    if (sessionLookup.status !== 'authenticated') {
      if (widgetLookup.status !== 'absent') {
        return buildWidgetSessionExpiredResponse();
      }
      return buildBffErrorResponse(
        401,
        'AUTH_008',
        'Vui lòng xác minh email trước khi đặt lịch hẹn.'
      );
    }

    if (input.customerEmail.toLowerCase() !== sessionLookup.session.verifiedEmail.toLowerCase()) {
      const message = 'Email đặt lịch phải trùng với email đã xác minh.';
      return buildBffErrorResponse(400, 'SYS_002', message, {
        data: { customerEmail: message },
      });
    }

    if (
      sessionLookup.session.claimedPhone &&
      input.customerPhone !== sessionLookup.session.claimedPhone
    ) {
      const message = 'Số điện thoại đặt lịch phải trùng với số điện thoại đã gắn với phiên.';
      return buildBffErrorResponse(400, 'SYS_002', message, {
        data: { customerPhone: message },
      });
    }
  }

  const upstreamBody: Record<string, unknown> = {
    slotId: input.slotId,
    holdingToken: input.holdingToken,
    customerName: input.customerName,
    customerPhone: input.customerPhone,
    customerEmail: input.customerEmail,
  };
  if (input.notes) {
    upstreamBody.notes = input.notes;
  }
  if (input.requestedProviderId) {
    upstreamBody.requestedProviderId = input.requestedProviderId;
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${backendUrl}/api/v1/public/appointments`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Tenant-Code': tenantCode,
      },
      credentials: 'omit',
      body: JSON.stringify(upstreamBody),
    });
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Không thể kết nối để xác nhận đặt lịch. Vui lòng thử lại sau.'
    );
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return buildBffErrorResponse(
      upstream.status === 503 ? 503 : 502,
      'SYS_001',
      'Phản hồi tạo lịch hẹn không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  if (!upstream.ok) {
    return buildMappedBookingErrorResponse({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });
  }

  const parsedCreated = upstreamCreateEnvelopeSchema.safeParse(payload);
  if (!parsedCreated.success) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Phản hồi tạo lịch hẹn không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  const bookedFor = isDelegated ? 'other' : 'self';
  const summary = buildCreatedAppointmentSummary(parsedCreated.data.data, bookedFor);

  let responseSession;
  let lookupAttestationToken: string | undefined;
  let preparedPhoneUpdate: PreparedCustomerSessionUpdate | null = null;
  let shouldClearDelegatedAssertion = false;
  if (isDelegated && delegatedAssertion) {
    markBookingContactAssertionConsumed(delegatedAssertion);
    shouldClearDelegatedAssertion = true;
    responseSession = toPublicBookingContactSession(delegatedAssertion);
  } else if (widgetSession) {
    responseSession = toPublicWidgetCustomerSession(widgetSession, {
      verifiedEmail: widgetSession.email.trim() || input.customerEmail,
      claimedPhone: input.customerPhone,
    });
    lookupAttestationToken = await signLookupAttestation(
      {
        tenantCode,
        appointmentCode: parsedCreated.data.data.appointmentCode,
        customerPhone: parsedCreated.data.data.customerPhone,
        secretConfig,
      },
      secretConfig
    );
  } else if (sessionLookup.status === 'authenticated') {
    preparedPhoneUpdate = await prepareCustomerClaimedPhoneUpdate(
      sessionLookup.store,
      tenantCode,
      input.customerPhone,
      {
        secretConfig,
      }
    );
    responseSession = toPublicCustomerSession(
      preparedPhoneUpdate?.session ?? sessionLookup.session
    );
  } else {
    return buildBffErrorResponse(
      401,
      'AUTH_008',
      'Vui lòng xác minh email trước khi đặt lịch hẹn.'
    );
  }

  const response = NextResponse.json(
    {
      success: true,
      data: {
        appointment: summary,
        session: responseSession,
        ...(lookupAttestationToken ? { lookupAttestationToken } : {}),
      },
    },
    {
      status: 201,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );

  if (shouldClearDelegatedAssertion) {
    clearBookingContactAssertion(response, tenantCode);
  } else if (preparedPhoneUpdate) {
    applyCustomerSessionUpdate(response, preparedPhoneUpdate);
  }

  await issueLookupAttestation(response, {
    tenantCode,
    appointmentCode: parsedCreated.data.data.appointmentCode,
    customerPhone: parsedCreated.data.data.customerPhone,
    secretConfig,
  });

  return response;
}
