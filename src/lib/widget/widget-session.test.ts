/** @jest-environment node */

import { NextResponse } from 'next/server';

import {
  CUSTOMER_COOKIE_NAMES,
  computeLedgerScope,
  upsertCustomerTenantSession,
} from '@/lib/auth/customer-session';
import { parseCustomerSessionSecret } from '@/lib/env';

import {
  resetWidgetRevokedSessionStore,
  revokeWidgetSession,
  setWidgetSessionCookie,
  signWidgetSessionToken,
  toPublicWidgetSession,
  verifyWidgetSessionToken,
  WIDGET_SESSION_COOKIE_NAME,
  WIDGET_SESSION_TTL_SECONDS,
} from './widget-session';

describe('widget-session', () => {
  const secretConfig = parseCustomerSessionSecret('v1:11111111111111111111111111111111');
  const nowSec = 1_796_470_000;

  beforeEach(() => {
    resetWidgetRevokedSessionStore();
  });

  afterEach(() => {
    resetWidgetRevokedSessionStore();
  });

  it('signs and verifies a 1800s domain-separated Widget session token and matching ledgerScope', () => {
    const { token, session } = signWidgetSessionToken(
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

    const verified = verifyWidgetSessionToken(token, {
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

  it('rejects nt_customer_session_meta tokens, tenant mismatch, expiry, and revoked sessions', () => {
    const customerRes = NextResponse.json({ ok: true });
    upsertCustomerTenantSession(customerRes, {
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
      verifyWidgetSessionToken(decodeURIComponent(rawCustomerCookie), {
        tenantCode: 'pk-alpha',
        nowSec,
        secretConfig,
      })
    ).toEqual({ ok: false, reason: 'invalid' });

    const { token, session } = signWidgetSessionToken(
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
      verifyWidgetSessionToken(token, {
        tenantCode: 'pk-beta',
        nowSec,
        secretConfig,
      })
    ).toEqual({ ok: false, reason: 'tenant_mismatch' });

    expect(
      verifyWidgetSessionToken(token, {
        tenantCode: 'pk-alpha',
        nowSec: nowSec + WIDGET_SESSION_TTL_SECONDS,
        secretConfig,
      })
    ).toEqual({ ok: false, reason: 'expired' });

    revokeWidgetSession(session.sessionId, session.expiresAt, nowSec * 1000);
    expect(
      verifyWidgetSessionToken(token, {
        tenantCode: 'pk-alpha',
        nowSec: nowSec + 10,
        secretConfig,
      })
    ).toEqual({ ok: false, reason: 'revoked' });
  });

  it('serializes nt_widget_session cookie with HttpOnly, Path=/, SameSite=None, Secure, Partitioned, Max-Age=1800', () => {
    const response = NextResponse.json({ ok: true });
    const { token } = signWidgetSessionToken(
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
});
