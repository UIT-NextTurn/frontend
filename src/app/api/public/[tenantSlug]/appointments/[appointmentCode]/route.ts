import { NextResponse } from 'next/server';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import {
  buildAppointmentLookupFailureResponse,
  buildAppointmentNotFoundResponse,
  buildVerificationRequiredResponse,
  doesServerCredentialsMatchAppointment,
  readServerLookupCredentials,
  resolveCustomerPhoneFromCredentials,
} from '@/features/appointments/appointment-bff';
import {
  APPOINTMENT_VERIFICATION_REQUIRED_MESSAGE,
  fetchAppointmentByCodeAndPhone,
  toPublicAppointment,
} from '@/features/appointments/appointment-lookup-service';
import { appointmentCodeSchema } from '@/features/appointments/appointment.schema';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { CUSTOMER_RATE_LIMIT_POLICIES, enforceCustomerRateLimits } from '@/lib/bff/rate-limit';
import { buildWidgetSessionExpiredResponse } from '@/lib/widget/widget-session';

export interface AppointmentConfirmationRouteContext {
  params: Promise<{ tenantSlug: string; appointmentCode: string }>;
}

/**
 * Appointment confirmation BFF handler. It resolves the Appointment from a
 * matching Customer session phone or from the short-lived lookup attestation,
 * enforces session contact ownership, and returns only the Customer-safe
 * confirmation projection. `appointmentId` and the QR token never leave it.
 */
export async function GET(request: Request, { params }: AppointmentConfirmationRouteContext) {
  const { tenantSlug, appointmentCode: rawAppointmentCode } = await params;
  const parsedTenantCode = tenantCodeSchema.safeParse(tenantSlug);
  if (!parsedTenantCode.success) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã cơ sở không hợp lệ.');
  }

  const parsedAppointmentCode = appointmentCodeSchema.safeParse(rawAppointmentCode);
  if (!parsedAppointmentCode.success) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã lịch hẹn không đúng định dạng.');
  }

  const tenantCode = parsedTenantCode.data;
  const appointmentCode = parsedAppointmentCode.data;

  const credentials = await readServerLookupCredentials(tenantCode, appointmentCode, request);
  if (credentials.widgetExpired) {
    return buildWidgetSessionExpiredResponse();
  }

  const customerPhone = resolveCustomerPhoneFromCredentials(credentials);
  if (!customerPhone) {
    return buildVerificationRequiredResponse({
      message: APPOINTMENT_VERIFICATION_REQUIRED_MESSAGE,
    });
  }

  const rateLimitFailure = enforceCustomerRateLimits(
    CUSTOMER_RATE_LIMIT_POLICIES.appointmentLookup(request, customerPhone, appointmentCode)
  );
  if (rateLimitFailure) {
    return rateLimitFailure;
  }

  const result = await fetchAppointmentByCodeAndPhone({
    tenantCode,
    appointmentCode,
    customerPhone,
  });
  if (!result.ok) {
    return buildAppointmentLookupFailureResponse(result);
  }

  const hasAttestationProof = Boolean(
    credentials.attestation &&
    credentials.attestation.customerPhone === result.appointment.customerPhone
  );
  if (
    !hasAttestationProof &&
    !doesServerCredentialsMatchAppointment(result.appointment, credentials)
  ) {
    return buildAppointmentNotFoundResponse();
  }

  return NextResponse.json(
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
}
