/** @jest-environment node */

import { NextResponse } from 'next/server';

import {
  CUSTOMER_COOKIE_NAMES,
  computeLedgerScope,
  upsertCustomerTenantSession,
} from '@/lib/auth/customer-session';
import { parseCustomerSessionSecret } from '@/lib/env';

import {
  isWidgetSessionRevoked,
  resetWidgetRevokedSessionStore,
  resolveServerWidgetSessionForTenant,
  revokeWidgetSession,
  setWidgetSessionCookie,
  signWidgetSessionToken,
  toPublicWidgetCustomerSession,
  toPublicWidgetSession,
  verifyWidgetSessionToken,
  WIDGET_SESSION_COOKIE_NAME,
  WIDGET_SESSION_HEADER_NAME,
  WIDGET_SESSION_TTL_SECONDS,
} from './widget-session';

const mockCookieGet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

describe('widget-session', () => {
  const secretConfig = parseCustomerSessionSecret('v1:11111111111111111111111111111111');
  const nowSec = 1_796_470_000;

  beforeEach(() => {
    resetWidgetRevokedSessionStore();
    mockCookieGet.mockReset();
  });

  afterEach(() => {
    resetWidgetRevokedSessionStore();
    mockCookieGet.mockReset();
  });

  it('signs and verifies a 1800s domain-separated Widget session token and matching ledgerScope', async () => {
    const { token, session } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-123',
        externalMemberId: 'MEM-998877',
        fullName: 'Nguyen Van Khach',
        email: 'khach.nguyen@example.com',
        phoneNumber: '0901234567',
        originDomain: 'https://portal.business.vn',
        nowSec,
      },
      secretConfig
    );

    expect(session.expiresAt).toBe(nowSec + WIDGET_SESSION_TTL_SECONDS);
    expect(session.ledgerScope).toBe(
      computeLedgerScope('usr-123', 'pk-alpha', secretConfig.activeSecret)
    );

    const verified = await verifyWidgetSessionToken(token, {
      tenantCode: 'pk-alpha',
      nowSec: nowSec + 60,
      secretConfig,
    });
    expect(verified).toEqual({ ok: true, session });

    const pub = toPublicWidgetSession(session);
    expect(pub).toEqual({
      tenantCode: 'pk-alpha',
      userId: 'usr-123',
      externalMemberId: 'MEM-998877',
      fullName: 'Nguyen Van Khach',
      email: 'khach.nguyen@example.com',
      phoneNumber: '0901234567',
      originDomain: 'https://portal.business.vn',
      expiresAt: nowSec + WIDGET_SESSION_TTL_SECONDS,
    });
    expect('sessionId' in pub).toBe(false);
  });

  it('rejects nt_customer_session_meta tokens, tenant mismatch, expiry, and revoked sessions', async () => {
    const customerRes = NextResponse.json({ ok: true });
    await upsertCustomerTenantSession(customerRes, {
      tenantCode: 'pk-alpha',
      userId: 'usr-123',
      verifiedEmail: 'khach@example.com',
      accessToken: 'real-access-token',
      secretConfig,
    });
    const rawCustomerCookie =
      customerRes.headers
        .getSetCookie()
        .find((c) => c.startsWith(`${CUSTOMER_COOKIE_NAMES.sessionMeta}=`))
        ?.split(';')[0]
        ?.split('=')[1] ?? '';

    expect(
      await verifyWidgetSessionToken(decodeURIComponent(rawCustomerCookie), {
        tenantCode: 'pk-alpha',
        nowSec,
        secretConfig,
      })
    ).toEqual({ ok: false, reason: 'invalid' });

    const { token, session } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-123',
        externalMemberId: 'MEM-998877',
        fullName: 'Nguyen Van Khach',
        email: '',
        phoneNumber: '0901234567',
        originDomain: 'https://portal.business.vn',
        nowSec,
      },
      secretConfig
    );

    expect(
      await verifyWidgetSessionToken(token, {
        tenantCode: 'pk-beta',
        nowSec,
        secretConfig,
      })
    ).toEqual({ ok: false, reason: 'tenant_mismatch' });

    expect(
      await verifyWidgetSessionToken(token, {
        tenantCode: 'pk-alpha',
        nowSec: nowSec + WIDGET_SESSION_TTL_SECONDS,
        secretConfig,
      })
    ).toEqual({ ok: false, reason: 'expired' });

    revokeWidgetSession(session.sessionId, session.expiresAt, nowSec * 1000);
    expect(
      await verifyWidgetSessionToken(token, {
        tenantCode: 'pk-alpha',
        nowSec: nowSec + 10,
        secretConfig,
      })
    ).toEqual({ ok: false, reason: 'revoked' });
  });

  it('serializes nt_widget_session cookie with HttpOnly, Path=/, SameSite=None, Secure, Partitioned, Max-Age=1800', async () => {
    const response = NextResponse.json({ ok: true });
    const { token } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-123',
        externalMemberId: 'MEM-998877',
        fullName: 'Nguyen Van Khach',
        email: 'khach@example.com',
        phoneNumber: '',
        originDomain: 'https://portal.business.vn',
        nowSec,
      },
      secretConfig
    );

    setWidgetSessionCookie(response, token);

    const setCookies = response.headers.getSetCookie();
    expect(setCookies).toHaveLength(1);
    const cookieHeader = setCookies[0] ?? '';
    expect(cookieHeader.startsWith(`${WIDGET_SESSION_COOKIE_NAME}=`)).toBe(true);
    expect(cookieHeader).toContain('HttpOnly');
    expect(cookieHeader).toContain('Path=/');
    expect(cookieHeader.toLowerCase()).toContain('samesite=none');
    expect(cookieHeader).toContain('Secure');
    expect(cookieHeader).toContain('Partitioned');
    expect(cookieHeader).toContain('Max-Age=1800');
  });

  it('projects WidgetSessionPayload into CustomerSessionPublic for email-only and phone-only Widget assertions', async () => {
    const { session: emailOnlySession } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-1',
        externalMemberId: 'MEM-1',
        fullName: 'Nguyễn Văn Khách',
        email: 'khach@example.com',
        phoneNumber: '',
        originDomain: 'https://portal.business.vn',
        nowSec,
      },
      secretConfig
    );

    expect(toPublicWidgetCustomerSession(emailOnlySession)).toEqual({
      tenantCode: 'pk-alpha',
      ledgerScope: emailOnlySession.ledgerScope,
      verifiedEmail: 'khach@example.com',
      assertedFullName: 'Nguyễn Văn Khách',
      source: 'widget',
      issuedAt: new Date(nowSec * 1000).toISOString(),
      expiresAt: new Date((nowSec + WIDGET_SESSION_TTL_SECONDS) * 1000).toISOString(),
    });

    const { session: phoneOnlySession } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-2',
        externalMemberId: 'MEM-2',
        fullName: 'Trần Thị B',
        email: '',
        phoneNumber: '0901234567',
        originDomain: 'https://portal.business.vn',
        nowSec,
      },
      secretConfig
    );

    expect(toPublicWidgetCustomerSession(phoneOnlySession)).toEqual({
      tenantCode: 'pk-alpha',
      ledgerScope: phoneOnlySession.ledgerScope,
      verifiedEmail: '',
      claimedPhone: '0901234567',
      assertedFullName: 'Trần Thị B',
      source: 'widget',
      issuedAt: new Date(nowSec * 1000).toISOString(),
      expiresAt: new Date((nowSec + WIDGET_SESSION_TTL_SECONDS) * 1000).toISOString(),
    });
  });

  it('resolves Widget session cookie-first, header-when-absent, and rejects revoked tokens', async () => {
    const currentNowSec = Math.floor(Date.now() / 1000);
    const { token, session } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-123',
        externalMemberId: 'MEM-1',
        fullName: 'Nguyen Van Khach',
        email: 'khach@example.com',
        phoneNumber: '0901234567',
        originDomain: 'https://portal.business.vn',
        nowSec: currentNowSec,
      },
      secretConfig
    );

    // Absent when neither cookie nor header exists
    const absent = await resolveServerWidgetSessionForTenant(
      new Request('https://nextturn.example/api/auth/customer/session?tenantCode=pk-alpha'),
      'pk-alpha',
      { secretConfig }
    );
    expect(absent).toEqual({ status: 'absent' });

    // Memory mode via header when cookie absent
    const memoryResult = await resolveServerWidgetSessionForTenant(
      new Request('https://nextturn.example/api/auth/customer/session?tenantCode=pk-alpha', {
        headers: { [WIDGET_SESSION_HEADER_NAME]: token },
      }),
      'pk-alpha',
      { secretConfig }
    );
    expect(memoryResult).toEqual({
      status: 'authenticated',
      session,
      transport: 'memory',
    });

    // Cookie takes strict precedence: invalid cookie must not fall back to valid header
    mockCookieGet.mockImplementation((name: string) =>
      name === WIDGET_SESSION_COOKIE_NAME ? { name, value: 'tampered.cookie.token' } : undefined
    );
    const cookiePrecedenceResult = await resolveServerWidgetSessionForTenant(
      new Request('https://nextturn.example/api/auth/customer/session?tenantCode=pk-alpha', {
        headers: { [WIDGET_SESSION_HEADER_NAME]: token },
      }),
      'pk-alpha',
      { secretConfig }
    );
    expect(cookiePrecedenceResult).toEqual({ status: 'invalid', transport: 'cookie' });

    // Revoked token returns revoked
    mockCookieGet.mockReset();
    revokeWidgetSession(session.sessionId, session.expiresAt, currentNowSec * 1000);
    const revokedResult = await resolveServerWidgetSessionForTenant(
      new Request('https://nextturn.example/api/auth/customer/session?tenantCode=pk-alpha', {
        headers: { [WIDGET_SESSION_HEADER_NAME]: token },
      }),
      'pk-alpha',
      { secretConfig }
    );
    expect(revokedResult).toEqual({ status: 'revoked', transport: 'memory' });
  });

  it('treats cross-Tenant nt_widget_session cookies as absent for other Tenants while keeping explicit header tenant_mismatch invalid', async () => {
    const currentNowSec = Math.floor(Date.now() / 1000);
    const { token: alphaToken } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-alpha',
        externalMemberId: 'MEM-A',
        fullName: 'Khach Alpha',
        email: 'alpha@example.com',
        phoneNumber: '',
        originDomain: 'https://portal.business.vn',
        nowSec: currentNowSec,
      },
      secretConfig
    );
    const { token: betaToken, session: betaSession } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-beta',
        userId: 'usr-beta',
        externalMemberId: 'MEM-B',
        fullName: 'Khach Beta',
        email: 'beta@example.com',
        phoneNumber: '',
        originDomain: 'https://beta.business.vn',
        nowSec: currentNowSec,
      },
      secretConfig
    );

    // Tenant A cookie on Tenant B route without header -> absent
    mockCookieGet.mockImplementation((name: string) =>
      name === WIDGET_SESSION_COOKIE_NAME ? { name, value: alphaToken } : undefined
    );
    const crossTenantNoHeader = await resolveServerWidgetSessionForTenant(
      new Request('https://nextturn.example/api/auth/customer/session?tenantCode=pk-beta'),
      'pk-beta',
      { secretConfig }
    );
    expect(crossTenantNoHeader).toEqual({ status: 'absent' });

    // Tenant A cookie on Tenant B route WITH Tenant B header -> resolves Tenant B header
    const crossTenantWithBetaHeader = await resolveServerWidgetSessionForTenant(
      new Request('https://nextturn.example/api/auth/customer/session?tenantCode=pk-beta', {
        headers: { [WIDGET_SESSION_HEADER_NAME]: betaToken },
      }),
      'pk-beta',
      { secretConfig }
    );
    expect(crossTenantWithBetaHeader).toEqual({
      status: 'authenticated',
      session: betaSession,
      transport: 'memory',
    });

    // Explicit Tenant A header on Tenant B route -> invalid (memory)
    mockCookieGet.mockReset();
    const explicitHeaderMismatch = await resolveServerWidgetSessionForTenant(
      new Request('https://nextturn.example/api/auth/customer/session?tenantCode=pk-beta', {
        headers: { [WIDGET_SESSION_HEADER_NAME]: alphaToken },
      }),
      'pk-beta',
      { secretConfig }
    );
    expect(explicitHeaderMismatch).toEqual({ status: 'invalid', transport: 'memory' });
  });

  it('treats an expired cross-Tenant cookie as tenant_mismatch so Tenant B header fallback succeeds', async () => {
    const currentNowSec = Math.floor(Date.now() / 1000);
    const expiredIssuedAt = currentNowSec - WIDGET_SESSION_TTL_SECONDS - 60;

    const { token: expiredAlphaToken } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-alpha',
        externalMemberId: 'MEM-A',
        fullName: 'Khach Alpha',
        email: 'alpha@example.com',
        phoneNumber: '',
        originDomain: 'https://portal.business.vn',
        nowSec: expiredIssuedAt,
      },
      secretConfig
    );
    const { token: validAlphaToken } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-alpha',
        externalMemberId: 'MEM-A',
        fullName: 'Khach Alpha',
        email: 'alpha@example.com',
        phoneNumber: '',
        originDomain: 'https://portal.business.vn',
        nowSec: currentNowSec,
      },
      secretConfig
    );
    const { token: betaToken, session: betaSession } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-beta',
        userId: 'usr-beta',
        externalMemberId: 'MEM-B',
        fullName: 'Khach Beta',
        email: 'beta@example.com',
        phoneNumber: '',
        originDomain: 'https://beta.business.vn',
        nowSec: currentNowSec,
      },
      secretConfig
    );

    expect(
      await verifyWidgetSessionToken(expiredAlphaToken, {
        tenantCode: 'pk-beta',
        nowSec: currentNowSec,
        secretConfig,
      })
    ).toEqual({ ok: false, reason: 'tenant_mismatch' });

    expect(
      await verifyWidgetSessionToken(expiredAlphaToken, {
        tenantCode: 'pk-alpha',
        nowSec: currentNowSec,
        secretConfig,
      })
    ).toEqual({ ok: false, reason: 'expired' });

    mockCookieGet.mockImplementation((name: string) =>
      name === WIDGET_SESSION_COOKIE_NAME ? { name, value: expiredAlphaToken } : undefined
    );

    const betaFallback = await resolveServerWidgetSessionForTenant(
      new Request('https://nextturn.example/api/widget/pk-beta/session', {
        headers: { [WIDGET_SESSION_HEADER_NAME]: betaToken },
      }),
      'pk-beta',
      { secretConfig, nowSec: currentNowSec }
    );
    expect(betaFallback).toEqual({
      status: 'authenticated',
      session: betaSession,
      transport: 'memory',
    });

    // Same-Tenant expired cookie must still block header fallback
    const sameTenantExpired = await resolveServerWidgetSessionForTenant(
      new Request('https://nextturn.example/api/widget/pk-alpha/session', {
        headers: { [WIDGET_SESSION_HEADER_NAME]: validAlphaToken },
      }),
      'pk-alpha',
      { secretConfig, nowSec: currentNowSec }
    );
    expect(sameTenantExpired).toEqual({ status: 'expired', transport: 'cookie' });
  });

  it('expires revoked sessions after expiresAtSec and evicts oldest entries beyond 20,000', () => {
    const t0Sec = 1_800_000_000;
    const t0Ms = t0Sec * 1000;

    revokeWidgetSession('sess-short', t0Sec + 30, t0Ms);
    expect(isWidgetSessionRevoked('sess-short', t0Ms + 29_999)).toBe(true);
    expect(isWidgetSessionRevoked('sess-short', t0Ms + 30_000)).toBe(false);

    resetWidgetRevokedSessionStore();

    for (let i = 0; i < 20_000; i += 1) {
      revokeWidgetSession(`sess-${i}`, t0Sec + 1800, t0Ms);
    }

    revokeWidgetSession('sess-20000', t0Sec + 1800, t0Ms);
    expect(isWidgetSessionRevoked('sess-0', t0Ms + 1_000)).toBe(false);
    expect(isWidgetSessionRevoked('sess-19999', t0Ms + 1_000)).toBe(true);
    expect(isWidgetSessionRevoked('sess-20000', t0Ms + 1_000)).toBe(true);
  });
});
