import { NextResponse } from 'next/server';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import {
  buildAppointmentLookupFailureResponse,
  buildAppointmentNotFoundResponse,
  buildVerificationRequiredResponse,
  collectFieldErrors,
  doesServerCredentialsMatchAppointment,
  readServerLookupCredentials,
  resolveCustomerPhoneFromCredentials,
} from '@/features/appointments/appointment-bff';
import {
  APPOINTMENT_QR_VERIFICATION_REQUIRED_MESSAGE,
  fetchAppointmentByCodeAndPhone,
} from '@/features/appointments/appointment-lookup-service';
import {
  appointmentCodeSchema,
  appointmentQrRevealRequestSchema,
} from '@/features/appointments/appointment.schema';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import { CUSTOMER_RATE_LIMIT_POLICIES, enforceCustomerRateLimits } from '@/lib/bff/rate-limit';
import { buildWidgetSessionExpiredResponse } from '@/lib/widget/widget-session';

export interface AppointmentQrRouteContext {
  params: Promise<{ tenantSlug: string; appointmentCode: string }>;
}

async function readOptionalBody(request: Request): Promise<unknown> {
  const rawText = await request.text();
  if (!rawText.trim()) {
    return {};
  }
  const parsed: unknown = JSON.parse(rawText);
  return parsed;
}

/**
 * Memory-only QR reveal BFF handler. The token is returned only in this JSON
 * response after a matching session, a valid lookup attestation, or inline
 * code-and-phone proof. It is never written to a cookie, storage, or URL.
 */
export async function POST(request: Request, { params }: AppointmentQrRouteContext) {
  const csrfFailure = enforceCsrfProtection(request, { allowEmbeddedCrossSiteIframe: true });
  if (csrfFailure) {
    return csrfFailure;
  }

  const { tenantSlug, appointmentCode: rawAppointmentCode } = await params;
  const parsedTenantCode = tenantCodeSchema.safeParse(tenantSlug);
  if (!parsedTenantCode.success) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã cơ sở không hợp lệ.');
  }

  const parsedAppointmentCode = appointmentCodeSchema.safeParse(rawAppointmentCode);
  if (!parsedAppointmentCode.success) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã lịch hẹn không đúng định dạng.');
  }

  let rawBody: unknown;
  try {
    rawBody = await readOptionalBody(request);
  } catch {
    return buildBffErrorResponse(400, 'SYS_002', 'Dữ liệu yêu cầu không hợp lệ.', {
      data: { customerPhone: 'Vui lòng nhập số điện thoại.' },
    });
  }

  const parsedBody = appointmentQrRevealRequestSchema.safeParse(rawBody);
  if (!parsedBody.success) {
    const fieldErrors = collectFieldErrors(parsedBody.error.issues, 'customerPhone');
    return buildBffErrorResponse(400, 'SYS_002', 'Thông tin xác minh không hợp lệ.', {
      data: fieldErrors,
    });
  }

  const tenantCode = parsedTenantCode.data;
  const appointmentCode = parsedAppointmentCode.data;

  const credentials = await readServerLookupCredentials(
    tenantCode,
    appointmentCode,
    request,
    parsedBody.data.customerPhone
  );
  if (credentials.widgetExpired) {
    return buildWidgetSessionExpiredResponse();
  }

  const customerPhone = resolveCustomerPhoneFromCredentials(
    credentials,
    parsedBody.data.customerPhone
  );

  if (!customerPhone) {
    return buildVerificationRequiredResponse({
      message: APPOINTMENT_QR_VERIFICATION_REQUIRED_MESSAGE,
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
  const hasExplicitPhoneProof = Boolean(
    parsedBody.data.customerPhone &&
    parsedBody.data.customerPhone === result.appointment.customerPhone
  );
  if (
    !hasAttestationProof &&
    !hasExplicitPhoneProof &&
    !doesServerCredentialsMatchAppointment(result.appointment, credentials)
  ) {
    return buildAppointmentNotFoundResponse();
  }

  const qrToken = result.appointment.qrToken?.trim();
  if (!qrToken) {
    return buildAppointmentNotFoundResponse();
  }

  return NextResponse.json(
    {
      success: true,
      data: { qrToken },
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}
