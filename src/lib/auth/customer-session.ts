import 'server-only';

import { createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';
import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import {
  customerEmailSchema,
  type CustomerSessionPublic,
} from '@/features/customer-auth/customer-otp.schema';
import { getCustomerSessionSecretConfig, type CustomerSessionSecretConfig } from '@/lib/env';

export const CUSTOMER_COOKIE_NAMES = {
  accessToken: 'nt_customer_access_token',
  refreshToken: 'nt_customer_refresh_token',
  sessionMeta: 'nt_customer_session_meta',
} as const;

export const CUSTOMER_SESSION_VERSION = 1 as const;
export const CUSTOMER_SESSION_TTL_DAYS = 400;
export const CUSTOMER_SESSION_TTL_SECONDS = CUSTOMER_SESSION_TTL_DAYS * 24 * 60 * 60;
export const MAX_TENANT_SESSIONS = 8;
export const MAX_SESSION_COOKIE_BYTES = 3_800;

const customerTenantSessionSchema = z.object({
  v: z.literal(CUSTOMER_SESSION_VERSION),
  userId: z.string().trim().min(1),
  tenantCode: tenantCodeSchema,
  ledgerScope: z.string().min(1),
  verifiedEmail: customerEmailSchema,
  claimedPhone: z
    .string()
    .regex(/^\d{10}$/)
    .optional(),
  source: z.literal('otp'),
  issuedAt: z.string().min(1),
  expiresAt: z.string().min(1),
});

const customerSessionStoreSchema = z.object({
  v: z.literal(CUSTOMER_SESSION_VERSION),
  sessionsByTenant: z.record(tenantCodeSchema, customerTenantSessionSchema),
});

export type CustomerTenantSession = z.infer<typeof customerTenantSessionSchema>;
export type CustomerSessionStore = z.infer<typeof customerSessionStoreSchema>;

export type CustomerSessionLookupResult =
  | { status: 'authenticated'; store: CustomerSessionStore; session: CustomerTenantSession }
  | { status: 'expired'; store: CustomerSessionStore; session: null }
  | { status: 'unauthenticated'; store: CustomerSessionStore; session: null };

export type CustomerAuthTokenValidationResult =
  | { ok: true; userId: string; accessToken: string; refreshToken: string | null }
  | {
      ok: false;
      reason: 'missing_access_token' | 'missing_user_id' | 'mock_token';
      tokenPrefix: string;
    };

export interface ServerCustomerTokens {
  accessToken: string | null;
  refreshToken: string | null;
}

function getBaseCustomerCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    secure: process.env.NODE_ENV === 'production',
  };
}

function resolveSecretConfig(
  secretConfig?: CustomerSessionSecretConfig
): CustomerSessionSecretConfig {
  return secretConfig ?? getCustomerSessionSecretConfig();
}

function createEmptyStore(): CustomerSessionStore {
  return {
    v: CUSTOMER_SESSION_VERSION,
    sessionsByTenant: {},
  };
}

function cloneSessionsMap(
  sessions: Readonly<Record<string, CustomerTenantSession>>
): Record<string, CustomerTenantSession> {
  const next: Record<string, CustomerTenantSession> = {};
  for (const [key, value] of Object.entries(sessions)) {
    if (key === value.tenantCode) {
      next[key] = value;
    }
  }
  return next;
}

/**
 * Computes the per-Tenant device ledger partition key as HMAC-SHA256(userId, tenantCode).
 */
export function computeLedgerScope(userId: string, tenantCode: string, secret?: string): string {
  const hmacSecret = secret ?? getCustomerSessionSecretConfig().activeSecret;
  return createHmac('sha256', hmacSecret)
    .update(`nt.ledger.v1|${tenantCode}|${userId}`)
    .digest('base64url');
}

/**
 * Serializes and HMAC-signs the partitioned Customer session store using the active key version.
 */
export function signCustomerSessionStore(
  store: CustomerSessionStore,
  secretConfig?: CustomerSessionSecretConfig
): string {
  const config = resolveSecretConfig(secretConfig);
  const payloadB64 = Buffer.from(JSON.stringify(store), 'utf8').toString('base64url');
  const signingInput = `${config.activeKeyId}.${payloadB64}`;
  const signatureB64 = createHmac('sha256', config.activeSecret)
    .update(signingInput)
    .digest('base64url');
  return `${signingInput}.${signatureB64}`;
}

/**
 * Verifies a signed `nt_customer_session_meta` cookie value against configured key versions.
 * Returns null if missing, malformed, tampered, or failing schema validation.
 */
export function verifyCustomerSessionStore(
  rawCookie: string | undefined,
  secretConfig?: CustomerSessionSecretConfig
): CustomerSessionStore | null {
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

  const config = resolveSecretConfig(secretConfig);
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

  try {
    const parsedJson: unknown = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    const parsedStore = customerSessionStoreSchema.safeParse(parsedJson);
    if (!parsedStore.success) {
      return null;
    }

    return {
      v: CUSTOMER_SESSION_VERSION,
      sessionsByTenant: cloneSessionsMap(parsedStore.data.sessionsByTenant),
    };
  } catch {
    return null;
  }
}

/**
 * Detects offline mock Keycloak fallback strings returned by /otp/verify when IAM is down.
 */
export function isMockKeycloakToken(token: string): boolean {
  return token.trim().toLowerCase().startsWith('mock-keycloak-');
}

/** Explicit opt-in env flag that accepts backend `mock-keycloak-*` tokens in non-production only. */
export const DEV_MOCK_OTP_OPT_IN_ENV = 'NEXTTURN_ALLOW_DEV_MOCK_OTP_TOKEN';

/**
 * Reports whether the non-production dev-only `mock-keycloak-*` override is enabled.
 * Always false in production and whenever the opt-in env var is not exactly `1`.
 */
export function isDevMockOtpTokenAllowed(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env.NODE_ENV !== 'production' && env[DEV_MOCK_OTP_OPT_IN_ENV] === '1';
}

/**
 * Extracts a safe non-PII prefix for server-side fail-closed diagnostics.
 */
export function extractSafeTokenPrefix(token: string | null | undefined): string {
  const trimmed = token?.trim();
  if (!trimmed) {
    return 'none';
  }

  if (isMockKeycloakToken(trimmed)) {
    return 'mock-keycloak-';
  }

  return `${trimmed.slice(0, Math.min(8, trimmed.length))}...`;
}

export interface ValidateCustomerAuthTokenOptions {
  /** Non-production dev-only override that accepts `mock-keycloak-*` tokens. */
  allowDevMockToken?: boolean;
}

/**
 * Fails closed when backend `/otp/verify` emits a `mock-keycloak-*` token,
 * omits `accessToken`, or omits `userId`. The `allowDevMockToken` override is
 * only ever set by `isDevMockOtpTokenAllowed()` and defaults to off.
 */
export function validateCustomerAuthTokenPayload(
  payload: unknown,
  options: ValidateCustomerAuthTokenOptions = {}
): CustomerAuthTokenValidationResult {
  const allowMockToken = options.allowDevMockToken === true;

  if (typeof payload !== 'object' || payload === null) {
    return { ok: false, reason: 'missing_access_token', tokenPrefix: 'none' };
  }

  const accessToken =
    'accessToken' in payload && typeof payload.accessToken === 'string'
      ? payload.accessToken.trim()
      : '';
  if (!accessToken) {
    return { ok: false, reason: 'missing_access_token', tokenPrefix: 'none' };
  }

  if (!allowMockToken && isMockKeycloakToken(accessToken)) {
    return {
      ok: false,
      reason: 'mock_token',
      tokenPrefix: extractSafeTokenPrefix(accessToken),
    };
  }

  const refreshTokenRaw =
    'refreshToken' in payload && typeof payload.refreshToken === 'string'
      ? payload.refreshToken.trim()
      : '';
  const refreshToken = refreshTokenRaw || null;
  if (!allowMockToken && refreshToken && isMockKeycloakToken(refreshToken)) {
    return {
      ok: false,
      reason: 'mock_token',
      tokenPrefix: extractSafeTokenPrefix(refreshToken),
    };
  }

  const userId =
    'userId' in payload && typeof payload.userId === 'string' ? payload.userId.trim() : '';
  if (!userId) {
    return {
      ok: false,
      reason: 'missing_user_id',
      tokenPrefix: extractSafeTokenPrefix(accessToken),
    };
  }

  return {
    ok: true,
    userId,
    accessToken,
    refreshToken,
  };
}

/**
 * Strips internal fields (`v`, `userId`) before sending Customer session state to the browser.
 */
export function toPublicCustomerSession(session: CustomerTenantSession): CustomerSessionPublic {
  return {
    tenantCode: session.tenantCode,
    ledgerScope: session.ledgerScope,
    verifiedEmail: session.verifiedEmail,
    ...(session.claimedPhone ? { claimedPhone: session.claimedPhone } : {}),
    source: session.source,
    issuedAt: session.issuedAt,
    expiresAt: session.expiresAt,
  };
}

/**
 * Reads and verifies a Customer session store from a raw cookie string, returning
 * an empty store if missing or invalid.
 */
export function readCustomerSessionStoreFromCookieValue(
  rawCookie: string | undefined,
  secretConfig?: CustomerSessionSecretConfig
): CustomerSessionStore {
  return verifyCustomerSessionStore(rawCookie, secretConfig) ?? createEmptyStore();
}

/**
 * Reads the signed Customer session store from Next.js request cookies without
 * reading or touching Tenant Staff OIDC cookies.
 */
export async function getServerCustomerSessionStore(
  secretConfig?: CustomerSessionSecretConfig
): Promise<CustomerSessionStore> {
  const cookieStore = await cookies();
  const rawMeta = cookieStore.get(CUSTOMER_COOKIE_NAMES.sessionMeta)?.value;
  return readCustomerSessionStoreFromCookieValue(rawMeta, secretConfig);
}

export interface GetServerCustomerSessionOptions {
  now?: Date;
  secretConfig?: CustomerSessionSecretConfig;
}

/**
 * Resolves the Customer session status (`authenticated`, `expired`, or `unauthenticated`)
 * strictly scoped to the requested `tenantCode`.
 */
export async function getServerCustomerSessionForTenant(
  tenantCode: string,
  options: GetServerCustomerSessionOptions = {}
): Promise<CustomerSessionLookupResult> {
  const store = await getServerCustomerSessionStore(options.secretConfig);
  if (!Object.prototype.hasOwnProperty.call(store.sessionsByTenant, tenantCode)) {
    return { status: 'unauthenticated', store, session: null };
  }

  const session = store.sessionsByTenant[tenantCode];
  const nowMs = (options.now ?? new Date()).getTime();
  const expiresMs = Date.parse(session.expiresAt);
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
    return { status: 'expired', store, session: null };
  }

  return { status: 'authenticated', store, session };
}

/**
 * Reads logout-only Customer backend tokens from `nt_customer_*` httpOnly cookies.
 */
export async function getServerCustomerTokens(): Promise<ServerCustomerTokens> {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get(CUSTOMER_COOKIE_NAMES.accessToken)?.value?.trim() || null;
  const refreshToken = cookieStore.get(CUSTOMER_COOKIE_NAMES.refreshToken)?.value?.trim() || null;
  return { accessToken, refreshToken };
}

function pruneStoreToBounds(
  sessionsByTenant: Record<string, CustomerTenantSession>,
  protectedTenantCode: string,
  config: CustomerSessionSecretConfig
): { store: CustomerSessionStore; signedValue: string } {
  const nextSessions = cloneSessionsMap(sessionsByTenant);
  const candidates = Object.values(nextSessions)
    .filter((entry) => entry.tenantCode !== protectedTenantCode)
    .sort((left, right) => Date.parse(left.issuedAt) - Date.parse(right.issuedAt));

  let store: CustomerSessionStore = {
    v: CUSTOMER_SESSION_VERSION,
    sessionsByTenant: nextSessions,
  };
  let signedValue = signCustomerSessionStore(store, config);

  while (
    candidates.length > 0 &&
    (Object.keys(nextSessions).length > MAX_TENANT_SESSIONS ||
      Buffer.byteLength(signedValue, 'utf8') > MAX_SESSION_COOKIE_BYTES)
  ) {
    const oldest = candidates.shift();
    if (!oldest) {
      break;
    }
    delete nextSessions[oldest.tenantCode];
    store = {
      v: CUSTOMER_SESSION_VERSION,
      sessionsByTenant: nextSessions,
    };
    signedValue = signCustomerSessionStore(store, config);
  }

  return { store, signedValue };
}

function writeSessionMetaCookie(response: NextResponse, signedValue: string): void {
  response.cookies.set(CUSTOMER_COOKIE_NAMES.sessionMeta, signedValue, {
    ...getBaseCustomerCookieOptions(),
    maxAge: CUSTOMER_SESSION_TTL_SECONDS,
  });
}

export interface UpsertCustomerSessionOptions {
  existingStore?: CustomerSessionStore;
  tenantCode: string;
  userId: string;
  verifiedEmail: string;
  claimedPhone?: string;
  accessToken: string;
  refreshToken?: string | null;
  now?: Date;
  secretConfig?: CustomerSessionSecretConfig;
}

/**
 * Inserts or updates the Customer session for one `tenantCode` while preserving
 * sessions for all other Tenants and writing `nt_customer_*` cookies only.
 */
export function upsertCustomerTenantSession(
  response: NextResponse,
  options: UpsertCustomerSessionOptions
): { store: CustomerSessionStore; session: CustomerTenantSession } {
  const config = resolveSecretConfig(options.secretConfig);
  const now = options.now ?? new Date();
  const expiresAt = new Date(now.getTime() + CUSTOMER_SESSION_TTL_SECONDS * 1000);
  const normalizedEmail = options.verifiedEmail.trim().toLowerCase();

  const session: CustomerTenantSession = {
    v: CUSTOMER_SESSION_VERSION,
    userId: options.userId,
    tenantCode: options.tenantCode,
    ledgerScope: computeLedgerScope(options.userId, options.tenantCode, config.activeSecret),
    verifiedEmail: normalizedEmail,
    ...(options.claimedPhone ? { claimedPhone: options.claimedPhone } : {}),
    source: 'otp',
    issuedAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
  };

  const nextSessions = cloneSessionsMap(options.existingStore?.sessionsByTenant ?? {});
  nextSessions[options.tenantCode] = session;

  const { store, signedValue } = pruneStoreToBounds(nextSessions, options.tenantCode, config);
  const baseOptions = getBaseCustomerCookieOptions();

  writeSessionMetaCookie(response, signedValue);
  response.cookies.set(CUSTOMER_COOKIE_NAMES.accessToken, options.accessToken, {
    ...baseOptions,
    maxAge: CUSTOMER_SESSION_TTL_SECONDS,
  });

  if (options.refreshToken) {
    response.cookies.set(CUSTOMER_COOKIE_NAMES.refreshToken, options.refreshToken, {
      ...baseOptions,
      maxAge: CUSTOMER_SESSION_TTL_SECONDS,
    });
  } else {
    response.cookies.set(CUSTOMER_COOKIE_NAMES.refreshToken, '', {
      ...baseOptions,
      maxAge: 0,
      expires: new Date(0),
    });
  }

  return { store, session };
}

export interface UpdateCustomerTenantSessionOptions {
  now?: Date;
  secretConfig?: CustomerSessionSecretConfig;
}

/**
 * Extends `expiresAt` by 400 days on active authenticated use for one Tenant without
 * altering `issuedAt`, `ledgerScope`, or sessions belonging to other Tenants.
 */
export function slideCustomerTenantSession(
  response: NextResponse,
  store: CustomerSessionStore,
  tenantCode: string,
  options: UpdateCustomerTenantSessionOptions = {}
): CustomerTenantSession | null {
  if (!Object.prototype.hasOwnProperty.call(store.sessionsByTenant, tenantCode)) {
    return null;
  }

  const config = resolveSecretConfig(options.secretConfig);
  const now = options.now ?? new Date();
  const expiresAt = new Date(now.getTime() + CUSTOMER_SESSION_TTL_SECONDS * 1000);
  const existing = store.sessionsByTenant[tenantCode];
  const updated: CustomerTenantSession = {
    ...existing,
    expiresAt: expiresAt.toISOString(),
  };

  const nextSessions = cloneSessionsMap(store.sessionsByTenant);
  nextSessions[tenantCode] = updated;
  const { signedValue } = pruneStoreToBounds(nextSessions, tenantCode, config);
  writeSessionMetaCookie(response, signedValue);

  return updated;
}

/**
 * Binds the claimed 10-digit phone number onto an active Tenant Customer session
 * and slides its 400-day TTL forward.
 */
export function setCustomerClaimedPhone(
  response: NextResponse,
  store: CustomerSessionStore,
  tenantCode: string,
  claimedPhone: string,
  options: UpdateCustomerTenantSessionOptions = {}
): CustomerTenantSession | null {
  if (!Object.prototype.hasOwnProperty.call(store.sessionsByTenant, tenantCode)) {
    return null;
  }

  const config = resolveSecretConfig(options.secretConfig);
  const now = options.now ?? new Date();
  const expiresAt = new Date(now.getTime() + CUSTOMER_SESSION_TTL_SECONDS * 1000);
  const existing = store.sessionsByTenant[tenantCode];
  const updated: CustomerTenantSession = {
    ...existing,
    claimedPhone,
    expiresAt: expiresAt.toISOString(),
  };

  const nextSessions = cloneSessionsMap(store.sessionsByTenant);
  nextSessions[tenantCode] = updated;
  const { signedValue } = pruneStoreToBounds(nextSessions, tenantCode, config);
  writeSessionMetaCookie(response, signedValue);

  return updated;
}

/**
 * Removes a single Tenant entry from `nt_customer_session_meta`. When no Tenants
 * remain, expires all `nt_customer_*` cookies cleanly.
 */
export function clearCustomerTenantSession(
  response: NextResponse,
  store: CustomerSessionStore,
  tenantCode: string,
  options: { secretConfig?: CustomerSessionSecretConfig } = {}
): { remainingTenantCount: number } {
  const nextSessions = cloneSessionsMap(store.sessionsByTenant);
  delete nextSessions[tenantCode];

  const remainingKeys = Object.keys(nextSessions);
  if (remainingKeys.length === 0) {
    clearAllCustomerSessionCookies(response);
    return { remainingTenantCount: 0 };
  }

  const config = resolveSecretConfig(options.secretConfig);
  const signedValue = signCustomerSessionStore(
    { v: CUSTOMER_SESSION_VERSION, sessionsByTenant: nextSessions },
    config
  );
  writeSessionMetaCookie(response, signedValue);
  return { remainingTenantCount: remainingKeys.length };
}

/**
 * Expires all `nt_customer_*` httpOnly cookies without reading or modifying
 * Tenant Staff OIDC cookies.
 */
export function clearAllCustomerSessionCookies(response: NextResponse): void {
  const expiredOptions = {
    ...getBaseCustomerCookieOptions(),
    maxAge: 0,
    expires: new Date(0),
  };

  response.cookies.set(CUSTOMER_COOKIE_NAMES.accessToken, '', expiredOptions);
  response.cookies.set(CUSTOMER_COOKIE_NAMES.refreshToken, '', expiredOptions);
  response.cookies.set(CUSTOMER_COOKIE_NAMES.sessionMeta, '', expiredOptions);
}
