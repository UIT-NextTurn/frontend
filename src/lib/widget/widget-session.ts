import 'server-only';

import { randomUUID } from 'node:crypto';
import { LRUCache } from 'lru-cache';
import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';
import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import type { CustomerSessionPublic } from '@/features/customer-auth/customer-otp.schema';
import { computeLedgerScope } from '@/lib/auth/customer-session';
import { signSignedToken, verifySignedToken } from '@/lib/auth/signed-token';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { getCustomerSessionSecretConfig, type CustomerSessionSecretConfig } from '@/lib/env';

export const WIDGET_SESSION_COOKIE_NAME = 'nt_widget_session';
export const WIDGET_SESSION_HEADER_NAME = 'x-nextturn-widget-session';
export const WIDGET_SESSION_TTL_SECONDS = 1800;
const WIDGET_SESSION_VERSION = 1 as const;
const WIDGET_SESSION_DOMAIN = 'nt.widget.v1' as const;
const MAX_REVOKED_SESSIONS = 20_000;

const widgetSessionPayloadSchema = z.object({
  v: z.literal(WIDGET_SESSION_VERSION),
  kind: z.literal(WIDGET_SESSION_DOMAIN),
  sessionId: z.string().trim().min(1),
  tenantCode: tenantCodeSchema,
  userId: z.string().trim().min(1),
  ledgerScope: z.string().min(1),
  externalMemberId: z.string().trim().min(1),
  fullName: z.string().trim().min(1),
  email: z.string(),
  phoneNumber: z.string(),
  originDomain: z.string().min(1),
  issuedAt: z.number().int().positive(),
  expiresAt: z.number().int().positive(),
});

export type WidgetSessionPayload = z.infer<typeof widgetSessionPayloadSchema>;

export interface WidgetSessionPublic {
  tenantCode: string;
  userId: string;
  externalMemberId: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  originDomain: string;
  expiresAt: number;
}

export interface SignWidgetSessionInput {
  tenantCode: string;
  userId: string;
  externalMemberId: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  originDomain: string;
  nowSec?: number;
}

export interface VerifyWidgetSessionOptions {
  tenantCode: string;
  nowSec?: number;
  secretConfig?: CustomerSessionSecretConfig;
}

export type WidgetSessionFailureReason =
  'missing' | 'invalid' | 'tenant_mismatch' | 'expired' | 'revoked';

export type VerifyWidgetSessionResult =
  { ok: true; session: WidgetSessionPayload } | { ok: false; reason: WidgetSessionFailureReason };

const REVOKED_STORE_SYMBOL = Symbol.for('nextturn.widget.revokedSessionStore');

interface GlobalWithRevokedStore {
  [REVOKED_STORE_SYMBOL]?: LRUCache<string, number>;
}

function getRevokedStore(): LRUCache<string, number> {
  const globalObject = globalThis as GlobalWithRevokedStore;
  if (!globalObject[REVOKED_STORE_SYMBOL]) {
    globalObject[REVOKED_STORE_SYMBOL] = new LRUCache<string, number>({
      max: MAX_REVOKED_SESSIONS,
    });
  }
  return globalObject[REVOKED_STORE_SYMBOL];
}

/**
 * Records a Widget session identifier as revoked until its natural expiration.
 */
export function revokeWidgetSession(
  sessionId: string,
  expiresAtSec: number,
  nowMs: number = Date.now()
): void {
  const store = getRevokedStore();
  const expiresAtMs = Math.max(nowMs + 1000, expiresAtSec * 1000);
  const ttlMs = Math.max(1, expiresAtMs - nowMs);
  store.set(sessionId, expiresAtMs, { ttl: ttlMs });
}

/**
 * Checks whether a Widget session identifier has been revoked.
 */
export function isWidgetSessionRevoked(sessionId: string, nowMs: number = Date.now()): boolean {
  const store = getRevokedStore();
  const expiresAtMs = store.get(sessionId);
  if (expiresAtMs === undefined) {
    return false;
  }
  if (expiresAtMs <= nowMs) {
    store.delete(sessionId);
    return false;
  }
  return true;
}

/**
 * Clears the in-memory Widget session revocation store (for tests).
 */
export function resetWidgetRevokedSessionStore(): void {
  getRevokedStore().clear();
}

function resolveSecretConfig(
  secretConfig?: CustomerSessionSecretConfig
): CustomerSessionSecretConfig {
  return secretConfig ?? getCustomerSessionSecretConfig();
}

/**
 * Signs a domain-separated 30-minute Widget session JWS token for both `nt_widget_session`
 * and `ephemeralToken`, preserving `ledgerScope` parity with Customer OTP sessions.
 */
export async function signWidgetSessionToken(
  input: SignWidgetSessionInput,
  secretConfig?: CustomerSessionSecretConfig
): Promise<{ token: string; session: WidgetSessionPayload }> {
  const config = resolveSecretConfig(secretConfig);
  const issuedAt = input.nowSec ?? Math.floor(Date.now() / 1000);
  const expiresAt = issuedAt + WIDGET_SESSION_TTL_SECONDS;

  const session: WidgetSessionPayload = {
    v: WIDGET_SESSION_VERSION,
    kind: WIDGET_SESSION_DOMAIN,
    sessionId: randomUUID(),
    tenantCode: input.tenantCode,
    userId: input.userId,
    ledgerScope: computeLedgerScope(input.userId, input.tenantCode, config.activeSecret),
    externalMemberId: input.externalMemberId,
    fullName: input.fullName,
    email: input.email,
    phoneNumber: input.phoneNumber,
    originDomain: input.originDomain,
    issuedAt,
    expiresAt,
  };

  const token = await signSignedToken(session, {
    secretConfig: config,
    domain: WIDGET_SESSION_DOMAIN,
    issuedAtSec: issuedAt,
    expiresAtSec: expiresAt,
  });

  return {
    token,
    session,
  };
}

/**
 * Verifies a signed Widget session JWS token from either `nt_widget_session` or
 * `X-NextTurn-Widget-Session`, checking domain separation, `exp` claim, Tenant
 * match, and revocation.
 */
export async function verifyWidgetSessionToken(
  rawToken: string | undefined,
  options: VerifyWidgetSessionOptions
): Promise<VerifyWidgetSessionResult> {
  const verified = await verifySignedToken(rawToken, {
    secretConfig: options.secretConfig,
    domain: WIDGET_SESSION_DOMAIN,
    now: options.nowSec !== undefined ? new Date(options.nowSec * 1000) : undefined,
  });
  if (!verified.ok) {
    if (verified.reason === 'expired') {
      const parsedExpired = widgetSessionPayloadSchema.safeParse(verified.expiredPayload);
      if (parsedExpired.success && parsedExpired.data.tenantCode !== options.tenantCode) {
        return { ok: false, reason: 'tenant_mismatch' };
      }
    }
    return { ok: false, reason: verified.reason };
  }

  const parsedSession = widgetSessionPayloadSchema.safeParse(verified.payload);
  if (!parsedSession.success) {
    return { ok: false, reason: 'invalid' };
  }

  const session = parsedSession.data;
  if (session.tenantCode !== options.tenantCode) {
    return { ok: false, reason: 'tenant_mismatch' };
  }

  const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);
  if (isWidgetSessionRevoked(session.sessionId, nowSec * 1000)) {
    return { ok: false, reason: 'revoked' };
  }

  return { ok: true, session };
}

/**
 * Attaches the partitioned, cross-site `nt_widget_session` cookie (30-minute TTL).
 */
export function setWidgetSessionCookie(response: NextResponse, token: string): void {
  response.cookies.set(WIDGET_SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    path: '/',
    sameSite: 'none',
    secure: true,
    partitioned: true,
    maxAge: WIDGET_SESSION_TTL_SECONDS,
  });
}

/**
 * Expires the `nt_widget_session` cookie cleanly.
 */
export function clearWidgetSessionCookie(response: NextResponse): void {
  response.cookies.set(WIDGET_SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    path: '/',
    sameSite: 'none',
    secure: true,
    partitioned: true,
    maxAge: 0,
    expires: new Date(0),
  });
}

/**
 * Projects internal Widget session claims into the public browser-safe session shape.
 */
export function toPublicWidgetSession(session: WidgetSessionPayload): WidgetSessionPublic {
  return {
    tenantCode: session.tenantCode,
    userId: session.userId,
    externalMemberId: session.externalMemberId,
    fullName: session.fullName,
    email: session.email,
    phoneNumber: session.phoneNumber,
    originDomain: session.originDomain,
    expiresAt: session.expiresAt,
  };
}

export interface PublicWidgetCustomerSessionOverrides {
  verifiedEmail?: string;
  claimedPhone?: string;
}

/**
 * Projects a verified Widget SSO session into the shared `CustomerSessionPublic`
 * contract consumed by Customer booking flows, preserving `ledgerScope` parity
 * and optional phone-only (`verifiedEmail: ""`) assertions.
 */
export function toPublicWidgetCustomerSession(
  session: WidgetSessionPayload,
  overrides: PublicWidgetCustomerSessionOverrides = {}
): CustomerSessionPublic {
  const verifiedEmail = (overrides.verifiedEmail ?? session.email).trim().toLowerCase();
  const candidatePhone = (overrides.claimedPhone ?? session.phoneNumber).trim();
  const claimedPhone = /^\d{10}$/.test(candidatePhone) ? candidatePhone : undefined;
  const isOtpFallback = session.externalMemberId.startsWith('otp:');
  const assertedFullName = isOtpFallback ? undefined : session.fullName.trim() || undefined;

  return {
    tenantCode: session.tenantCode,
    ledgerScope: session.ledgerScope,
    verifiedEmail,
    ...(claimedPhone ? { claimedPhone } : {}),
    ...(assertedFullName ? { assertedFullName } : {}),
    source: 'widget',
    issuedAt: new Date(session.issuedAt * 1000).toISOString(),
    expiresAt: new Date(session.expiresAt * 1000).toISOString(),
  };
}

export type ServerWidgetSessionLookupResult =
  | { status: 'absent' }
  | { status: 'authenticated'; session: WidgetSessionPayload; transport: 'cookie' | 'memory' }
  | { status: 'invalid' | 'expired' | 'revoked'; transport: 'cookie' | 'memory' };

export interface ResolveServerWidgetSessionOptions {
  secretConfig?: CustomerSessionSecretConfig;
  nowSec?: number;
  cookieToken?: string;
}

function mapWidgetFailureStatus(
  reason: Exclude<WidgetSessionFailureReason, 'missing'>
): 'invalid' | 'expired' | 'revoked' {
  if (reason === 'revoked') {
    return 'revoked';
  }
  if (reason === 'expired') {
    return 'expired';
  }
  return 'invalid';
}

/**
 * Resolves a Widget session on shared Customer BFF endpoints using cookie-first
 * precedence (`nt_widget_session`), treating cross-Tenant cookies as absent for
 * `tenantCode` (`Path=/` isolation), falling back to `X-NextTurn-Widget-Session`
 * when no same-Tenant cookie is present, and enforcing expiration and revocation.
 */
export async function resolveServerWidgetSessionForTenant(
  request: Request,
  tenantCode: string,
  options: ResolveServerWidgetSessionOptions = {}
): Promise<ServerWidgetSessionLookupResult> {
  const cookieToken =
    'cookieToken' in options
      ? options.cookieToken?.trim()
      : (await cookies()).get(WIDGET_SESSION_COOKIE_NAME)?.value?.trim();
  const headerToken = request.headers.get(WIDGET_SESSION_HEADER_NAME)?.trim();

  if (cookieToken) {
    const cookieVerification = await verifyWidgetSessionToken(cookieToken, {
      tenantCode,
      nowSec: options.nowSec,
      secretConfig: options.secretConfig,
    });

    if (cookieVerification.ok) {
      return {
        status: 'authenticated',
        session: cookieVerification.session,
        transport: 'cookie',
      };
    }

    if (cookieVerification.reason !== 'tenant_mismatch') {
      return {
        status: mapWidgetFailureStatus(
          cookieVerification.reason as Exclude<WidgetSessionFailureReason, 'missing'>
        ),
        transport: 'cookie',
      };
    }
  }

  if (!headerToken) {
    return { status: 'absent' };
  }

  const headerVerification = await verifyWidgetSessionToken(headerToken, {
    tenantCode,
    nowSec: options.nowSec,
    secretConfig: options.secretConfig,
  });

  if (!headerVerification.ok) {
    return {
      status: mapWidgetFailureStatus(
        headerVerification.reason as Exclude<WidgetSessionFailureReason, 'missing'>
      ),
      transport: 'memory',
    };
  }

  return {
    status: 'authenticated',
    session: headerVerification.session,
    transport: 'memory',
  };
}

/**
 * Builds the standard `401 WIDGET_SESSION_EXPIRED` BFF response so `widgetFetch`
 * can trigger silent host re-handshake across shared Customer endpoints.
 */
export function buildWidgetSessionExpiredResponse(): NextResponse {
  const response = buildBffErrorResponse(
    401,
    'WIDGET_SESSION_EXPIRED',
    'Phiên tiện ích đặt lịch đã hết hạn. Vui lòng kết nối lại.'
  );
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
