import 'server-only';

import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';

import {
  BOOKING_CONTACT_HEADER_NAME,
  type BookingContactAssertion,
  clearBookingContactAssertion,
  getBookingContactCookieName,
  isCrossSiteBookingContactRequest,
  verifyBookingContactAssertion,
} from '@/lib/auth/booking-contact-assertion';
import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { buildBffErrorResponse, buildMappedBackendErrorResponse } from '@/lib/bff/envelope';
import {
  getServerCustomerSessionForTenant,
  type CustomerTenantSession,
} from '@/lib/auth/customer-session';
import type { CustomerSessionSecretConfig } from '@/lib/env';
import {
  resolveServerWidgetSessionForTenant,
  type WidgetSessionPayload,
} from '@/lib/widget/widget-session';

import {
  APPOINTMENT_LOOKUP_INVALID_MESSAGE,
  APPOINTMENT_LOOKUP_NOT_FOUND_MESSAGE,
  APPOINTMENT_LOOKUP_UNAVAILABLE_MESSAGE,
  type AppointmentLookupFetchResult,
  type BackendAppointment,
  sessionMatchesAppointment,
  widgetSessionMatchesAppointment,
} from './appointment-lookup-service';
import {
  getLookupAttestationCookieName,
  LOOKUP_ATTESTATION_HEADER_NAME,
  readLookupAttestation,
  type LookupAttestation,
} from './lookup-attestation';

export interface ServerLookupCredentials {
  session: CustomerTenantSession | null;
  widgetSession: WidgetSessionPayload | null;
  widgetExpired: boolean;
  attestation: LookupAttestation | null;
}

/**
 * Reads the Tenant-scoped Customer session, optional Widget session
 * (`nt_widget_session` or `X-NextTurn-Widget-Session`), and any short-lived
 * lookup attestation bound to this specific Appointment. Missing or invalid
 * cookies degrade to no credential instead of failing the page; an invalid,
 * expired, or revoked `X-NextTurn-Widget-Session` header always sets
 * `widgetExpired`, whereas an expired or revoked same-Tenant `nt_widget_session`
 * cookie sets `widgetExpired` only when no valid web OTP session, lookup
 * attestation, or explicit code-and-phone proof is present.
 */
export async function readServerLookupCredentials(
  tenantCode: string,
  appointmentCode: string,
  request?: Request,
  explicitCustomerPhone?: string
): Promise<ServerLookupCredentials> {
  const cookieStore = await cookies();
  const parsedTenant = tenantCodeSchema.safeParse(tenantCode);
  const rawAttestationCookie = parsedTenant.success
    ? cookieStore.get(getLookupAttestationCookieName(parsedTenant.data))?.value?.trim()
    : undefined;
  const rawAttestationHeader = request?.headers.get(LOOKUP_ATTESTATION_HEADER_NAME)?.trim();
  const rawAttestation = rawAttestationCookie || rawAttestationHeader;

  let attestation: LookupAttestation | null = null;
  try {
    attestation = await readLookupAttestation(rawAttestation, { tenantCode, appointmentCode });
  } catch {
    attestation = null;
  }

  let widgetSession: WidgetSessionPayload | null = null;
  let widgetHeaderFailed = false;
  let widgetCookieFailed = false;
  if (request) {
    try {
      const widgetLookup = await resolveServerWidgetSessionForTenant(request, tenantCode);
      if (widgetLookup.status === 'authenticated') {
        widgetSession = widgetLookup.session;
      } else if (widgetLookup.status !== 'absent') {
        if (widgetLookup.transport === 'memory') {
          widgetHeaderFailed = true;
        } else {
          widgetCookieFailed = true;
        }
      }
    } catch {
      widgetSession = null;
    }
  }

  let session: CustomerTenantSession | null = null;
  if (!widgetSession && !widgetHeaderFailed) {
    try {
      const lookup = await getServerCustomerSessionForTenant(tenantCode);
      session = lookup.status === 'authenticated' ? lookup.session : null;
    } catch {
      session = null;
    }
  }

  const hasWebOrGuestProof = Boolean(session || attestation || explicitCustomerPhone?.trim());
  const widgetExpired = widgetHeaderFailed || (widgetCookieFailed && !hasWebOrGuestProof);

  return { session, widgetSession, widgetExpired, attestation };
}

/**
 * Resolves the lookup phone number from explicit phone input, short-lived
 * lookup attestation, asserted Widget phone, or claimed Customer OTP phone.
 */
export function resolveCustomerPhoneFromCredentials(
  credentials: Pick<ServerLookupCredentials, 'attestation' | 'widgetSession' | 'session'>,
  explicitCustomerPhone?: string
): string | undefined {
  const widgetPhone = credentials.widgetSession?.phoneNumber.trim() || undefined;
  return (
    explicitCustomerPhone ??
    credentials.attestation?.customerPhone ??
    widgetPhone ??
    credentials.session?.claimedPhone
  );
}

/**
 * Checks whether an active Widget or Customer OTP session owns the Appointment.
 */
export function doesServerCredentialsMatchAppointment(
  appointment: BackendAppointment,
  credentials: Pick<ServerLookupCredentials, 'widgetSession' | 'session'>
): boolean {
  if (credentials.widgetSession) {
    return widgetSessionMatchesAppointment(appointment, credentials.widgetSession);
  }
  if (credentials.session) {
    return sessionMatchesAppointment(appointment, credentials.session);
  }
  return true;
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

const DELEGATED_MANAGE_OTP_REQUIRED_MESSAGE =
  'Lịch hẹn này thuộc người nhận. Vui lòng nhập mã xác minh gửi tới email người nhận để thay đổi.';

export type AppointmentMutationAuthorizationResult =
  | { ok: true; assertionToConsume: BookingContactAssertion | null }
  | { ok: false; response: NextResponse };

export interface AuthorizeAppointmentMutationInput {
  tenantCode: string;
  appointment: BackendAppointment;
  session: CustomerTenantSession | null;
  widgetSession?: WidgetSessionPayload | null;
  attestation?: LookupAttestation | null;
  explicitCustomerPhone?: string;
  secretConfig?: CustomerSessionSecretConfig;
  request?: Request;
}

/**
 * Enforces booking-contact ownership for Cancel and Reschedule. Initiating
 * Customer or Widget sessions cannot mutate a delegated Appointment without a
 * valid, matching, unused `nt_booking_contact` assertion (`purpose="delegated_manage"`),
 * while legacy email-less Appointments require standalone code-and-phone proof.
 */
export async function authorizeAppointmentMutation(
  input: AuthorizeAppointmentMutationInput
): Promise<AppointmentMutationAuthorizationResult> {
  const cookieStore = await cookies();
  const parsedTenant = tenantCodeSchema.safeParse(input.tenantCode);
  const rawBookingContactCookie = parsedTenant.success
    ? cookieStore.get(getBookingContactCookieName(parsedTenant.data))?.value?.trim()
    : undefined;
  const rawBookingContactHeader = input.request?.headers.get(BOOKING_CONTACT_HEADER_NAME)?.trim();
  const rawBookingContactToken = rawBookingContactCookie || rawBookingContactHeader || undefined;
  const crossSiteCookieOptions = {
    crossSite: isCrossSiteBookingContactRequest(input.request),
  };
  const appointmentEmail = input.appointment.customerEmail?.trim().toLowerCase() ?? '';
  const hasCodeAndPhoneProof = Boolean(
    (input.attestation && input.attestation.customerPhone === input.appointment.customerPhone) ||
    (input.explicitCustomerPhone && input.explicitCustomerPhone === input.appointment.customerPhone)
  );

  const hasInitiatorSession = Boolean(input.widgetSession || input.session);
  if (hasInitiatorSession) {
    if (
      input.widgetSession &&
      widgetSessionMatchesAppointment(input.appointment, input.widgetSession)
    ) {
      return { ok: true, assertionToConsume: null };
    }
    if (input.session && sessionMatchesAppointment(input.appointment, input.session)) {
      return { ok: true, assertionToConsume: null };
    }

    if (!appointmentEmail) {
      if (hasCodeAndPhoneProof) {
        return { ok: true, assertionToConsume: null };
      }
      return { ok: false, response: buildAppointmentNotFoundResponse() };
    }

    const initiatorEmail = input.widgetSession
      ? input.widgetSession.email.trim().toLowerCase()
      : (input.session?.verifiedEmail.trim().toLowerCase() ?? '');
    if (initiatorEmail && appointmentEmail === initiatorEmail) {
      return { ok: false, response: buildAppointmentNotFoundResponse() };
    }

    const assertionResult = await verifyBookingContactAssertion(rawBookingContactToken, {
      tenantCode: input.tenantCode,
      secretConfig: input.secretConfig,
    });

    if (!assertionResult.ok) {
      const response = buildVerificationRequiredResponse({
        message: DELEGATED_MANAGE_OTP_REQUIRED_MESSAGE,
        verificationPurpose: 'delegated_manage',
      });
      if (assertionResult.reason === 'replayed' || assertionResult.reason === 'expired') {
        clearBookingContactAssertion(response, input.tenantCode, crossSiteCookieOptions);
      }
      return { ok: false, response };
    }

    if (assertionResult.assertion.verifiedEmail.trim().toLowerCase() !== appointmentEmail) {
      const notFound = buildAppointmentNotFoundResponse();
      clearBookingContactAssertion(notFound, input.tenantCode, crossSiteCookieOptions);
      return { ok: false, response: notFound };
    }

    return { ok: true, assertionToConsume: assertionResult.assertion };
  }

  if (rawBookingContactToken) {
    const assertionResult = await verifyBookingContactAssertion(rawBookingContactToken, {
      tenantCode: input.tenantCode,
      secretConfig: input.secretConfig,
    });

    if (!assertionResult.ok) {
      const response = buildVerificationRequiredResponse({
        message: DELEGATED_MANAGE_OTP_REQUIRED_MESSAGE,
        verificationPurpose: 'delegated_manage',
      });
      if (assertionResult.reason === 'replayed' || assertionResult.reason === 'expired') {
        clearBookingContactAssertion(response, input.tenantCode, crossSiteCookieOptions);
      }
      return { ok: false, response };
    }

    if (
      appointmentEmail &&
      assertionResult.assertion.verifiedEmail.trim().toLowerCase() !== appointmentEmail
    ) {
      const notFound = buildAppointmentNotFoundResponse();
      clearBookingContactAssertion(notFound, input.tenantCode, crossSiteCookieOptions);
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
