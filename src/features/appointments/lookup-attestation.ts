import 'server-only';

import { createHmac, timingSafeEqual } from 'node:crypto';
import type { NextResponse } from 'next/server';
import { z } from 'zod';

import { getCustomerSessionSecretConfig, type CustomerSessionSecretConfig } from '@/lib/env';

export const LOOKUP_ATTESTATION_COOKIE_NAME = 'nt_appointment_lookup_attestation';
export const LOOKUP_ATTESTATION_HEADER_NAME = 'x-nextturn-lookup-attestation';
export const LOOKUP_ATTESTATION_TTL_SECONDS = 15 * 60;

const LOOKUP_ATTESTATION_VERSION = 1 as const;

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

function resolveSecretConfig(
  secretConfig?: CustomerSessionSecretConfig
): CustomerSessionSecretConfig {
  return secretConfig ?? getCustomerSessionSecretConfig();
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
  const config = resolveSecretConfig(secretConfig);
  const payload = buildLookupAttestationPayload(input);

  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signingInput = `${config.activeKeyId}.${payloadB64}`;
  const signatureB64 = createHmac('sha256', config.activeSecret)
    .update(signingInput)
    .digest('base64url');

  return `${signingInput}.${signatureB64}`;
}

/**
 * Verifies a signed lookup attestation against the configured key versions and
 * rejects tampered, expired, or cross-Tenant/cross-Appointment payloads.
 */
export function readLookupAttestation(
  rawCookie: string | undefined,
  options: VerifyLookupAttestationOptions
): LookupAttestation | null {
  const trimmed = rawCookie?.trim();
  if (!trimmed) {
    return null;
  }

  const parts = trimmed.split('.');
  if (parts.length !== 3) {
    return null;
  }

  const [keyId, payloadB64, signatureB64] = parts;
  if (!keyId || !payloadB64 || !signatureB64) {
    return null;
  }

  const config = resolveSecretConfig(options.secretConfig);
  if (!Object.prototype.hasOwnProperty.call(config.keys, keyId)) {
    return null;
  }

  const keySecret = config.keys[keyId];
  const expectedSignature = createHmac('sha256', keySecret)
    .update(`${keyId}.${payloadB64}`)
    .digest('base64url');

  const actualBuffer = Buffer.from(signatureB64, 'utf8');
  const expectedBuffer = Buffer.from(expectedSignature, 'utf8');
  if (
    actualBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(actualBuffer, expectedBuffer)
  ) {
    return null;
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }

  const parsedPayload = lookupAttestationPayloadSchema.safeParse(parsedJson);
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
 * Writes the lookup attestation onto a BFF response so arrival at the
 * confirmation route can reveal the QR immediately.
 */
export function issueLookupAttestation(
  response: NextResponse,
  input: IssueLookupAttestationInput
): LookupAttestation {
  const signedValue = signLookupAttestation(input, input.secretConfig);
  response.cookies.set(LOOKUP_ATTESTATION_COOKIE_NAME, signedValue, {
    ...getCookieOptions(),
    maxAge: LOOKUP_ATTESTATION_TTL_SECONDS,
  });

  return buildLookupAttestationPayload(input);
}

/**
 * Expires the lookup attestation cookie.
 */
export function clearLookupAttestation(response: NextResponse): void {
  response.cookies.set(LOOKUP_ATTESTATION_COOKIE_NAME, '', {
    ...getCookieOptions(),
    maxAge: 0,
    expires: new Date(0),
  });
}
