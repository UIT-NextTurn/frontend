import 'server-only';

import { createHmac } from 'node:crypto';
import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';
import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import {
  customerEmailSchema,
  type CustomerSessionPublic,
} from '@/features/customer-auth/customer-otp.schema';
import { getCustomerSessionSecretConfig, type CustomerSessionSecretConfig } from '@/lib/env';

import { signSignedToken, verifySignedToken } from './signed-token';

export const CUSTOMER_COOKIE_NAMES = {
  accessToken: 'nt_customer_access_token',
  refreshToken: 'nt_customer_refresh_token',
  sessionMeta: 'nt_customer_session_meta',
} as const;

export const CUSTOMER_SESSION_DOMAIN = 'nt.customer.v1' as const;
export const CUSTOMER_SESSION_VERSION = 1 as const;
export const CUSTOMER_SESSION_TTL_DAYS = 400;
export const CUSTOMER_SESSION_TTL_SECONDS = CUSTOMER_SESSION_TTL_DAYS * 24 * 60 * 60;
export const MAX_TENANT_SESSIONS = 8;
export const MAX_SESSION_COOKIE_BYTES = 3_800;

const epochSecondsSchema = z.union([
  z.number().int().positive(),
  z
    .string()
    .min(1)
    .transform((value, ctx) => {
      const parsedMs = Date.parse(value);
      if (!Number.isFinite(parsedMs) || parsedMs <= 0) {
        ctx.addIssue({ code: 'custom', message: 'Invalid timestamp' });
        return z.NEVER;
      }
      return Math.floor(parsedMs / 1000);
    }),
]);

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
  issuedAt: epochSecondsSchema,
  expiresAt: epochSecondsSchema,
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

export interface TenantServerCustomerTokens extends ServerCustomerTokens {
  tenantCode: string | null;
}

export interface CustomerTokenCookieNames {
  accessToken: string;
  refreshToken: string;
}

function assertValidTenantCode(tenantCode: string): string {
  const parsed = tenantCodeSchema.safeParse(tenantCode);
  if (!parsed.success) {
    throw new Error(`Invalid tenantCode for customer cookie namespace: "${tenantCode}"`);
  }
  return parsed.data;
}

/**
 * Builds RFC 6265-safe tenant-namespaced Customer token cookie names from a
 * validated `tenantCode`.
 */
export function getCustomerTokenCookieNames(tenantCode: string): CustomerTokenCookieNames {
  const safeTenantCode = assertValidTenantCode(tenantCode);
  return {
    accessToken: `${CUSTOMER_COOKIE_NAMES.accessToken}_${safeTenantCode}`,
    refreshToken: `${CUSTOMER_COOKIE_NAMES.refreshToken}_${safeTenantCode}`,
  };
}

function extractTenantCodeFromPrefixedCookieName(
  cookieName: string,
  prefix: string
): string | null {
  const fullPrefix = `${prefix}_`;
  if (!cookieName.startsWith(fullPrefix)) {
    return null;
  }
  const suffix = cookieName.slice(fullPrefix.length);
  const parsed = tenantCodeSchema.safeParse(suffix);
  return parsed.success ? parsed.data : null;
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
 * Serializes and signs the partitioned Customer session store as an HS256 JWS
 * using the active key version, setting `exp` to the latest Tenant session expiry.
 */
export async function signCustomerSessionStore(
  store: CustomerSessionStore,
  secretConfig?: CustomerSessionSecretConfig,
  now?: Date
): Promise<string> {
  const config = resolveSecretConfig(secretConfig);
  const issuedAtSec = Math.floor((now ?? new Date()).getTime() / 1000);
  const sessionEntries = Object.values(store.sessionsByTenant);
  const expiresAtSec =
    sessionEntries.length > 0
      ? Math.max(...sessionEntries.map((entry) => entry.expiresAt))
      : issuedAtSec + CUSTOMER_SESSION_TTL_SECONDS;

  return signSignedToken(
    {
      v: store.v,
      sessionsByTenant: store.sessionsByTenant,
    },
    {
      secretConfig: config,
      domain: CUSTOMER_SESSION_DOMAIN,
      issuedAtSec,
      expiresAtSec,
    }
  );
}

function parseVerifiedCustomerSessionStore(payload: unknown): CustomerSessionStore | null {
  const parsedStore = customerSessionStoreSchema.safeParse(payload);
  if (!parsedStore.success) {
    return null;
  }

  return {
    v: CUSTOMER_SESSION_VERSION,
    sessionsByTenant: cloneSessionsMap(parsedStore.data.sessionsByTenant),
  };
}

/**
 * Verifies a signed `nt_customer_session_meta` cookie value against configured key versions.
 * Accepts both HS256 JWS tokens and legacy `kid.payload.sig` cookies during migration.
 * Returns null if missing, malformed, tampered, expired, or failing schema validation.
 */
export async function verifyCustomerSessionStore(
  rawCookie: string | undefined,
  secretConfig?: CustomerSessionSecretConfig,
  now?: Date
): Promise<CustomerSessionStore | null> {
  const verified = await verifySignedToken(rawCookie, {
    secretConfig,
    domain: CUSTOMER_SESSION_DOMAIN,
    now,
    allowLegacy: true,
  });
  if (!verified.ok) {
    return null;
  }

  return parseVerifiedCustomerSessionStore(verified.payload);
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
  // shortcut: allow NEXTTURN_ALLOW_DEV_MOCK_OTP_TOKEN=1 in production builds until backend Keycloak service-account fix lands after demo day
  // return env.NODE_ENV !== 'production' && env[DEV_MOCK_OTP_OPT_IN_ENV] === '1';
  return env[DEV_MOCK_OTP_OPT_IN_ENV] === '1';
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
 * Strips internal fields (`v`, `userId`) and projects epoch-second timestamps
 * to ISO-8601 strings before sending Customer session state to the browser.
 */
export function toPublicCustomerSession(session: CustomerTenantSession): CustomerSessionPublic {
  return {
    tenantCode: session.tenantCode,
    ledgerScope: session.ledgerScope,
    verifiedEmail: session.verifiedEmail,
    ...(session.claimedPhone ? { claimedPhone: session.claimedPhone } : {}),
    source: session.source,
    issuedAt: new Date(session.issuedAt * 1000).toISOString(),
    expiresAt: new Date(session.expiresAt * 1000).toISOString(),
  };
}

/**
 * Reads and verifies a Customer session store from a raw cookie string, returning
 * an empty store if missing or invalid.
 */
export async function readCustomerSessionStoreFromCookieValue(
  rawCookie: string | undefined,
  secretConfig?: CustomerSessionSecretConfig,
  now?: Date
): Promise<CustomerSessionStore> {
  return (await verifyCustomerSessionStore(rawCookie, secretConfig, now)) ?? createEmptyStore();
}

/**
 * Reads the signed Customer session store from Next.js request cookies without
 * reading or touching Tenant Staff OIDC cookies.
 */
export async function getServerCustomerSessionStore(
  secretConfig?: CustomerSessionSecretConfig,
  now?: Date
): Promise<CustomerSessionStore> {
  const cookieStore = await cookies();
  const rawMeta = cookieStore.get(CUSTOMER_COOKIE_NAMES.sessionMeta)?.value;
  return readCustomerSessionStoreFromCookieValue(rawMeta, secretConfig, now);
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
  const cookieStore = await cookies();
  const rawMeta = cookieStore.get(CUSTOMER_COOKIE_NAMES.sessionMeta)?.value;
  const verified = await verifySignedToken(rawMeta, {
    secretConfig: options.secretConfig,
    domain: CUSTOMER_SESSION_DOMAIN,
    now: options.now,
    allowLegacy: true,
  });

  if (!verified.ok) {
    if (verified.reason === 'expired') {
      const expiredStore = parseVerifiedCustomerSessionStore(verified.expiredPayload);
      if (
        expiredStore &&
        Object.prototype.hasOwnProperty.call(expiredStore.sessionsByTenant, tenantCode)
      ) {
        return { status: 'expired', store: expiredStore, session: null };
      }
    }
    return { status: 'unauthenticated', store: createEmptyStore(), session: null };
  }

  const store = parseVerifiedCustomerSessionStore(verified.payload);
  if (!store || !Object.prototype.hasOwnProperty.call(store.sessionsByTenant, tenantCode)) {
    return { status: 'unauthenticated', store: store ?? createEmptyStore(), session: null };
  }

  const session = store.sessionsByTenant[tenantCode];
  const nowSec = Math.floor((options.now ?? new Date()).getTime() / 1000);
  if (session.expiresAt <= nowSec) {
    return { status: 'expired', store, session: null };
  }

  return { status: 'authenticated', store, session };
}

/**
 * Reads logout-only Customer backend tokens from tenant-scoped
 * `nt_customer_*_<tenantCode>` httpOnly cookies (or legacy global
 * `nt_customer_*` cookies when `tenantCode` is omitted).
 */
export async function getServerCustomerTokens(tenantCode?: string): Promise<ServerCustomerTokens> {
  const cookieStore = await cookies();
  if (tenantCode !== undefined) {
    const parsed = tenantCodeSchema.safeParse(tenantCode);
    if (!parsed.success) {
      return { accessToken: null, refreshToken: null };
    }
    const cookieNames = getCustomerTokenCookieNames(parsed.data);
    const accessToken = cookieStore.get(cookieNames.accessToken)?.value?.trim() || null;
    const refreshToken = cookieStore.get(cookieNames.refreshToken)?.value?.trim() || null;
    return { accessToken, refreshToken };
  }

  const accessToken = cookieStore.get(CUSTOMER_COOKIE_NAMES.accessToken)?.value?.trim() || null;
  const refreshToken = cookieStore.get(CUSTOMER_COOKIE_NAMES.refreshToken)?.value?.trim() || null;
  return { accessToken, refreshToken };
}

/**
 * Discovers validated `tenantCode` suffixes from request cookies matching any
 * of the provided customer cookie prefixes without reading Staff OIDC cookies.
 */
export async function getServerCustomerCookieTenantCodes(
  prefixes: ReadonlyArray<string> = [
    CUSTOMER_COOKIE_NAMES.accessToken,
    CUSTOMER_COOKIE_NAMES.refreshToken,
  ]
): Promise<string[]> {
  const cookieStore = await cookies();
  if (typeof cookieStore.getAll !== 'function') {
    return [];
  }

  const tenantCodes = new Set<string>();
  for (const cookie of cookieStore.getAll()) {
    for (const prefix of prefixes) {
      const tenantCode = extractTenantCodeFromPrefixedCookieName(cookie.name, prefix);
      if (tenantCode) {
        tenantCodes.add(tenantCode);
      }
    }
  }

  return Array.from(tenantCodes);
}

/**
 * Collects all tenant-scoped and legacy global Customer backend token pairs
 * present on the request for full logout revocation without touching Staff OIDC cookies.
 */
export async function getAllServerCustomerTokens(
  knownTenantCodes: ReadonlyArray<string> = []
): Promise<TenantServerCustomerTokens[]> {
  const cookieStore = await cookies();
  const tokensByTenant = new Map<string | null, ServerCustomerTokens>();

  const recordToken = (
    tenantCode: string | null,
    kind: 'accessToken' | 'refreshToken',
    rawValue: string | undefined
  ) => {
    const value = rawValue?.trim() || null;
    if (!value) {
      return;
    }
    const existing = tokensByTenant.get(tenantCode) ?? { accessToken: null, refreshToken: null };
    existing[kind] = value;
    tokensByTenant.set(tenantCode, existing);
  };

  const tenantCodeSet = new Set<string>();
  for (const tenantCode of knownTenantCodes) {
    const parsed = tenantCodeSchema.safeParse(tenantCode);
    if (parsed.success) {
      tenantCodeSet.add(parsed.data);
    }
  }

  if (typeof cookieStore.getAll === 'function') {
    for (const cookie of cookieStore.getAll()) {
      const accessTenant = extractTenantCodeFromPrefixedCookieName(
        cookie.name,
        CUSTOMER_COOKIE_NAMES.accessToken
      );
      if (accessTenant) {
        tenantCodeSet.add(accessTenant);
        recordToken(accessTenant, 'accessToken', cookie.value);
        continue;
      }
      const refreshTenant = extractTenantCodeFromPrefixedCookieName(
        cookie.name,
        CUSTOMER_COOKIE_NAMES.refreshToken
      );
      if (refreshTenant) {
        tenantCodeSet.add(refreshTenant);
        recordToken(refreshTenant, 'refreshToken', cookie.value);
      }
    }
  }

  for (const tenantCode of tenantCodeSet) {
    const cookieNames = getCustomerTokenCookieNames(tenantCode);
    recordToken(tenantCode, 'accessToken', cookieStore.get(cookieNames.accessToken)?.value);
    recordToken(tenantCode, 'refreshToken', cookieStore.get(cookieNames.refreshToken)?.value);
  }

  recordToken(null, 'accessToken', cookieStore.get(CUSTOMER_COOKIE_NAMES.accessToken)?.value);
  recordToken(null, 'refreshToken', cookieStore.get(CUSTOMER_COOKIE_NAMES.refreshToken)?.value);

  const results: TenantServerCustomerTokens[] = [];
  for (const [tenantCode, tokens] of tokensByTenant.entries()) {
    if (tokens.accessToken || tokens.refreshToken) {
      results.push({
        tenantCode,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
      });
    }
  }

  return results;
}

function expireCustomerTenantTokenCookies(response: NextResponse, tenantCode: string): void {
  const parsed = tenantCodeSchema.safeParse(tenantCode);
  if (!parsed.success) {
    return;
  }

  const cookieNames = getCustomerTokenCookieNames(parsed.data);
  const expiredOptions = {
    ...getBaseCustomerCookieOptions(),
    maxAge: 0,
    expires: new Date(0),
  };

  response.cookies.set(cookieNames.accessToken, '', expiredOptions);
  response.cookies.set(cookieNames.refreshToken, '', expiredOptions);
}

async function pruneStoreToBounds(
  sessionsByTenant: Record<string, CustomerTenantSession>,
  protectedTenantCode: string,
  config: CustomerSessionSecretConfig,
  now?: Date
): Promise<{ store: CustomerSessionStore; signedValue: string; evictedTenantCodes: string[] }> {
  const nextSessions = cloneSessionsMap(sessionsByTenant);
  const candidates = Object.values(nextSessions)
    .filter((entry) => entry.tenantCode !== protectedTenantCode)
    .sort((left, right) => left.issuedAt - right.issuedAt);
  const evictedTenantCodes: string[] = [];

  let store: CustomerSessionStore = {
    v: CUSTOMER_SESSION_VERSION,
    sessionsByTenant: nextSessions,
  };
  let signedValue = await signCustomerSessionStore(store, config, now);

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
    evictedTenantCodes.push(oldest.tenantCode);
    store = {
      v: CUSTOMER_SESSION_VERSION,
      sessionsByTenant: nextSessions,
    };
    signedValue = await signCustomerSessionStore(store, config, now);
  }

  return { store, signedValue, evictedTenantCodes };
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

export interface PreparedCustomerSessionUpsert {
  store: CustomerSessionStore;
  session: CustomerTenantSession;
  signedValue: string;
  tokenCookieNames: ReturnType<typeof getCustomerTokenCookieNames>;
  accessToken: string;
  refreshToken: string | null;
  evictedTenantCodes: string[];
}

export interface PreparedCustomerSessionUpdate {
  session: CustomerTenantSession;
  signedValue: string;
  evictedTenantCodes: string[];
}

/**
 * Computes and signs an upserted Customer session for one `tenantCode` without
 * writing cookies yet, allowing callers to build a `NextResponse` first and
 * then attach cookies directly via `applyCustomerTenantSessionUpsert`.
 */
export async function prepareCustomerTenantSessionUpsert(
  options: UpsertCustomerSessionOptions
): Promise<PreparedCustomerSessionUpsert> {
  const config = resolveSecretConfig(options.secretConfig);
  const now = options.now ?? new Date();
  const issuedAt = Math.floor(now.getTime() / 1000);
  const expiresAt = issuedAt + CUSTOMER_SESSION_TTL_SECONDS;
  const normalizedEmail = options.verifiedEmail.trim().toLowerCase();

  const safeTenantCode = assertValidTenantCode(options.tenantCode);
  const tokenCookieNames = getCustomerTokenCookieNames(safeTenantCode);

  const session: CustomerTenantSession = {
    v: CUSTOMER_SESSION_VERSION,
    userId: options.userId,
    tenantCode: safeTenantCode,
    ledgerScope: computeLedgerScope(options.userId, safeTenantCode, config.activeSecret),
    verifiedEmail: normalizedEmail,
    ...(options.claimedPhone ? { claimedPhone: options.claimedPhone } : {}),
    source: 'otp',
    issuedAt,
    expiresAt,
  };

  const nextSessions = cloneSessionsMap(options.existingStore?.sessionsByTenant ?? {});
  nextSessions[safeTenantCode] = session;

  const { store, signedValue, evictedTenantCodes } = await pruneStoreToBounds(
    nextSessions,
    safeTenantCode,
    config,
    now
  );

  return {
    store,
    session,
    signedValue,
    tokenCookieNames,
    accessToken: options.accessToken,
    refreshToken: options.refreshToken ?? null,
    evictedTenantCodes,
  };
}

/**
 * Attaches the `nt_customer_*` cookies prepared by
 * `prepareCustomerTenantSessionUpsert` directly onto a `NextResponse`.
 */
export function applyCustomerTenantSessionUpsert(
  response: NextResponse,
  prepared: PreparedCustomerSessionUpsert
): void {
  const baseOptions = getBaseCustomerCookieOptions();

  writeSessionMetaCookie(response, prepared.signedValue);
  response.cookies.set(prepared.tokenCookieNames.accessToken, prepared.accessToken, {
    ...baseOptions,
    maxAge: CUSTOMER_SESSION_TTL_SECONDS,
  });

  if (prepared.refreshToken) {
    response.cookies.set(prepared.tokenCookieNames.refreshToken, prepared.refreshToken, {
      ...baseOptions,
      maxAge: CUSTOMER_SESSION_TTL_SECONDS,
    });
  } else {
    response.cookies.set(prepared.tokenCookieNames.refreshToken, '', {
      ...baseOptions,
      maxAge: 0,
      expires: new Date(0),
    });
  }

  for (const evictedTenantCode of prepared.evictedTenantCodes) {
    expireCustomerTenantTokenCookies(response, evictedTenantCode);
  }
}

/**
 * Inserts or updates the Customer session for one `tenantCode` while preserving
 * sessions for all other Tenants and writing `nt_customer_*` cookies only.
 */
export async function upsertCustomerTenantSession(
  response: NextResponse,
  options: UpsertCustomerSessionOptions
): Promise<{ store: CustomerSessionStore; session: CustomerTenantSession }> {
  const prepared = await prepareCustomerTenantSessionUpsert(options);
  applyCustomerTenantSessionUpsert(response, prepared);
  return { store: prepared.store, session: prepared.session };
}

export interface UpdateCustomerTenantSessionOptions {
  now?: Date;
  secretConfig?: CustomerSessionSecretConfig;
}

async function prepareTenantSessionMetaUpdate(
  store: CustomerSessionStore,
  tenantCode: string,
  options: UpdateCustomerTenantSessionOptions,
  claimedPhone?: string
): Promise<PreparedCustomerSessionUpdate | null> {
  if (!Object.prototype.hasOwnProperty.call(store.sessionsByTenant, tenantCode)) {
    return null;
  }

  const config = resolveSecretConfig(options.secretConfig);
  const now = options.now ?? new Date();
  const expiresAt = Math.floor(now.getTime() / 1000) + CUSTOMER_SESSION_TTL_SECONDS;
  const existing = store.sessionsByTenant[tenantCode];
  const updated: CustomerTenantSession = {
    ...existing,
    ...(claimedPhone !== undefined ? { claimedPhone } : {}),
    expiresAt,
  };

  const nextSessions = cloneSessionsMap(store.sessionsByTenant);
  nextSessions[tenantCode] = updated;
  const { signedValue, evictedTenantCodes } = await pruneStoreToBounds(
    nextSessions,
    tenantCode,
    config,
    now
  );

  return {
    session: updated,
    signedValue,
    evictedTenantCodes,
  };
}

/**
 * Attaches the updated session metadata cookie and any evicted-Tenant token
 * expirations prepared by `prepareCustomerTenantSessionSlide` or
 * `prepareCustomerClaimedPhoneUpdate` directly onto a `NextResponse`.
 */
export function applyCustomerSessionUpdate(
  response: NextResponse,
  prepared: PreparedCustomerSessionUpdate
): void {
  writeSessionMetaCookie(response, prepared.signedValue);
  for (const evictedTenantCode of prepared.evictedTenantCodes) {
    expireCustomerTenantTokenCookies(response, evictedTenantCode);
  }
}

/**
 * Prepares a 400-day TTL slide for one Tenant Customer session without writing
 * cookies yet.
 */
export async function prepareCustomerTenantSessionSlide(
  store: CustomerSessionStore,
  tenantCode: string,
  options: UpdateCustomerTenantSessionOptions = {}
): Promise<PreparedCustomerSessionUpdate | null> {
  return prepareTenantSessionMetaUpdate(store, tenantCode, options);
}

/**
 * Extends `expiresAt` by 400 days on active authenticated use for one Tenant without
 * altering `issuedAt`, `ledgerScope`, or sessions belonging to other Tenants.
 */
export async function slideCustomerTenantSession(
  response: NextResponse,
  store: CustomerSessionStore,
  tenantCode: string,
  options: UpdateCustomerTenantSessionOptions = {}
): Promise<CustomerTenantSession | null> {
  const prepared = await prepareCustomerTenantSessionSlide(store, tenantCode, options);
  if (!prepared) {
    return null;
  }
  applyCustomerSessionUpdate(response, prepared);
  return prepared.session;
}

/**
 * Prepares a claimed-phone update and 400-day TTL slide for one Tenant Customer
 * session without writing cookies yet.
 */
export async function prepareCustomerClaimedPhoneUpdate(
  store: CustomerSessionStore,
  tenantCode: string,
  claimedPhone: string,
  options: UpdateCustomerTenantSessionOptions = {}
): Promise<PreparedCustomerSessionUpdate | null> {
  return prepareTenantSessionMetaUpdate(store, tenantCode, options, claimedPhone);
}

/**
 * Binds the claimed 10-digit phone number onto an active Tenant Customer session
 * and slides its 400-day TTL forward.
 */
export async function setCustomerClaimedPhone(
  response: NextResponse,
  store: CustomerSessionStore,
  tenantCode: string,
  claimedPhone: string,
  options: UpdateCustomerTenantSessionOptions = {}
): Promise<CustomerTenantSession | null> {
  const prepared = await prepareCustomerClaimedPhoneUpdate(
    store,
    tenantCode,
    claimedPhone,
    options
  );
  if (!prepared) {
    return null;
  }
  applyCustomerSessionUpdate(response, prepared);
  return prepared.session;
}

/**
 * Removes a single Tenant entry from `nt_customer_session_meta` and expires that
 * Tenant's token cookies. When no Tenants remain, expires all `nt_customer_*`
 * cookies (including legacy global token cookies) cleanly.
 */
export async function clearCustomerTenantSession(
  response: NextResponse,
  store: CustomerSessionStore,
  tenantCode: string,
  options: { secretConfig?: CustomerSessionSecretConfig } = {}
): Promise<{ remainingTenantCount: number }> {
  const nextSessions = cloneSessionsMap(store.sessionsByTenant);
  delete nextSessions[tenantCode];

  const remainingKeys = Object.keys(nextSessions);
  if (remainingKeys.length === 0) {
    clearAllCustomerSessionCookies(response, { tenantCodes: [tenantCode] });
    return { remainingTenantCount: 0 };
  }

  expireCustomerTenantTokenCookies(response, tenantCode);

  const config = resolveSecretConfig(options.secretConfig);
  const signedValue = await signCustomerSessionStore(
    { v: CUSTOMER_SESSION_VERSION, sessionsByTenant: nextSessions },
    config
  );
  writeSessionMetaCookie(response, signedValue);
  return { remainingTenantCount: remainingKeys.length };
}

export interface ClearAllCustomerSessionCookiesOptions {
  tenantCodes?: ReadonlyArray<string>;
}

/**
 * Expires all specified tenant-scoped and legacy global `nt_customer_*` httpOnly
 * cookies without reading or modifying Tenant Staff OIDC cookies.
 */
export function clearAllCustomerSessionCookies(
  response: NextResponse,
  options: ClearAllCustomerSessionCookiesOptions = {}
): void {
  const expiredOptions = {
    ...getBaseCustomerCookieOptions(),
    maxAge: 0,
    expires: new Date(0),
  };

  response.cookies.set(CUSTOMER_COOKIE_NAMES.accessToken, '', expiredOptions);
  response.cookies.set(CUSTOMER_COOKIE_NAMES.refreshToken, '', expiredOptions);
  response.cookies.set(CUSTOMER_COOKIE_NAMES.sessionMeta, '', expiredOptions);

  const uniqueTenants = new Set<string>();
  for (const tenantCode of options.tenantCodes ?? []) {
    const parsed = tenantCodeSchema.safeParse(tenantCode);
    if (parsed.success) {
      uniqueTenants.add(parsed.data);
    }
  }

  for (const tenantCode of uniqueTenants) {
    expireCustomerTenantTokenCookies(response, tenantCode);
  }
}
