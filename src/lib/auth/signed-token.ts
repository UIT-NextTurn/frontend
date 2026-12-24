import 'server-only';

import { createHmac, timingSafeEqual } from 'node:crypto';

import { getCustomerSessionSecretConfig, type CustomerSessionSecretConfig } from '@/lib/env';

export interface SignHmacTokenOptions {
  secretConfig?: CustomerSessionSecretConfig;
  domainPrefix?: string;
}

export interface VerifyHmacTokenOptions {
  secretConfig?: CustomerSessionSecretConfig;
  domainPrefix?: string;
}

export type VerifyHmacTokenFailureReason = 'missing' | 'invalid';

export type VerifyHmacTokenResult =
  | { ok: true; payload: unknown; keyId: string }
  | { ok: false; reason: VerifyHmacTokenFailureReason };

function buildSigningInput(keyId: string, payloadB64: string, domainPrefix?: string): string {
  return domainPrefix ? `${domainPrefix}.${keyId}.${payloadB64}` : `${keyId}.${payloadB64}`;
}

/**
 * Serializes a JSON payload to `base64url` and signs it with HMAC-SHA256 using
 * the active key version, returning `${activeKeyId}.${payloadB64}.${signatureB64}`.
 */
export function signHmacToken(payload: unknown, options: SignHmacTokenOptions = {}): string {
  const config = options.secretConfig ?? getCustomerSessionSecretConfig();
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signingInput = buildSigningInput(config.activeKeyId, payloadB64, options.domainPrefix);
  const signatureB64 = createHmac('sha256', config.activeSecret)
    .update(signingInput, 'utf8')
    .digest('base64url');

  return `${config.activeKeyId}.${payloadB64}.${signatureB64}`;
}

/**
 * Verifies a `kid.payloadB64.signatureB64` HMAC-SHA256 token against configured
 * key versions using constant-time comparison and decodes its JSON payload.
 */
export function verifyHmacToken(
  rawToken: string | undefined,
  options: VerifyHmacTokenOptions = {}
): VerifyHmacTokenResult {
  const trimmed = rawToken?.trim();
  if (!trimmed) {
    return { ok: false, reason: 'missing' };
  }

  const parts = trimmed.split('.');
  if (parts.length !== 3) {
    return { ok: false, reason: 'invalid' };
  }

  const [keyId, payloadB64, signatureB64] = parts;
  if (!keyId || !payloadB64 || !signatureB64) {
    return { ok: false, reason: 'invalid' };
  }

  const config = options.secretConfig ?? getCustomerSessionSecretConfig();
  if (!Object.prototype.hasOwnProperty.call(config.keys, keyId)) {
    return { ok: false, reason: 'invalid' };
  }

  const signingInput = buildSigningInput(keyId, payloadB64, options.domainPrefix);
  const expectedSignature = createHmac('sha256', config.keys[keyId])
    .update(signingInput, 'utf8')
    .digest('base64url');

  const actualBuffer = Buffer.from(signatureB64, 'utf8');
  const expectedBuffer = Buffer.from(expectedSignature, 'utf8');
  if (
    actualBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(actualBuffer, expectedBuffer)
  ) {
    return { ok: false, reason: 'invalid' };
  }

  try {
    const payload: unknown = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    return { ok: true, payload, keyId };
  } catch {
    return { ok: false, reason: 'invalid' };
  }
}
