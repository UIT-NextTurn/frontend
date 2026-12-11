import { NextResponse } from 'next/server';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import {
  buildAppointmentLookupFailureResponse,
  buildAppointmentNotFoundResponse,
  collectFieldErrors,
  readServerLookupCredentials,
} from '@/features/appointments/appointment-bff';
import {
  APPOINTMENT_LOOKUP_UNAVAILABLE_MESSAGE,
  fetchAppointmentByCodeAndPhone,
  sessionMatchesAppointment,
  toPublicAppointment,
} from '@/features/appointments/appointment-lookup-service';
import { appointmentLookupRequestSchema } from '@/features/appointments/appointment.schema';
import { issueLookupAttestation } from '@/features/appointments/lookup-attestation';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import { CUSTOMER_RATE_LIMIT_POLICIES, enforceCustomerRateLimits } from '@/lib/bff/rate-limit';

const INVALID_BODY_FIELD_ERRORS = {
  appointmentCode: 'Vui lòng nhập mã lịch hẹn.',
  customerPhone: 'Vui lòng nhập số điện thoại.',
} as const;

export interface AppointmentLookupRouteContext {
  params: Promise<{ tenantSlug: string }>;
}

/**
 * Standalone Appointment lookup BFF handler. The phone travels only in the POST
 * body, `appointmentId` is resolved and dropped server-side, and successful
 * lookups mint a 15-minute `httpOnly` attestation so the confirmation route can
 * reveal the QR without a second verification.
 */
export async function POST(request: Request, { params }: AppointmentLookupRouteContext) {
  const csrfFailure = enforceCsrfProtection(request);
  if (csrfFailure) {
    return csrfFailure;
  }

  const { tenantSlug } = await params;
  const parsedTenantCode = tenantCodeSchema.safeParse(tenantSlug);
  if (!parsedTenantCode.success) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã cơ sở không hợp lệ.');
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return buildBffErrorResponse(400, 'SYS_002', 'Dữ liệu yêu cầu không hợp lệ.', {
      data: { ...INVALID_BODY_FIELD_ERRORS },
    });
  }

  const parsedInput = appointmentLookupRequestSchema.safeParse(rawBody);
  if (!parsedInput.success) {
    const fieldErrors = collectFieldErrors(parsedInput.error.issues, 'appointmentCode');
    return buildBffErrorResponse(400, 'SYS_002', 'Thông tin tra cứu không hợp lệ.', {
      data: fieldErrors,
    });
  }

  const { appointmentCode, customerPhone } = parsedInput.data;
  const tenantCode = parsedTenantCode.data;

  const rateLimitFailure = enforceCustomerRateLimits(
    CUSTOMER_RATE_LIMIT_POLICIES.appointmentLookup(request, customerPhone, appointmentCode)
  );
  if (rateLimitFailure) {
    return rateLimitFailure;
  }

  const { session } = await readServerLookupCredentials(tenantCode, appointmentCode);
  if (session?.claimedPhone && session.claimedPhone !== customerPhone) {
    return buildAppointmentNotFoundResponse();
  }

  const result = await fetchAppointmentByCodeAndPhone({
    tenantCode,
    appointmentCode,
    customerPhone,
  });
  if (!result.ok) {
    return buildAppointmentLookupFailureResponse(result);
  }

  if (session && !sessionMatchesAppointment(result.appointment, session)) {
    return buildAppointmentNotFoundResponse();
  }

  const response = NextResponse.json(
    {
      success: true,
      data: {
        appointment: toPublicAppointment(result.appointment),
        qrReveal: { immediate: true },
      },
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    }
  );

  try {
    issueLookupAttestation(response, {
      tenantCode,
      appointmentCode: result.appointment.appointmentCode,
      customerPhone: result.appointment.customerPhone,
    });
  } catch {
    return buildBffErrorResponse(503, 'SYS_001', APPOINTMENT_LOOKUP_UNAVAILABLE_MESSAGE);
  }

  return response;
}
