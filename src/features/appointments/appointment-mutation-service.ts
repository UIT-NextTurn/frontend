import 'server-only';

import { NextResponse } from 'next/server';
import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { mapBookingBackendError } from '@/features/booking/booking-bff-errors';
import { bookingPolicyEnvelopeSchema } from '@/features/discovery/discovery.schemas';
import {
  clearBookingContactAssertion,
  isCrossSiteBookingContactRequest,
  markBookingContactAssertionConsumed,
} from '@/lib/auth/booking-contact-assertion';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import { backendErrorEnvelopeSchema, buildBffErrorResponse } from '@/lib/bff/envelope';
import { CUSTOMER_RATE_LIMIT_POLICIES, enforceCustomerRateLimits } from '@/lib/bff/rate-limit';
import { getCustomerSessionSecretConfig, getServerEnv } from '@/lib/env';
import { buildWidgetSessionExpiredResponse } from '@/lib/widget/widget-session';

import {
  authorizeAppointmentMutation,
  buildAppointmentLookupFailureResponse,
  buildVerificationRequiredResponse,
  collectFieldErrors,
  readServerLookupCredentials,
  resolveCustomerPhoneFromCredentials,
} from './appointment-bff';
import {
  APPOINTMENT_LOOKUP_UNAVAILABLE_MESSAGE,
  APPOINTMENT_VERIFICATION_REQUIRED_MESSAGE,
  backendAppointmentSchema,
  fetchAppointmentByCodeAndPhone,
  toPublicAppointment,
} from './appointment-lookup-service';
import {
  appointmentCodeSchema,
  type AppointmentRescheduleRequest,
  resolveRescheduleProviderChange,
} from './appointment.schema';

export const DEFAULT_CANCEL_REASON_FALLBACK =
  '(customer does not provide a reason; this is an automatically injected message)';

const mutationEnvelopeSchema = z.object({
  success: z.literal(true),
  data: backendAppointmentSchema,
});

/**
 * Resolves the effective cancellation reason forwarded to the backend. Blank or
 * omitted reasons inject the required backend fallback string server-side so
 * UI copy never exposes the forced-reason backend rule.
 */
export function resolveEffectiveCancelReason(rawReason?: string): string {
  const trimmed = rawReason?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : DEFAULT_CANCEL_REASON_FALLBACK;
}

/**
 * Builds the upstream `PUT /api/v1/public/appointments/{id}/reschedule` payload
 * distinguishing preservation (omits provider keys), explicit replacement
 * (`requestedProviderId`), and explicit pooled clearing (`clearRequestedProvider: true`).
 */
export function buildUpstreamRescheduleBody(
  customerPhone: string,
  input: AppointmentRescheduleRequest
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    customerPhone,
    newSlotId: input.newSlotId,
  };
  const providerChange = resolveRescheduleProviderChange(input);
  if (providerChange.kind === 'replace') {
    body.requestedProviderId = providerChange.requestedProviderId;
  } else if (providerChange.kind === 'clear') {
    body.clearRequestedProvider = true;
    body.requestedProviderId = null;
  }
  return body;
}

/**
 * Formats plain Vietnamese deadline error copy for `APPT_007`, interpolating
 * the Tenant's `cancellationDeadlineHours` when available.
 */
function formatAppt007DeadlineMessage(cancellationDeadlineHours?: number): string {
  if (
    typeof cancellationDeadlineHours === 'number' &&
    Number.isFinite(cancellationDeadlineHours) &&
    cancellationDeadlineHours >= 0
  ) {
    return `Đã quá thời hạn thay đổi lịch hẹn (trước giờ hẹn ít nhất ${cancellationDeadlineHours} giờ). Vui lòng liên hệ trực tiếp cơ sở.`;
  }
  return 'Đã quá thời hạn hủy hoặc đổi lịch hẹn theo quy định của cơ sở. Vui lòng liên hệ trực tiếp cơ sở.';
}

async function fetchTenantCancellationDeadlineHours(
  backendUrl: string,
  tenantCode: string
): Promise<number | undefined> {
  try {
    const upstream = await fetch(`${backendUrl}/api/v1/public/calendar/settings`, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'X-Tenant-Code': tenantCode,
      },
      credentials: 'omit',
    });
    if (!upstream.ok) {
      return undefined;
    }
    const payload: unknown = await upstream.json();
    const parsed = bookingPolicyEnvelopeSchema.safeParse(payload);
    return parsed.success ? parsed.data.data.cancellationDeadlineHours : undefined;
  } catch {
    return undefined;
  }
}

export interface AppointmentMutationRouteInput<TBody extends { customerPhone?: string }> {
  request: Request;
  params: Promise<{ tenantSlug: string; appointmentCode: string }>;
  bodySchema: z.ZodType<TBody>;
  allowEmptyBody: boolean;
  invalidBodyField: string;
  buildUpstreamRequest: (
    appointmentId: string,
    customerPhone: string,
    parsedBody: TBody
  ) => {
    pathSuffix: string;
    method: 'POST' | 'PUT';
    body: Record<string, unknown>;
  };
}

/**
 * Shared server-side execution pipeline for Appointment Cancel and Reschedule BFF
 * handlers: enforces CSRF, path/body validation, mutation rate limits,
 * server-side `appointmentId` lookup, delegated booking-contact ownership,
 * dynamic `APPT_007` deadline formatting, and single-use `nt_booking_contact`
 * consumption upon upstream `200`.
 */
export async function executeAppointmentMutation<TBody extends { customerPhone?: string }>(
  options: AppointmentMutationRouteInput<TBody>
): Promise<NextResponse> {
  const csrfFailure = enforceCsrfProtection(options.request, {
    allowEmbeddedCrossSiteIframe: true,
  });
  if (csrfFailure) {
    return csrfFailure;
  }

  const { tenantSlug, appointmentCode: rawAppointmentCode } = await options.params;
  const parsedTenant = tenantCodeSchema.safeParse(tenantSlug);
  if (!parsedTenant.success) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã cơ sở không hợp lệ.');
  }

  const parsedCode = appointmentCodeSchema.safeParse(rawAppointmentCode);
  if (!parsedCode.success) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã lịch hẹn không đúng định dạng.');
  }

  let rawBody: unknown;
  try {
    const rawText = await options.request.text();
    if (!rawText.trim()) {
      rawBody = options.allowEmptyBody ? {} : null;
    } else {
      rawBody = JSON.parse(rawText);
    }
  } catch {
    return buildBffErrorResponse(400, 'SYS_002', 'Dữ liệu yêu cầu không hợp lệ.');
  }

  if (rawBody === null) {
    return buildBffErrorResponse(400, 'SYS_002', 'Dữ liệu yêu cầu không hợp lệ.');
  }

  const parsedInput = options.bodySchema.safeParse(rawBody);
  if (!parsedInput.success) {
    const fieldErrors = collectFieldErrors(parsedInput.error.issues, options.invalidBodyField);
    const firstMessage = parsedInput.error.issues[0]?.message ?? 'Thông tin yêu cầu không hợp lệ.';
    return buildBffErrorResponse(400, 'SYS_002', firstMessage, {
      data: fieldErrors,
    });
  }

  const tenantCode = parsedTenant.data;
  const appointmentCode = parsedCode.data;

  let backendUrl: string;
  let secretConfig: ReturnType<typeof getCustomerSessionSecretConfig>;
  try {
    backendUrl = getServerEnv().backendUrl;
    secretConfig = getCustomerSessionSecretConfig();
  } catch {
    return buildBffErrorResponse(503, 'SYS_001', APPOINTMENT_LOOKUP_UNAVAILABLE_MESSAGE);
  }

  const credentials = await readServerLookupCredentials(
    tenantCode,
    appointmentCode,
    options.request,
    parsedInput.data.customerPhone
  );
  if (credentials.widgetExpired) {
    return buildWidgetSessionExpiredResponse();
  }

  const customerPhone = resolveCustomerPhoneFromCredentials(
    credentials,
    parsedInput.data.customerPhone
  );
  if (!customerPhone) {
    return buildVerificationRequiredResponse({
      message: APPOINTMENT_VERIFICATION_REQUIRED_MESSAGE,
    });
  }

  const rateLimitFailure = enforceCustomerRateLimits(
    CUSTOMER_RATE_LIMIT_POLICIES.appointmentMutation(
      options.request,
      customerPhone,
      appointmentCode
    )
  );
  if (rateLimitFailure) {
    return rateLimitFailure;
  }

  const lookupResult = await fetchAppointmentByCodeAndPhone({
    tenantCode,
    appointmentCode,
    customerPhone,
  });
  if (!lookupResult.ok) {
    return buildAppointmentLookupFailureResponse(lookupResult);
  }

  const authResult = await authorizeAppointmentMutation({
    tenantCode,
    appointment: lookupResult.appointment,
    session: credentials.session,
    widgetSession: credentials.widgetSession,
    attestation: credentials.attestation,
    explicitCustomerPhone: parsedInput.data.customerPhone,
    secretConfig,
    request: options.request,
  });
  if (!authResult.ok) {
    return authResult.response;
  }

  const upstreamSpec = options.buildUpstreamRequest(
    lookupResult.appointment.id,
    lookupResult.appointment.customerPhone,
    parsedInput.data
  );

  let upstream: Response;
  try {
    upstream = await fetch(`${backendUrl}${upstreamSpec.pathSuffix}`, {
      method: upstreamSpec.method,
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Tenant-Code': tenantCode,
      },
      credentials: 'omit',
      body: JSON.stringify(upstreamSpec.body),
    });
  } catch {
    return buildBffErrorResponse(503, 'SYS_001', APPOINTMENT_LOOKUP_UNAVAILABLE_MESSAGE);
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return buildBffErrorResponse(
      upstream.status === 503 ? 503 : 502,
      'SYS_001',
      'Phản hồi cập nhật lịch hẹn không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  if (!upstream.ok) {
    const errorEnvelope = backendErrorEnvelopeSchema.safeParse(payload);
    const errorCode = errorEnvelope.success ? errorEnvelope.data.errorCode : undefined;
    const mapped = mapBookingBackendError({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });

    if (errorCode === 'APPT_007') {
      const cancellationDeadlineHours = await fetchTenantCancellationDeadlineHours(
        backendUrl,
        tenantCode
      );
      const body: Record<string, unknown> = {
        success: false,
        errorCode: 'APPT_007',
        message: formatAppt007DeadlineMessage(cancellationDeadlineHours),
      };
      if (cancellationDeadlineHours !== undefined) {
        body.cancellationDeadlineHours = cancellationDeadlineHours;
      }
      return NextResponse.json(body, { status: mapped.status });
    }

    const errorBody: Record<string, unknown> = {
      success: false,
      errorCode: mapped.errorCode,
      message: mapped.message,
    };
    if (mapped.data) {
      errorBody.data = mapped.data;
    }
    const errResponse = NextResponse.json(errorBody, { status: mapped.status });
    if (mapped.retryAfterSeconds !== undefined) {
      errResponse.headers.set('Retry-After', String(mapped.retryAfterSeconds));
    }
    return errResponse;
  }

  const parsedUpdated = mutationEnvelopeSchema.safeParse(payload);
  if (!parsedUpdated.success) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Phản hồi cập nhật lịch hẹn không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  const response = NextResponse.json(
    {
      success: true,
      data: {
        appointment: toPublicAppointment(parsedUpdated.data.data),
      },
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    }
  );

  if (authResult.assertionToConsume) {
    markBookingContactAssertionConsumed(authResult.assertionToConsume);
    clearBookingContactAssertion(response, tenantCode, {
      crossSite: isCrossSiteBookingContactRequest(options.request),
    });
  }

  return response;
}
