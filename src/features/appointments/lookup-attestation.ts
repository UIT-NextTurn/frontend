import 'server-only';

import type { NextResponse } from 'next/server';
import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { signHmacToken, verifyHmacToken } from '@/lib/auth/signed-token';
import type { CustomerSessionSecretConfig } from '@/lib/env';

export const LOOKUP_ATTESTATION_COOKIE_NAME = 'nt_appointment_lookup_attestation';
export const LOOKUP_ATTESTATION_HEADER_NAME = 'x-nextturn-lookup-attestation';
export const LOOKUP_ATTESTATION_TTL_SECONDS = 15 * 60;

const LOOKUP_ATTESTATION_VERSION = 1 as const;

/**
 * Builds the RFC 6265-safe tenant-namespaced
 * `nt_appointment_lookup_attestation_<tenantCode>` cookie name from a validated `tenantCode`.
 */
export function getLookupAttestationCookieName(tenantCode: string): string {
  const parsed = tenantCodeSchema.safeParse(tenantCode);
  if (!parsed.success) {
    throw new Error(`Invalid tenantCode for lookup attestation cookie: "${tenantCode}"`);
  }
  return `${LOOKUP_ATTESTATION_COOKIE_NAME}_${parsed.data}`;
}

const lookupAttestationPayloadSchema = z.object({
  v: z.literal(LOOKUP_ATTESTATION_VERSION),
  tenantCode: z.string().trim().min(1),
  appointmentCode: z.string().trim().min(1),
  customerPhone: z.string().regex(/^\d{10}$/),
  issuedAt: z.string().min(1),
  expiresAt: z.string().min(1),
});

export type LookupAttestation = z.infer<typeof lookupAttestationPayloadSchema>;

export interface IssueLookupAttestationInput {
  tenantCode: string;
  appointmentCode: string;
  customerPhone: string;
  now?: Date;
  secretConfig?: CustomerSessionSecretConfig;
}

export interface VerifyLookupAttestationOptions {
  tenantCode: string;
  appointmentCode: string;
  now?: Date;
  secretConfig?: CustomerSessionSecretConfig;
}

function getCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    secure: process.env.NODE_ENV === 'production',
  };
}

export function buildLookupAttestationPayload(
  input: IssueLookupAttestationInput
): LookupAttestation {
  const now = input.now ?? new Date();
  return {
    v: LOOKUP_ATTESTATION_VERSION,
    tenantCode: input.tenantCode,
    appointmentCode: input.appointmentCode,
    customerPhone: input.customerPhone,
    issuedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + LOOKUP_ATTESTATION_TTL_SECONDS * 1000).toISOString(),
  };
}

/**
 * Serializes and HMAC-signs a short-lived Appointment lookup attestation. The
 * phone is kept only inside this `httpOnly` cookie so the QR reveal can resolve
 * the Appointment server-side without putting the phone in a URL.
 */
export function signLookupAttestation(
  input: IssueLookupAttestationInput,
  secretConfig?: CustomerSessionSecretConfig
): string {
  const payload = buildLookupAttestationPayload(input);
  return signHmacToken(payload, { secretConfig });
}

/**
 * Verifies a signed lookup attestation against the configured key versions and
 * rejects tampered, expired, or cross-Tenant/cross-Appointment payloads.
 */
export function readLookupAttestation(
  rawCookie: string | undefined,
  options: VerifyLookupAttestationOptions
): LookupAttestation | null {
  const verified = verifyHmacToken(rawCookie, { secretConfig: options.secretConfig });
  if (!verified.ok) {
    return null;
  }

  const parsedPayload = lookupAttestationPayloadSchema.safeParse(verified.payload);
  if (!parsedPayload.success) {
    return null;
  }

  const payload = parsedPayload.data;
  if (payload.tenantCode !== options.tenantCode) {
    return null;
  }
  if (payload.appointmentCode !== options.appointmentCode) {
    return null;
  }

  const nowMs = (options.now ?? new Date()).getTime();
  const expiresMs = Date.parse(payload.expiresAt);
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
    return null;
  }

  return payload;
}

/**
 * Writes the tenant-scoped lookup attestation cookie onto a BFF response so
 * arrival at the confirmation route can reveal the QR immediately.
 */
export function issueLookupAttestation(
  response: NextResponse,
  input: IssueLookupAttestationInput
): LookupAttestation {
  const cookieName = getLookupAttestationCookieName(input.tenantCode);
  const signedValue = signLookupAttestation(input, input.secretConfig);
  response.cookies.set(cookieName, signedValue, {
    ...getCookieOptions(),
    maxAge: LOOKUP_ATTESTATION_TTL_SECONDS,
  });

  return buildLookupAttestationPayload(input);
}

/**
 * Expires the tenant-scoped `nt_appointment_lookup_attestation_<tenantCode>`
 * cookie (or the legacy global `nt_appointment_lookup_attestation` cookie when
 * `tenantCode` is omitted).
 */
export function clearLookupAttestation(response: NextResponse, tenantCode?: string): void {
  const cookieName =
    tenantCode !== undefined
      ? getLookupAttestationCookieName(tenantCode)
      : LOOKUP_ATTESTATION_COOKIE_NAME;
  response.cookies.set(cookieName, '', {
    ...getCookieOptions(),
    maxAge: 0,
    expires: new Date(0),
  });
}

/**
 * Checks whether a raw legacy global `nt_appointment_lookup_attestation` cookie
 * payload is bound to `tenantCode` (used to clean up legacy cookies during single-tenant logout).
 */
export function isLookupAttestationForTenant(
  rawCookie: string | undefined,
  tenantCode: string,
  secretConfig?: CustomerSessionSecretConfig
): boolean {
  const verified = verifyHmacToken(rawCookie, { secretConfig });
  if (!verified.ok) {
    return false;
  }
  const parsedPayload = lookupAttestationPayloadSchema.safeParse(verified.payload);
  return parsedPayload.success && parsedPayload.data.tenantCode === tenantCode;
}
