import 'server-only';

import { randomUUID } from 'node:crypto';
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
import { signHmacToken, verifyHmacToken } from './signed-token';

export const BOOKING_CONTACT_COOKIE_NAME = 'nt_booking_contact';
export const BOOKING_CONTACT_TTL_SECONDS = 15 * 60;
const BOOKING_CONTACT_VERSION = 1 as const;
const MAX_CONSUMED_ASSERTIONS = 10_000;

/**
 * Builds the RFC 6265-safe tenant-namespaced `nt_booking_contact_<tenantCode>`
 * cookie name from a validated `tenantCode`.
 */
export function getBookingContactCookieName(tenantCode: string): string {
  const parsed = tenantCodeSchema.safeParse(tenantCode);
  if (!parsed.success) {
    throw new Error(`Invalid tenantCode for booking contact cookie: "${tenantCode}"`);
  }
  return `${BOOKING_CONTACT_COOKIE_NAME}_${parsed.data}`;
}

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
  return signHmacToken(assertion, { secretConfig: config });
}

/**
 * Mints and attaches the tenant-scoped `nt_booking_contact_<tenantCode>`
 * `httpOnly` cookie onto a BFF response without reading or mutating any
 * initiating Customer session cookies.
 */
export function issueBookingContactAssertion(
  response: NextResponse,
  input: IssueBookingContactAssertionInput
): BookingContactAssertion {
  const cookieName = getBookingContactCookieName(input.tenantCode);
  const config = resolveSecretConfig(input.secretConfig);
  const assertion = buildBookingContactAssertion(input, config);
  const signedValue = signHmacToken(assertion, { secretConfig: config });

  response.cookies.set(cookieName, signedValue, {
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
  const verified = verifyHmacToken(rawCookie, { secretConfig: options.secretConfig });
  if (!verified.ok) {
    return { ok: false, reason: verified.reason };
  }

  const parsedAssertion = bookingContactAssertionSchema.safeParse(verified.payload);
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
 * Reads and verifies the tenant-scoped `nt_booking_contact_<tenantCode>` cookie
 * from Next.js request cookies without consuming it or touching `nt_customer_*` cookies.
 */
export async function getServerBookingContactAssertion(
  options: VerifyBookingContactAssertionOptions
): Promise<BookingContactVerifyResult> {
  const parsedTenant = tenantCodeSchema.safeParse(options.tenantCode);
  if (!parsedTenant.success) {
    return { ok: false, reason: 'invalid' };
  }
  const cookieStore = await cookies();
  const rawCookie = cookieStore.get(getBookingContactCookieName(parsedTenant.data))?.value;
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
 * Expires the tenant-scoped `nt_booking_contact_<tenantCode>` cookie (or the
 * legacy global `nt_booking_contact` cookie when `tenantCode` is omitted) on
 * the outgoing BFF response.
 */
export function clearBookingContactAssertion(response: NextResponse, tenantCode?: string): void {
  const cookieName =
    tenantCode !== undefined
      ? getBookingContactCookieName(tenantCode)
      : BOOKING_CONTACT_COOKIE_NAME;
  response.cookies.set(cookieName, '', {
    ...getBookingContactCookieOptions(),
    maxAge: 0,
    expires: new Date(0),
  });
}

/**
 * Checks whether a raw legacy global `nt_booking_contact` cookie payload is
 * bound to `tenantCode` (used to clean up legacy cookies during single-tenant logout).
 */
export function isBookingContactAssertionForTenant(
  rawCookie: string | undefined,
  tenantCode: string,
  secretConfig?: CustomerSessionSecretConfig
): boolean {
  const verified = verifyHmacToken(rawCookie, { secretConfig });
  if (!verified.ok) {
    return false;
  }
  const parsedAssertion = bookingContactAssertionSchema.safeParse(verified.payload);
  return parsedAssertion.success && parsedAssertion.data.tenantCode === tenantCode;
}

/**
 * Atomically verifies, marks consumed, and clears `nt_booking_contact_<tenantCode>` in one step.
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
  clearBookingContactAssertion(response, options.tenantCode);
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
