import 'server-only';

import { createHmac, timingSafeEqual } from 'node:crypto';

import { errors as joseErrors, jwtVerify, SignJWT, type JWTPayload } from 'jose';

import { getCustomerSessionSecretConfig, type CustomerSessionSecretConfig } from '@/lib/env';

const textEncoder = new TextEncoder();

export interface SignSignedTokenOptions {
  secretConfig?: CustomerSessionSecretConfig;
  /** Domain separation identifier written into the JWS `typ` protected header. */
  domain: string;
  /** Issued-at Unix epoch seconds (defaults to current epoch seconds). */
  issuedAtSec?: number;
  /** Expiration Unix epoch seconds. */
  expiresAtSec: number;
}

export interface VerifySignedTokenOptions {
  secretConfig?: CustomerSessionSecretConfig;
  /** Expected JWS `typ` protected header for domain separation. */
  domain: string;
  /** Optional reference time for `exp` validation (defaults to `new Date()`). */
  now?: Date;
  /**
   * When `true`, accepts legacy three-part `kid.payloadB64.signatureB64`
   * HMAC-SHA256 tokens during the migration window while always issuing JWS on write.
   */
  allowLegacy?: boolean;
  /** Optional legacy HMAC domain prefix (for example `'nt.widget.v1'`). */
  legacyDomainPrefix?: string;
}

export type VerifySignedTokenFailureReason = 'missing' | 'invalid' | 'expired';

export type VerifySignedTokenResult =
  | { ok: true; payload: unknown; keyId: string; format: 'jws' | 'legacy' }
  | { ok: false; reason: 'missing' | 'invalid' }
  | { ok: false; reason: 'expired'; expiredPayload: JWTPayload };

function encodeSecret(secret: string): Uint8Array {
  return textEncoder.encode(secret);
}

/**
 * Isolated read-only fallback for legacy `kid.payloadB64.signatureB64` HMAC-SHA256
 * tokens issued before the `jose` JWS migration. Keep until the 400-day Customer
 * session migration window elapses.
 */
function verifyLegacyHmacToken(
  parts: readonly [string, string, string],
  config: CustomerSessionSecretConfig,
  domainPrefix?: string
): VerifySignedTokenResult {
  const [keyId, payloadB64, signatureB64] = parts;
  if (!Object.prototype.hasOwnProperty.call(config.keys, keyId)) {
    return { ok: false, reason: 'invalid' };
  }

  const signingInput = domainPrefix
    ? `${domainPrefix}.${keyId}.${payloadB64}`
    : `${keyId}.${payloadB64}`;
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
    return { ok: true, payload, keyId, format: 'legacy' };
  } catch {
    return { ok: false, reason: 'invalid' };
  }
}

/**
 * Signs a JSON claims payload as an HS256 JWS token using `jose`, embedding
 * the active `kid` and domain-separating `typ` protected headers along with
 * standard numeric `iat` and `exp` claims.
 */
export async function signSignedToken(
  payload: Record<string, unknown>,
  options: SignSignedTokenOptions
): Promise<string> {
  const config = options.secretConfig ?? getCustomerSessionSecretConfig();
  const issuedAtSec = options.issuedAtSec ?? Math.floor(Date.now() / 1000);

  return new SignJWT(payload)
    .setProtectedHeader({
      alg: 'HS256',
      kid: config.activeKeyId,
      typ: options.domain,
    })
    .setIssuedAt(issuedAtSec)
    .setExpirationTime(options.expiresAtSec)
    .sign(encodeSecret(config.activeSecret));
}

/**
 * Verifies an HS256 JWS token against the versioned `CUSTOMER_SESSION_SECRET`
 * key map by `kid`, enforcing `typ` domain separation and numeric `exp`
 * validation. Optionally falls back to verifying legacy `kid.payload.sig`
 * tokens when `allowLegacy` is enabled.
 */
export async function verifySignedToken(
  rawToken: string | undefined,
  options: VerifySignedTokenOptions
): Promise<VerifySignedTokenResult> {
  const trimmed = rawToken?.trim();
  if (!trimmed) {
    return { ok: false, reason: 'missing' };
  }

  const parts = trimmed.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    return { ok: false, reason: 'invalid' };
  }

  const config = options.secretConfig ?? getCustomerSessionSecretConfig();

  if (options.allowLegacy && Object.prototype.hasOwnProperty.call(config.keys, parts[0])) {
    return verifyLegacyHmacToken(
      [parts[0], parts[1], parts[2]],
      config,
      options.legacyDomainPrefix
    );
  }

  try {
    const { payload, protectedHeader } = await jwtVerify(
      trimmed,
      (header) => {
        const kid = header.kid;
        if (typeof kid !== 'string' || !Object.prototype.hasOwnProperty.call(config.keys, kid)) {
          throw new Error('Unknown signing key id');
        }
        return encodeSecret(config.keys[kid]);
      },
      {
        algorithms: ['HS256'],
        typ: options.domain,
        requiredClaims: ['iat', 'exp'],
        ...(options.now ? { currentDate: options.now } : {}),
      }
    );

    const keyId = protectedHeader.kid;
    if (typeof keyId !== 'string' || !keyId) {
      return { ok: false, reason: 'invalid' };
    }

    return { ok: true, payload, keyId, format: 'jws' };
  } catch (error) {
    if (error instanceof joseErrors.JWTExpired) {
      return {
        ok: false,
        reason: 'expired',
        expiredPayload: error.payload,
      };
    }
    return { ok: false, reason: 'invalid' };
  }
}
