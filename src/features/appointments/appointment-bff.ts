import 'server-only';

import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';

import { buildBffErrorResponse, buildMappedBackendErrorResponse } from '@/lib/bff/envelope';
import {
  getServerCustomerSessionForTenant,
  type CustomerTenantSession,
} from '@/lib/auth/customer-session';

import {
  APPOINTMENT_LOOKUP_INVALID_MESSAGE,
  APPOINTMENT_LOOKUP_NOT_FOUND_MESSAGE,
  APPOINTMENT_LOOKUP_UNAVAILABLE_MESSAGE,
  type AppointmentLookupFetchResult,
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
}

/**
 * Builds the verification-required response used before any Appointment data
 * can be resolved. It depends only on credentials, never on Appointment
 * existence, so it cannot be used for enumeration.
 */
export function buildVerificationRequiredResponse(
  options: VerificationRequiredResponseOptions
): NextResponse {
  return buildBffErrorResponse(401, 'SYS_001', options.message, {
    requiresVerification: true,
  });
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
