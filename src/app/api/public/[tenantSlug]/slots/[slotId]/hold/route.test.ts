/** @jest-environment node */

import { NextResponse } from 'next/server';

import {
  getBookingContactCookieName,
  resetConsumedBookingContactStore,
  signBookingContactAssertion,
  verifyBookingContactAssertion,
} from '@/lib/auth/booking-contact-assertion';
import { CUSTOMER_COOKIE_NAMES, upsertCustomerTenantSession } from '@/lib/auth/customer-session';
import { resetDefaultRateLimitStore } from '@/lib/bff/rate-limit';
import { parseCustomerSessionSecret } from '@/lib/env';
import {
  resetWidgetRevokedSessionStore,
  revokeWidgetSession,
  signWidgetSessionToken,
  WIDGET_SESSION_COOKIE_NAME,
  WIDGET_SESSION_HEADER_NAME,
} from '@/lib/widget/widget-session';

import { POST } from './route';

const mockCookieGet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

const SECRET_V1 = 'v1:11111111111111111111111111111111';
const BACKEND_ORIGIN = 'http://backend.internal:8080';

function routeContext(
  tenantSlug: string,
  slotId: string
): { params: Promise<{ tenantSlug: string; slotId: string }> } {
  return { params: Promise.resolve({ tenantSlug, slotId }) };
}

function makeHoldRequest(
  headers: Readonly<Record<string, string>> = {},
  body: unknown = {}
): Request {
  return new Request('http://localhost:3000/api/public/pk-alpha/slots/slot-1/hold', {
    method: 'POST',
    headers: {
      origin: 'http://localhost:3000',
      'sec-fetch-site': 'same-origin',
      'content-type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

function extractCookieValue(setCookieHeader: string): string {
  const firstSemi = setCookieHeader.indexOf(';');
  const eqIndex = setCookieHeader.indexOf('=');
  const rawValue =
    firstSemi >= 0
      ? setCookieHeader.slice(eqIndex + 1, firstSemi)
      : setCookieHeader.slice(eqIndex + 1);
  return decodeURIComponent(rawValue);
}

async function mockAuthenticatedSession(tenantCode = 'pk-alpha'): Promise<void> {
  const config = parseCustomerSessionSecret(SECRET_V1);
  const res = NextResponse.json({ ok: true });
  await upsertCustomerTenantSession(res, {
    tenantCode,
    userId: 'user-1',
    verifiedEmail: 'guest@example.vn',
    accessToken: 'eyJ.real.token',
    secretConfig: config,
  });
  const metaHeader = res.headers
    .getSetCookie()
    .find((item) => item.startsWith(`${CUSTOMER_COOKIE_NAMES.sessionMeta}=`));
  const metaValue = extractCookieValue(metaHeader ?? '');
  mockCookieGet.mockImplementation((name: string) =>
    name === CUSTOMER_COOKIE_NAMES.sessionMeta ? { name, value: metaValue } : undefined
  );
}

describe('POST /api/public/[tenantSlug]/slots/[slotId]/hold', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      NEXTTURN_BACKEND_URL: BACKEND_ORIGIN,
      CUSTOMER_SESSION_SECRET: SECRET_V1,
    };
    mockCookieGet.mockReset();
    resetDefaultRateLimitStore();
    resetConsumedBookingContactStore();
  });

  afterEach(() => {
    process.env = originalEnv;
    mockCookieGet.mockReset();
    resetDefaultRateLimitStore();
    resetConsumedBookingContactStore();
    jest.restoreAllMocks();
  });

  it('rejects CSRF violations and unauthenticated requests before calling backend hold', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const csrfRes = await POST(
      makeHoldRequest({ origin: 'https://evil.example' }),
      routeContext('pk-alpha', 'slot-1')
    );
    expect(csrfRes.status).toBe(403);

    const unauthRes = await POST(makeHoldRequest(), routeContext('pk-alpha', 'slot-1'));
    expect(unauthRes.status).toBe(401);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('holds the slot for an authenticated Tenant session and returns holdingExpiresAt', async () => {
    await mockAuthenticatedSession('pk-alpha');

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            slotId: 'slot-1',
            holdingToken: 'hold-tok-123',
            holdingExpiresAt: '2026-12-12 09:10:00',
            status: 'HOLDING',
            message: 'Khung giờ đã được giữ chỗ tạm thời trong 10 phút',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await POST(makeHoldRequest(), routeContext('pk-alpha', 'slot-1'));

    expect(response.status).toBe(200);
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe(`${BACKEND_ORIGIN}/api/v1/public/appointments/slots/slot-1/hold`);
    expect(new Headers(init?.headers).get('x-tenant-code')).toBe('pk-alpha');

    const body = await response.json();
    expect(body).toEqual({
      success: true,
      data: {
        slotId: 'slot-1',
        holdingToken: 'hold-tok-123',
        holdingExpiresAt: '2026-12-12 09:10:00',
        status: 'HOLDING',
        message: 'Khung giờ đã được giữ chỗ tạm thời trong 10 phút',
      },
    });
  });

  it('maps 409 APPT_002 and CAL_014 to Vietnamese conflict recovery copy', async () => {
    await mockAuthenticatedSession('pk-alpha');

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'CAL_014',
          message: 'Slot already holding (CAL_014)',
        }),
        { status: 409, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await POST(makeHoldRequest(), routeContext('pk-alpha', 'slot-1'));
    expect(response.status).toBe(409);
    const body = await response.json();
    expect(body.errorCode).toBe('CAL_014');
    expect(body.message).toContain('giữ chỗ bởi khách khác');
    expect(body.message).not.toContain('CAL_014');
  });

  it('accepts valid nt_booking_contact for delegated hold without consuming it and rejects delegated hold without assertion', async () => {
    await mockAuthenticatedSession('pk-alpha');
    const fetchSpy = jest.spyOn(global, 'fetch');

    const missingDelegatedRes = await POST(
      makeHoldRequest({}, { bookingMode: 'delegated' }),
      routeContext('pk-alpha', 'slot-1')
    );
    expect(missingDelegatedRes.status).toBe(401);
    expect(fetchSpy).not.toHaveBeenCalled();

    const config = parseCustomerSessionSecret(SECRET_V1);
    const signedAssertion = await signBookingContactAssertion(
      {
        tenantCode: 'pk-alpha',
        userId: 'recipient-user-1',
        verifiedEmail: 'ban@example.vn',
        secretConfig: config,
      },
      config
    );
    mockCookieGet.mockImplementation((name: string) =>
      name === getBookingContactCookieName('pk-alpha')
        ? { name, value: signedAssertion }
        : undefined
    );

    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            slotId: 'slot-1',
            holdingToken: 'hold-tok-delegated',
            holdingExpiresAt: '2026-12-12 09:10:00',
            status: 'HOLDING',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const delegatedRes = await POST(
      makeHoldRequest({}, { bookingMode: 'delegated' }),
      routeContext('pk-alpha', 'slot-1')
    );
    expect(delegatedRes.status).toBe(200);
    expect(delegatedRes.headers.getSetCookie()).toHaveLength(0);
    expect(
      (
        await verifyBookingContactAssertion(signedAssertion, {
          tenantCode: 'pk-alpha',
          secretConfig: config,
        })
      ).ok
    ).toBe(true);
  });

  it('accepts nt_widget_session cookie and X-NextTurn-Widget-Session for Slot Holding and rejects revoked Widget tokens', async () => {
    resetWidgetRevokedSessionStore();
    const config = parseCustomerSessionSecret(SECRET_V1);
    const { token, session } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-widget-1',
        externalMemberId: 'MEM-1',
        fullName: 'Nguyễn Văn Khách',
        email: 'khach@example.com',
        phoneNumber: '',
        originDomain: 'https://portal.business.vn',
      },
      config
    );

    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: {
              slotId: 'slot-1',
              holdingToken: 'hold-tok-widget',
              holdingExpiresAt: '2026-12-20 09:10:00',
              status: 'HOLDING',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
    );

    const headerRes = await POST(
      makeHoldRequest({ [WIDGET_SESSION_HEADER_NAME]: token }),
      routeContext('pk-alpha', 'slot-1')
    );
    expect(headerRes.status).toBe(200);
    expect(headerRes.headers.getSetCookie()).toHaveLength(0);

    mockCookieGet.mockImplementation((name: string) =>
      name === WIDGET_SESSION_COOKIE_NAME ? { name, value: token } : undefined
    );
    const cookieRes = await POST(makeHoldRequest(), routeContext('pk-alpha', 'slot-1'));
    expect(cookieRes.status).toBe(200);

    mockCookieGet.mockReset();
    revokeWidgetSession(session.sessionId, session.expiresAt);
    const revokedRes = await POST(
      makeHoldRequest({ [WIDGET_SESSION_HEADER_NAME]: token }),
      routeContext('pk-alpha', 'slot-1')
    );
    expect(revokedRes.status).toBe(401);
    expect(await revokedRes.json()).toMatchObject({
      success: false,
      errorCode: 'WIDGET_SESSION_EXPIRED',
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    resetWidgetRevokedSessionStore();
  });

  it('isolates cross-Tenant nt_widget_session cookies and lets expired Widget cookies fall through to web OTP sessions', async () => {
    resetWidgetRevokedSessionStore();
    const config = parseCustomerSessionSecret(SECRET_V1);

    const seedRes = NextResponse.json({ ok: true });
    await upsertCustomerTenantSession(seedRes, {
      tenantCode: 'pk-beta',
      userId: 'user-beta-1',
      verifiedEmail: 'beta@example.vn',
      accessToken: 'eyJ.beta.token',
      secretConfig: config,
    });
    const betaMetaHeader = seedRes.headers
      .getSetCookie()
      .find((item) => item.startsWith(`${CUSTOMER_COOKIE_NAMES.sessionMeta}=`));
    const betaMetaValue = extractCookieValue(betaMetaHeader ?? '');

    const { token: alphaWidgetToken } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-widget-a',
        externalMemberId: 'MEM-A',
        fullName: 'Khach Alpha',
        email: 'alpha@example.com',
        phoneNumber: '',
        originDomain: 'https://portal.business.vn',
      },
      config
    );

    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: {
              slotId: 'slot-1',
              holdingToken: 'hold-tok-beta',
              holdingExpiresAt: '2026-12-20 09:10:00',
              status: 'HOLDING',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
    );

    // Tenant A cookie with no Tenant B OTP -> 401 AUTH_008 (not WIDGET_SESSION_EXPIRED)
    mockCookieGet.mockImplementation((name: string) =>
      name === WIDGET_SESSION_COOKIE_NAME ? { name, value: alphaWidgetToken } : undefined
    );
    const crossTenantUnauthRes = await POST(makeHoldRequest(), routeContext('pk-beta', 'slot-1'));
    expect(crossTenantUnauthRes.status).toBe(401);
    expect(await crossTenantUnauthRes.json()).toMatchObject({ errorCode: 'AUTH_008' });

    // Tenant A cookie with Tenant B web OTP -> 200
    mockCookieGet.mockImplementation((name: string) => {
      if (name === WIDGET_SESSION_COOKIE_NAME) return { name, value: alphaWidgetToken };
      if (name === CUSTOMER_COOKIE_NAMES.sessionMeta) return { name, value: betaMetaValue };
      return undefined;
    });
    const crossTenantWebRes = await POST(makeHoldRequest(), routeContext('pk-beta', 'slot-1'));
    expect(crossTenantWebRes.status).toBe(200);

    // Expired/revoked same-Tenant widget cookie with valid web OTP -> 200
    const { token: expiredBetaToken, session: expiredBetaSession } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-beta',
        userId: 'usr-widget-b',
        externalMemberId: 'MEM-B',
        fullName: 'Khach Beta',
        email: 'widget@example.com',
        phoneNumber: '',
        originDomain: 'https://portal.business.vn',
        nowSec: 1_000,
      },
      config
    );
    revokeWidgetSession(expiredBetaSession.sessionId, expiredBetaSession.expiresAt);
    mockCookieGet.mockImplementation((name: string) => {
      if (name === WIDGET_SESSION_COOKIE_NAME) return { name, value: expiredBetaToken };
      if (name === CUSTOMER_COOKIE_NAMES.sessionMeta) return { name, value: betaMetaValue };
      return undefined;
    });
    const staleCookieWithOtpRes = await POST(makeHoldRequest(), routeContext('pk-beta', 'slot-1'));
    expect(staleCookieWithOtpRes.status).toBe(200);

    // Expired same-Tenant cookie with no web OTP -> 401 WIDGET_SESSION_EXPIRED
    mockCookieGet.mockImplementation((name: string) =>
      name === WIDGET_SESSION_COOKIE_NAME ? { name, value: expiredBetaToken } : undefined
    );
    const staleCookieNoOtpRes = await POST(makeHoldRequest(), routeContext('pk-beta', 'slot-1'));
    expect(staleCookieNoOtpRes.status).toBe(401);
    expect(await staleCookieNoOtpRes.json()).toMatchObject({ errorCode: 'WIDGET_SESSION_EXPIRED' });

    // Explicit header failure even with web OTP -> 401 WIDGET_SESSION_EXPIRED
    mockCookieGet.mockImplementation((name: string) =>
      name === CUSTOMER_COOKIE_NAMES.sessionMeta ? { name, value: betaMetaValue } : undefined
    );
    const expiredHeaderWithOtpRes = await POST(
      makeHoldRequest({ [WIDGET_SESSION_HEADER_NAME]: expiredBetaToken }),
      routeContext('pk-beta', 'slot-1')
    );
    expect(expiredHeaderWithOtpRes.status).toBe(401);
    expect(await expiredHeaderWithOtpRes.json()).toMatchObject({
      errorCode: 'WIDGET_SESSION_EXPIRED',
    });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    resetWidgetRevokedSessionStore();
  });
});
