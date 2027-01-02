import 'server-only';

import { randomUUID } from 'node:crypto';
import { LRUCache } from 'lru-cache';
import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';
import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import {
  customerEmailSchema,
  type CustomerSessionPublic,
} from '@/features/customer-auth/customer-otp.schema';
import { getCustomerSessionSecretConfig, type CustomerSessionSecretConfig } from '@/lib/env';
import { WIDGET_SESSION_HEADER_NAME } from '@/lib/widget/widget-session';

import { computeLedgerScope } from './customer-session';
import { signSignedToken, verifySignedToken } from './signed-token';

export const BOOKING_CONTACT_COOKIE_NAME = 'nt_booking_contact';
export const BOOKING_CONTACT_HEADER_NAME = 'x-nextturn-booking-contact';
const BOOKING_CONTACT_DOMAIN = 'nt.booking-contact.v1' as const;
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
  issuedAt: z.number().int().positive(),
  expiresAt: z.number().int().positive(),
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
  request?: Request;
}

export interface BookingContactCookieOptions {
  /**
   * Emits a partitioned cross-site cookie (`SameSite=None; Secure; Partitioned`)
   * for third-party Business `<iframe>` embeds while standalone web keeps `SameSite=Lax`.
   */
  crossSite?: boolean;
}

/**
 * Detects whether a request originates from an embedded cross-site Widget
 * `<iframe>` context that requires partitioned `SameSite=None; Secure` cookies
 * and/or header token fallback.
 */
export function isCrossSiteBookingContactRequest(request?: Request): boolean {
  if (!request) {
    return false;
  }
  const secFetchSite = request.headers.get('sec-fetch-site')?.trim().toLowerCase();
  if (secFetchSite === 'cross-site' || secFetchSite === 'same-site') {
    return true;
  }
  if (request.headers.get(WIDGET_SESSION_HEADER_NAME)?.trim()) {
    return true;
  }
  if (request.headers.get('x-nextturn-widget-origin')?.trim()) {
    return true;
  }
  return false;
}

export type BookingContactVerifyFailureReason =
  'missing' | 'invalid' | 'expired' | 'tenant_mismatch' | 'email_mismatch' | 'replayed';

export type BookingContactVerifyResult =
  | { ok: true; assertion: BookingContactAssertion }
  | { ok: false; reason: BookingContactVerifyFailureReason };

const CONSUMED_STORE_SYMBOL = Symbol.for('nextturn.customer.consumedBookingContactStore');

interface GlobalWithConsumedStore {
  [CONSUMED_STORE_SYMBOL]?: LRUCache<string, number>;
}

function getConsumedAssertionStore(): LRUCache<string, number> {
  const globalObject = globalThis as GlobalWithConsumedStore;
  if (!globalObject[CONSUMED_STORE_SYMBOL]) {
    globalObject[CONSUMED_STORE_SYMBOL] = new LRUCache<string, number>({
      max: MAX_CONSUMED_ASSERTIONS,
    });
  }
  return globalObject[CONSUMED_STORE_SYMBOL];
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

function getBookingContactCookieOptions(options: BookingContactCookieOptions = {}) {
  if (options.crossSite) {
    return {
      httpOnly: true,
      sameSite: 'none' as const,
      path: '/',
      secure: true,
      partitioned: true,
    };
  }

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
  const issuedAt = Math.floor(now.getTime() / 1000);
  const expiresAt = issuedAt + BOOKING_CONTACT_TTL_SECONDS;

  return {
    v: BOOKING_CONTACT_VERSION,
    jti: randomUUID(),
    tenantCode: input.tenantCode,
    userId: input.userId,
    ledgerScope: computeLedgerScope(input.userId, input.tenantCode, config.activeSecret),
    verifiedEmail: normalizedEmail,
    issuedAt,
    expiresAt,
  };
}

/**
 * Serializes and signs a 15-minute, single-use `nt_booking_contact` payload as
 * a domain-separated HS256 JWS using the active key version from `CUSTOMER_SESSION_SECRET`.
 */
export async function signBookingContactAssertion(
  input: IssueBookingContactAssertionInput,
  secretConfig?: CustomerSessionSecretConfig
): Promise<string> {
  const config = resolveSecretConfig(secretConfig);
  const assertion = buildBookingContactAssertion(input, config);
  return signSignedToken(assertion, {
    secretConfig: config,
    domain: BOOKING_CONTACT_DOMAIN,
    issuedAtSec: assertion.issuedAt,
    expiresAtSec: assertion.expiresAt,
  });
}

export interface PreparedBookingContactAssertion {
  assertion: BookingContactAssertion;
  cookieName: string;
  signedValue: string;
}

/**
 * Mints and signs a tenant-scoped `nt_booking_contact_<tenantCode>` assertion
 * without writing cookies yet, allowing callers to build a `NextResponse` first
 * and attach the cookie directly via `setBookingContactAssertionCookie`.
 */
export async function prepareBookingContactAssertion(
  input: IssueBookingContactAssertionInput
): Promise<PreparedBookingContactAssertion> {
  const cookieName = getBookingContactCookieName(input.tenantCode);
  const config = resolveSecretConfig(input.secretConfig);
  const assertion = buildBookingContactAssertion(input, config);
  const signedValue = await signSignedToken(assertion, {
    secretConfig: config,
    domain: BOOKING_CONTACT_DOMAIN,
    issuedAtSec: assertion.issuedAt,
    expiresAtSec: assertion.expiresAt,
  });

  return { assertion, cookieName, signedValue };
}

/**
 * Attaches the signed `nt_booking_contact_<tenantCode>` cookie prepared by
 * `prepareBookingContactAssertion` directly onto a BFF `NextResponse`.
 */
export function setBookingContactAssertionCookie(
  response: NextResponse,
  prepared: PreparedBookingContactAssertion,
  options: BookingContactCookieOptions = {}
): void {
  response.cookies.set(prepared.cookieName, prepared.signedValue, {
    ...getBookingContactCookieOptions(options),
    maxAge: BOOKING_CONTACT_TTL_SECONDS,
  });
}

/**
 * Mints and attaches the tenant-scoped `nt_booking_contact_<tenantCode>`
 * `httpOnly` cookie onto a BFF response without reading or mutating any
 * initiating Customer session cookies.
 */
export async function issueBookingContactAssertion(
  response: NextResponse,
  input: IssueBookingContactAssertionInput,
  options: BookingContactCookieOptions = {}
): Promise<BookingContactAssertion> {
  const prepared = await prepareBookingContactAssertion(input);
  setBookingContactAssertionCookie(response, prepared, options);
  return prepared.assertion;
}

/**
 * Verifies a signed `nt_booking_contact` cookie value without consuming it.
 * Checks JWS signature, domain separation, `exp` claim, schema, Tenant scope,
 * optional email match, and single-use replay status.
 */
export async function verifyBookingContactAssertion(
  rawCookie: string | undefined,
  options: VerifyBookingContactAssertionOptions
): Promise<BookingContactVerifyResult> {
  const verified = await verifySignedToken(rawCookie, {
    secretConfig: options.secretConfig,
    domain: BOOKING_CONTACT_DOMAIN,
    now: options.now,
  });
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
  const rawCookie = cookieStore.get(getBookingContactCookieName(parsedTenant.data))?.value?.trim();
  const rawHeader = options.request?.headers.get(BOOKING_CONTACT_HEADER_NAME)?.trim();
  return verifyBookingContactAssertion(rawCookie || rawHeader || undefined, options);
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

  const expiresAtMs = Number.isFinite(assertion.expiresAt)
    ? assertion.expiresAt * 1000
    : nowMs + BOOKING_CONTACT_TTL_SECONDS * 1000;
  const ttlMs = expiresAtMs - nowMs;
  if (ttlMs <= 0) {
    return;
  }

  store.set(assertion.jti, expiresAtMs, { ttl: ttlMs });
}

/**
 * Expires the tenant-scoped `nt_booking_contact_<tenantCode>` cookie on
 * the outgoing BFF response.
 */
export function clearBookingContactAssertion(
  response: NextResponse,
  tenantCode: string,
  options: BookingContactCookieOptions = {}
): void {
  response.cookies.set(getBookingContactCookieName(tenantCode), '', {
    ...getBookingContactCookieOptions(options),
    maxAge: 0,
    expires: new Date(0),
  });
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
    issuedAt: new Date(assertion.issuedAt * 1000).toISOString(),
    expiresAt: new Date(assertion.expiresAt * 1000).toISOString(),
  };
}
