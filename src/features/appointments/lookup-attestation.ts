import 'server-only';

import type { NextResponse } from 'next/server';
import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { signSignedToken, verifySignedToken } from '@/lib/auth/signed-token';
import type { CustomerSessionSecretConfig } from '@/lib/env';

export const LOOKUP_ATTESTATION_COOKIE_NAME = 'nt_appointment_lookup_attestation';
export const LOOKUP_ATTESTATION_HEADER_NAME = 'x-nextturn-lookup-attestation';
export const LOOKUP_ATTESTATION_DOMAIN = 'nt.lookup-attestation.v1' as const;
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
  issuedAt: z.number().int().positive(),
  expiresAt: z.number().int().positive(),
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
  const issuedAt = Math.floor(now.getTime() / 1000);
  return {
    v: LOOKUP_ATTESTATION_VERSION,
    tenantCode: input.tenantCode,
    appointmentCode: input.appointmentCode,
    customerPhone: input.customerPhone,
    issuedAt,
    expiresAt: issuedAt + LOOKUP_ATTESTATION_TTL_SECONDS,
  };
}

/**
 * Serializes and signs a short-lived Appointment lookup attestation as an HS256
 * JWS token. The phone is kept only inside this `httpOnly` cookie so the QR
 * reveal can resolve the Appointment server-side without putting the phone in a URL.
 */
export async function signLookupAttestation(
  input: IssueLookupAttestationInput,
  secretConfig?: CustomerSessionSecretConfig
): Promise<string> {
  const payload = buildLookupAttestationPayload(input);
  return signSignedToken(payload, {
    secretConfig,
    domain: LOOKUP_ATTESTATION_DOMAIN,
    issuedAtSec: payload.issuedAt,
    expiresAtSec: payload.expiresAt,
  });
}

/**
 * Verifies a signed lookup attestation against the configured key versions and
 * rejects tampered, expired, cross-domain, or cross-Tenant/cross-Appointment payloads.
 */
export async function readLookupAttestation(
  rawCookie: string | undefined,
  options: VerifyLookupAttestationOptions
): Promise<LookupAttestation | null> {
  const verified = await verifySignedToken(rawCookie, {
    secretConfig: options.secretConfig,
    domain: LOOKUP_ATTESTATION_DOMAIN,
    now: options.now,
  });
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

  return payload;
}

/**
 * Writes the tenant-scoped lookup attestation cookie onto a BFF response so
 * arrival at the confirmation route can reveal the QR immediately.
 */
export async function issueLookupAttestation(
  response: NextResponse,
  input: IssueLookupAttestationInput
): Promise<LookupAttestation> {
  const cookieName = getLookupAttestationCookieName(input.tenantCode);
  const payload = buildLookupAttestationPayload(input);
  const signedValue = await signSignedToken(payload, {
    secretConfig: input.secretConfig,
    domain: LOOKUP_ATTESTATION_DOMAIN,
    issuedAtSec: payload.issuedAt,
    expiresAtSec: payload.expiresAt,
  });
  response.cookies.set(cookieName, signedValue, {
    ...getCookieOptions(),
    maxAge: LOOKUP_ATTESTATION_TTL_SECONDS,
  });

  return payload;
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

const lookupAttestationTenantCheckSchema = z.object({
  v: z.literal(LOOKUP_ATTESTATION_VERSION),
  tenantCode: z.string().trim().min(1),
  appointmentCode: z.string().trim().min(1),
});

/**
 * Checks whether a raw legacy global `nt_appointment_lookup_attestation` cookie
 * payload is bound to `tenantCode` (used to clean up legacy cookies during single-tenant logout).
 */
export async function isLookupAttestationForTenant(
  rawCookie: string | undefined,
  tenantCode: string,
  secretConfig?: CustomerSessionSecretConfig
): Promise<boolean> {
  const verified = await verifySignedToken(rawCookie, {
    secretConfig,
    domain: LOOKUP_ATTESTATION_DOMAIN,
    allowLegacy: true,
  });
  const payload = verified.ok
    ? verified.payload
    : verified.reason === 'expired'
      ? verified.expiredPayload
      : undefined;
  if (!payload) {
    return false;
  }
  const parsedPayload = lookupAttestationTenantCheckSchema.safeParse(payload);
  return parsedPayload.success && parsedPayload.data.tenantCode === tenantCode;
}
