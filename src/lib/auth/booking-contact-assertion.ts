import 'server-only';

import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';
import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import {
  customerEmailSchema,
  type CustomerSessionPublic,
} from '@/features/customer-auth/customer-otp.schema';
import { getCustomerSessionSecretConfig, type CustomerSessionSecretConfig } from '@/lib/env';

import { computeLedgerScope } from './customer-session';

export const BOOKING_CONTACT_COOKIE_NAME = 'nt_booking_contact';
export const BOOKING_CONTACT_TTL_SECONDS = 15 * 60;
const BOOKING_CONTACT_VERSION = 1 as const;
const MAX_CONSUMED_ASSERTIONS = 10_000;

const bookingContactAssertionSchema = z.object({
  v: z.literal(BOOKING_CONTACT_VERSION),
  jti: z.string().trim().min(1),
  tenantCode: tenantCodeSchema,
  userId: z.string().trim().min(1),
  ledgerScope: z.string().min(1),
  verifiedEmail: customerEmailSchema,
  issuedAt: z.string().min(1),
  expiresAt: z.string().min(1),
});

export type BookingContactAssertion = z.infer<typeof bookingContactAssertionSchema>;

export interface IssueBookingContactAssertionInput {
  tenantCode: string;
  userId: string;
  verifiedEmail: string;
  now?: Date;
  secretConfig?: CustomerSessionSecretConfig;
}

export interface VerifyBookingContactAssertionOptions {
  tenantCode: string;
  expectedEmail?: string;
  now?: Date;
  secretConfig?: CustomerSessionSecretConfig;
}

export type BookingContactVerifyFailureReason =
  'missing' | 'invalid' | 'expired' | 'tenant_mismatch' | 'email_mismatch' | 'replayed';

export type BookingContactVerifyResult =
  | { ok: true; assertion: BookingContactAssertion }
  | { ok: false; reason: BookingContactVerifyFailureReason };

const CONSUMED_STORE_SYMBOL = Symbol.for('nextturn.customer.consumedBookingContactStore');

interface GlobalWithConsumedStore {
  [CONSUMED_STORE_SYMBOL]?: Map<string, number>;
}

function getConsumedAssertionStore(): Map<string, number> {
  const globalObject = globalThis as GlobalWithConsumedStore;
  if (!globalObject[CONSUMED_STORE_SYMBOL]) {
    globalObject[CONSUMED_STORE_SYMBOL] = new Map<string, number>();
  }
  return globalObject[CONSUMED_STORE_SYMBOL];
}

function pruneConsumedAssertions(store: Map<string, number>, nowMs: number): void {
  for (const [jti, expiresAtMs] of store.entries()) {
    if (expiresAtMs <= nowMs) {
      store.delete(jti);
    }
  }

  while (store.size >= MAX_CONSUMED_ASSERTIONS) {
    const oldestKey = store.keys().next().value;
    if (!oldestKey) {
      break;
    }
    store.delete(oldestKey);
  }
}

/**
 * Clears the in-memory consumed-assertion replay store (for tests).
 */
export function resetConsumedBookingContactStore(): void {
  getConsumedAssertionStore().clear();
}

function resolveSecretConfig(
  secretConfig?: CustomerSessionSecretConfig
): CustomerSessionSecretConfig {
  return secretConfig ?? getCustomerSessionSecretConfig();
}

function getBookingContactCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    secure: process.env.NODE_ENV === 'production',
  };
}

function buildBookingContactAssertion(
  input: IssueBookingContactAssertionInput,
  config: CustomerSessionSecretConfig
): BookingContactAssertion {
  const now = input.now ?? new Date();
  const normalizedEmail = input.verifiedEmail.trim().toLowerCase();
  const expiresAt = new Date(now.getTime() + BOOKING_CONTACT_TTL_SECONDS * 1000);

  return {
    v: BOOKING_CONTACT_VERSION,
    jti: randomUUID(),
    tenantCode: input.tenantCode,
    userId: input.userId,
    ledgerScope: computeLedgerScope(input.userId, input.tenantCode, config.activeSecret),
    verifiedEmail: normalizedEmail,
    issuedAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
  };
}

/**
 * Serializes and HMAC-signs a 15-minute, single-use `nt_booking_contact` payload
 * using the active key version from `CUSTOMER_SESSION_SECRET`.
 */
export function signBookingContactAssertion(
  input: IssueBookingContactAssertionInput,
  secretConfig?: CustomerSessionSecretConfig
): string {
  const config = resolveSecretConfig(secretConfig);
  const assertion = buildBookingContactAssertion(input, config);
  const payloadB64 = Buffer.from(JSON.stringify(assertion), 'utf8').toString('base64url');
  const signingInput = `${config.activeKeyId}.${payloadB64}`;
  const signatureB64 = createHmac('sha256', config.activeSecret)
    .update(signingInput)
    .digest('base64url');

  return `${signingInput}.${signatureB64}`;
}

/**
 * Mints and attaches the `nt_booking_contact` `httpOnly` cookie onto a BFF response
 * without reading or mutating any initiating Customer session cookies.
 */
export function issueBookingContactAssertion(
  response: NextResponse,
  input: IssueBookingContactAssertionInput
): BookingContactAssertion {
  const config = resolveSecretConfig(input.secretConfig);
  const assertion = buildBookingContactAssertion(input, config);
  const payloadB64 = Buffer.from(JSON.stringify(assertion), 'utf8').toString('base64url');
  const signingInput = `${config.activeKeyId}.${payloadB64}`;
  const signatureB64 = createHmac('sha256', config.activeSecret)
    .update(signingInput)
    .digest('base64url');
  const signedValue = `${signingInput}.${signatureB64}`;

  response.cookies.set(BOOKING_CONTACT_COOKIE_NAME, signedValue, {
    ...getBookingContactCookieOptions(),
    maxAge: BOOKING_CONTACT_TTL_SECONDS,
  });

  return assertion;
}

/**
 * Verifies a signed `nt_booking_contact` cookie value without consuming it.
 * Checks HMAC signature, schema, Tenant scope, expiry, optional email match,
 * and single-use replay status.
 */
export function verifyBookingContactAssertion(
  rawCookie: string | undefined,
  options: VerifyBookingContactAssertionOptions
): BookingContactVerifyResult {
  const trimmed = rawCookie?.trim();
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

  const config = resolveSecretConfig(options.secretConfig);
  if (!Object.prototype.hasOwnProperty.call(config.keys, keyId)) {
    return { ok: false, reason: 'invalid' };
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
    return { ok: false, reason: 'invalid' };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, reason: 'invalid' };
  }

  const parsedAssertion = bookingContactAssertionSchema.safeParse(parsedJson);
  if (!parsedAssertion.success) {
    return { ok: false, reason: 'invalid' };
  }

  const assertion = parsedAssertion.data;
  if (assertion.tenantCode !== options.tenantCode) {
    return { ok: false, reason: 'tenant_mismatch' };
  }

  const nowMs = (options.now ?? new Date()).getTime();
  const expiresMs = Date.parse(assertion.expiresAt);
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
    return { ok: false, reason: 'expired' };
  }

  const consumedStore = getConsumedAssertionStore();
  const consumedUntil = consumedStore.get(assertion.jti);
  if (consumedUntil !== undefined && consumedUntil > nowMs) {
    return { ok: false, reason: 'replayed' };
  }

  if (options.expectedEmail) {
    const normalizedExpected = options.expectedEmail.trim().toLowerCase();
    if (assertion.verifiedEmail !== normalizedExpected) {
      return { ok: false, reason: 'email_mismatch' };
    }
  }

  return { ok: true, assertion };
}

/**
 * Reads and verifies the `nt_booking_contact` cookie from Next.js request cookies
 * without consuming it or touching `nt_customer_*` cookies.
 */
export async function getServerBookingContactAssertion(
  options: VerifyBookingContactAssertionOptions
): Promise<BookingContactVerifyResult> {
  const cookieStore = await cookies();
  const rawCookie = cookieStore.get(BOOKING_CONTACT_COOKIE_NAME)?.value;
  return verifyBookingContactAssertion(rawCookie, options);
}

/**
 * Records a verified `nt_booking_contact` assertion's `jti` as consumed so
 * subsequent submissions using the same cookie are rejected as replays.
 */
export function markBookingContactAssertionConsumed(
  assertion: BookingContactAssertion,
  now: Date = new Date()
): void {
  const nowMs = now.getTime();
  const store = getConsumedAssertionStore();
  pruneConsumedAssertions(store, nowMs);

  const parsedExpiresMs = Date.parse(assertion.expiresAt);
  const expiresAtMs = Number.isFinite(parsedExpiresMs)
    ? parsedExpiresMs
    : nowMs + BOOKING_CONTACT_TTL_SECONDS * 1000;
  store.set(assertion.jti, expiresAtMs);
}

/**
 * Expires the `nt_booking_contact` cookie on the outgoing BFF response.
 */
export function clearBookingContactAssertion(response: NextResponse): void {
  response.cookies.set(BOOKING_CONTACT_COOKIE_NAME, '', {
    ...getBookingContactCookieOptions(),
    maxAge: 0,
    expires: new Date(0),
  });
}

/**
 * Atomically verifies, marks consumed, and clears `nt_booking_contact` in one step.
 * Reusable by Ticket 07 for delegated Cancel/Reschedule ownership verification.
 */
export function consumeBookingContactAssertion(
  rawCookie: string | undefined,
  response: NextResponse,
  options: VerifyBookingContactAssertionOptions
): BookingContactVerifyResult {
  const result = verifyBookingContactAssertion(rawCookie, options);
  if (!result.ok) {
    return result;
  }

  markBookingContactAssertionConsumed(result.assertion, options.now);
  clearBookingContactAssertion(response);
  return result;
}

/**
 * Projects a `BookingContactAssertion` into the public session shape without
 * exposing internal `userId` or `jti` fields.
 */
export function toPublicBookingContactSession(
  assertion: BookingContactAssertion
): CustomerSessionPublic {
  return {
    tenantCode: assertion.tenantCode,
    ledgerScope: assertion.ledgerScope,
    verifiedEmail: assertion.verifiedEmail,
    source: 'otp',
    issuedAt: assertion.issuedAt,
    expiresAt: assertion.expiresAt,
  };
}
