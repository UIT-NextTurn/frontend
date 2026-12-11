import 'server-only';

import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';

import {
  BOOKING_CONTACT_COOKIE_NAME,
  type BookingContactAssertion,
  clearBookingContactAssertion,
  verifyBookingContactAssertion,
} from '@/lib/auth/booking-contact-assertion';
import { buildBffErrorResponse, buildMappedBackendErrorResponse } from '@/lib/bff/envelope';
import {
  getServerCustomerSessionForTenant,
  type CustomerTenantSession,
} from '@/lib/auth/customer-session';
import type { CustomerSessionSecretConfig } from '@/lib/env';

import {
  APPOINTMENT_LOOKUP_INVALID_MESSAGE,
  APPOINTMENT_LOOKUP_NOT_FOUND_MESSAGE,
  APPOINTMENT_LOOKUP_UNAVAILABLE_MESSAGE,
  type AppointmentLookupFetchResult,
  type BackendAppointment,
  sessionMatchesAppointment,
} from './appointment-lookup-service';
import {
  LOOKUP_ATTESTATION_COOKIE_NAME,
  readLookupAttestation,
  type LookupAttestation,
} from './lookup-attestation';

export interface ServerLookupCredentials {
  session: CustomerTenantSession | null;
  attestation: LookupAttestation | null;
}

/**
 * Reads the Tenant-scoped Customer session and any short-lived lookup
 * attestation bound to this specific Appointment. Missing or invalid cookies
 * degrade to no credential instead of failing the page.
 */
export async function readServerLookupCredentials(
  tenantCode: string,
  appointmentCode: string
): Promise<ServerLookupCredentials> {
  const cookieStore = await cookies();
  const rawAttestation = cookieStore.get(LOOKUP_ATTESTATION_COOKIE_NAME)?.value;

  let attestation: LookupAttestation | null = null;
  try {
    attestation = readLookupAttestation(rawAttestation, { tenantCode, appointmentCode });
  } catch {
    attestation = null;
  }

  let session: CustomerTenantSession | null = null;
  try {
    const lookup = await getServerCustomerSessionForTenant(tenantCode);
    session = lookup.status === 'authenticated' ? lookup.session : null;
  } catch {
    session = null;
  }

  return { session, attestation };
}

/**
 * Builds the shared generic not-found response so missing and mismatched
 * Appointments remain indistinguishable to a browser.
 */
export function buildAppointmentNotFoundResponse(): NextResponse {
  return buildBffErrorResponse(404, 'SYS_001', APPOINTMENT_LOOKUP_NOT_FOUND_MESSAGE);
}

export interface VerificationRequiredResponseOptions {
  message: string;
  verificationPurpose?: 'qr_reveal' | 'delegated_manage';
}

/**
 * Builds the verification-required response used before any Appointment data
 * can be resolved or before a delegated Appointment can be mutated.
 */
export function buildVerificationRequiredResponse(
  options: VerificationRequiredResponseOptions
): NextResponse {
  return buildBffErrorResponse(401, 'SYS_001', options.message, {
    requiresVerification: true,
    ...(options.verificationPurpose ? { verificationPurpose: options.verificationPurpose } : {}),
  });
}

export const DELEGATED_MANAGE_OTP_REQUIRED_MESSAGE =
  'Lịch hẹn này thuộc người nhận. Vui lòng nhập mã xác minh gửi tới email người nhận để thay đổi.';

export type AppointmentMutationAuthorizationResult =
  | { ok: true; assertionToConsume: BookingContactAssertion | null }
  | { ok: false; response: NextResponse };

export interface AuthorizeAppointmentMutationInput {
  tenantCode: string;
  appointment: BackendAppointment;
  session: CustomerTenantSession | null;
  attestation?: LookupAttestation | null;
  explicitCustomerPhone?: string;
  secretConfig?: CustomerSessionSecretConfig;
}

/**
 * Enforces booking-contact ownership for Cancel and Reschedule. Initiating
 * sessions cannot mutate a delegated Appointment without a valid, matching,
 * unused `nt_booking_contact` assertion (`purpose="delegated_manage"`), while
 * legacy email-less Appointments require standalone code-and-phone proof.
 */
export async function authorizeAppointmentMutation(
  input: AuthorizeAppointmentMutationInput
): Promise<AppointmentMutationAuthorizationResult> {
  const cookieStore = await cookies();
  const rawBookingContactCookie = cookieStore.get(BOOKING_CONTACT_COOKIE_NAME)?.value;
  const appointmentEmail = input.appointment.customerEmail?.trim().toLowerCase() ?? '';
  const hasCodeAndPhoneProof = Boolean(
    (input.attestation && input.attestation.customerPhone === input.appointment.customerPhone) ||
    (input.explicitCustomerPhone && input.explicitCustomerPhone === input.appointment.customerPhone)
  );

  if (input.session) {
    if (sessionMatchesAppointment(input.appointment, input.session)) {
      return { ok: true, assertionToConsume: null };
    }

    if (!appointmentEmail) {
      if (hasCodeAndPhoneProof) {
        return { ok: true, assertionToConsume: null };
      }
      return { ok: false, response: buildAppointmentNotFoundResponse() };
    }

    const sessionEmail = input.session.verifiedEmail.trim().toLowerCase();
    if (appointmentEmail === sessionEmail) {
      return { ok: false, response: buildAppointmentNotFoundResponse() };
    }

    const assertionResult = verifyBookingContactAssertion(rawBookingContactCookie, {
      tenantCode: input.tenantCode,
      secretConfig: input.secretConfig,
    });

    if (!assertionResult.ok) {
      const response = buildVerificationRequiredResponse({
        message: DELEGATED_MANAGE_OTP_REQUIRED_MESSAGE,
        verificationPurpose: 'delegated_manage',
      });
      if (assertionResult.reason === 'replayed' || assertionResult.reason === 'expired') {
        clearBookingContactAssertion(response);
      }
      return { ok: false, response };
    }

    if (assertionResult.assertion.verifiedEmail.trim().toLowerCase() !== appointmentEmail) {
      const notFound = buildAppointmentNotFoundResponse();
      clearBookingContactAssertion(notFound);
      return { ok: false, response: notFound };
    }

    return { ok: true, assertionToConsume: assertionResult.assertion };
  }

  if (rawBookingContactCookie?.trim()) {
    const assertionResult = verifyBookingContactAssertion(rawBookingContactCookie, {
      tenantCode: input.tenantCode,
      secretConfig: input.secretConfig,
    });

    if (!assertionResult.ok) {
      const response = buildVerificationRequiredResponse({
        message: DELEGATED_MANAGE_OTP_REQUIRED_MESSAGE,
        verificationPurpose: 'delegated_manage',
      });
      if (assertionResult.reason === 'replayed' || assertionResult.reason === 'expired') {
        clearBookingContactAssertion(response);
      }
      return { ok: false, response };
    }

    if (
      appointmentEmail &&
      assertionResult.assertion.verifiedEmail.trim().toLowerCase() !== appointmentEmail
    ) {
      const notFound = buildAppointmentNotFoundResponse();
      clearBookingContactAssertion(notFound);
      return { ok: false, response: notFound };
    }

    return { ok: true, assertionToConsume: assertionResult.assertion };
  }

  return { ok: true, assertionToConsume: null };
}

/**
 * Maps a resolved lookup failure onto a Customer-safe BFF response with no raw
 * backend codes. Unavailable and invalid responses never leak existence.
 */
export function buildAppointmentLookupFailureResponse(
  result: Exclude<AppointmentLookupFetchResult, { ok: true }>
): NextResponse {
  switch (result.kind) {
    case 'not_found':
      return buildAppointmentNotFoundResponse();
    case 'unavailable':
      return buildBffErrorResponse(503, 'SYS_001', APPOINTMENT_LOOKUP_UNAVAILABLE_MESSAGE);
    case 'invalid_response':
      return buildBffErrorResponse(502, 'SYS_001', APPOINTMENT_LOOKUP_INVALID_MESSAGE);
    case 'upstream':
      return buildMappedBackendErrorResponse({
        upstreamStatus: result.upstreamStatus,
        payload: result.payload,
        retryAfterHeader: result.retryAfterHeader,
      });
  }
}

/**
 * Collects Vietnamese field messages from a Zod issue list for `400 SYS_002`.
 */
export function collectFieldErrors(
  issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>,
  fallbackField: string
): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of issues) {
    const field = String(issue.path[0] ?? fallbackField);
    if (!fieldErrors[field]) {
      fieldErrors[field] = issue.message;
    }
  }
  if (Object.keys(fieldErrors).length === 0) {
    fieldErrors[fallbackField] = 'Thông tin tra cứu không hợp lệ.';
  }
  return fieldErrors;
}
