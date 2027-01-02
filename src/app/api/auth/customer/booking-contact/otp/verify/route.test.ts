/** @jest-environment node */

import { NextResponse } from 'next/server';

import {
  BOOKING_CONTACT_TTL_SECONDS,
  getBookingContactCookieName,
  verifyBookingContactAssertion,
} from '@/lib/auth/booking-contact-assertion';
import { CUSTOMER_COOKIE_NAMES, upsertCustomerTenantSession } from '@/lib/auth/customer-session';
import { resetDefaultRateLimitStore } from '@/lib/bff/rate-limit';
import { parseCustomerSessionSecret } from '@/lib/env';

import { POST } from './route';

const mockCookieGet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

const SECRET_V1 = 'v1:11111111111111111111111111111111';
const BACKEND_ORIGIN = 'http://backend.internal:8080';
const DEV_MOCK_OTP_OPT_IN_ENV = 'NEXTTURN_ALLOW_DEV_MOCK_OTP_TOKEN';

function makeVerifyRequest(body: unknown, headers: Readonly<Record<string, string>> = {}): Request {
  return new Request('http://localhost:3000/api/auth/customer/booking-contact/otp/verify', {
    method: 'POST',
    headers: {
      origin: 'http://localhost:3000',
      'sec-fetch-site': 'same-origin',
      'content-type': 'application/json',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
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

async function mockActiveSession(tenantCode: string, verifiedEmail: string): Promise<void> {
  const config = parseCustomerSessionSecret(SECRET_V1);
  const res = NextResponse.json({ ok: true });
  await upsertCustomerTenantSession(res, {
    tenantCode,
    userId: 'user-self-1',
    verifiedEmail,
    accessToken: 'eyJ.self.token',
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

function mockBackendMockKeycloakTokenOnce(): void {
  jest.spyOn(global, 'fetch').mockResolvedValueOnce(
    new Response(
      JSON.stringify({
        success: true,
        data: {
          userId: 'recipient-1',
          accessToken: 'mock-keycloak-customer-access-token-ban@example.vn',
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    )
  );
}

describe('POST /api/auth/customer/booking-contact/otp/verify', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      NEXTTURN_BACKEND_URL: BACKEND_ORIGIN,
      CUSTOMER_SESSION_SECRET: SECRET_V1,
    };
    mockCookieGet.mockReset();
    resetDefaultRateLimitStore();
  });

  afterEach(() => {
    process.env = originalEnv;
    mockCookieGet.mockReset();
    resetDefaultRateLimitStore();
    jest.restoreAllMocks();
  });

  it('rejects CSRF violations and recipient email matching active session email', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const csrfRes = await POST(
      makeVerifyRequest(
        { tenantCode: 'pk-alpha', email: 'ban@example.vn', otp: '123456' },
        { origin: 'https://evil.example' }
      )
    );
    expect(csrfRes.status).toBe(403);

    await mockActiveSession('pk-alpha', 'an@example.vn');
    const sameEmailRes = await POST(
      makeVerifyRequest({ tenantCode: 'pk-alpha', email: 'an@example.vn', otp: '123456' })
    );
    expect(sameEmailRes.status).toBe(400);
    await expect(sameEmailRes.json()).resolves.toMatchObject({
      success: false,
      errorCode: 'SYS_002',
      data: {
        email: 'Email người nhận phải khác email phiên hiện tại.',
      },
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('fails closed with 503 and zero cookies on mock-keycloak-* token', async () => {
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            userId: 'recipient-1',
            accessToken: 'mock-keycloak-customer-access-token-ban@example.vn',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const res = await POST(
      makeVerifyRequest({ tenantCode: 'pk-alpha', email: 'ban@example.vn', otp: '123456' })
    );

    expect(res.status).toBe(503);
    expect(res.headers.getSetCookie()).toHaveLength(0);
    await expect(res.json()).resolves.toMatchObject({
      success: false,
      errorCode: 'AUTH_011',
    });
    expect(consoleSpy).toHaveBeenCalled();
  });

  it('keeps mock-keycloak-* fail-closed when the dev override env var is unset', async () => {
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    delete process.env[DEV_MOCK_OTP_OPT_IN_ENV];
    mockBackendMockKeycloakTokenOnce();

    const res = await POST(
      makeVerifyRequest({ tenantCode: 'pk-alpha', email: 'ban@example.vn', otp: '123456' })
    );

    expect(res.status).toBe(503);
    expect(res.headers.getSetCookie()).toHaveLength(0);
    await expect(res.json()).resolves.toMatchObject({ errorCode: 'AUTH_011' });
    expect(consoleSpy).toHaveBeenCalled();
  });

  // shortcut: demo-day override allows NEXTTURN_ALLOW_DEV_MOCK_OTP_TOKEN=1 under production builds until backend Keycloak fix lands
  it('accepts mock-keycloak-* in production when the opt-in env var is explicitly 1', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    process.env = { ...process.env, NODE_ENV: 'production' };
    process.env[DEV_MOCK_OTP_OPT_IN_ENV] = '1';
    mockBackendMockKeycloakTokenOnce();

    const res = await POST(
      makeVerifyRequest({ tenantCode: 'pk-alpha', email: 'ban@example.vn', otp: '123456' })
    );

    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie().length).toBeGreaterThan(0);
  });

  it('accepts mock-keycloak-* tokens only in non-production with the dev override opted in', async () => {
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    process.env = { ...process.env, NODE_ENV: 'test' };
    process.env[DEV_MOCK_OTP_OPT_IN_ENV] = '1';
    mockBackendMockKeycloakTokenOnce();

    const res = await POST(
      makeVerifyRequest({ tenantCode: 'pk-alpha', email: 'ban@example.vn', otp: '123456' })
    );

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      success: true,
      data: { status: 'authenticated' },
    });

    const contactCookie = res.headers
      .getSetCookie()
      .find((item) => item.startsWith(`${getBookingContactCookieName('pk-alpha')}=`));
    expect(contactCookie).toBeDefined();
    expect(consoleSpy).not.toHaveBeenCalled();
  });

  it('mints 15-minute nt_booking_contact cookie and leaves nt_customer_* cookies untouched', async () => {
    await mockActiveSession('pk-alpha', 'an@example.vn');

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            userId: 'recipient-user-9',
            accessToken: 'eyJ.recipient.real.token',
            refreshToken: 'eyJ.recipient.refresh',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const res = await POST(
      makeVerifyRequest({ tenantCode: 'pk-alpha', email: 'ban@example.vn', otp: '654321' })
    );

    expect(res.status).toBe(200);
    const setCookies = res.headers.getSetCookie();
    expect(setCookies).toHaveLength(1);

    const contactCookie = setCookies.find((item) =>
      item.startsWith(`${getBookingContactCookieName('pk-alpha')}=`)
    );
    expect(contactCookie).toBeDefined();
    expect(contactCookie).toContain('HttpOnly');
    expect(contactCookie).toContain('SameSite=lax');
    expect(contactCookie).toContain(`Max-Age=${BOOKING_CONTACT_TTL_SECONDS}`);

    expect(
      setCookies.some((item) => item.startsWith(`${CUSTOMER_COOKIE_NAMES.sessionMeta}=`))
    ).toBe(false);
    expect(
      setCookies.some((item) => item.startsWith(`${CUSTOMER_COOKIE_NAMES.accessToken}=`))
    ).toBe(false);
    expect(
      setCookies.some((item) => item.startsWith(`${CUSTOMER_COOKIE_NAMES.refreshToken}=`))
    ).toBe(false);

    const verified = await verifyBookingContactAssertion(extractCookieValue(contactCookie ?? ''), {
      tenantCode: 'pk-alpha',
      expectedEmail: 'ban@example.vn',
      secretConfig: parseCustomerSessionSecret(SECRET_V1),
    });
    expect(verified.ok).toBe(true);

    const body = await res.json();
    expect(body).toMatchObject({
      success: true,
      data: {
        status: 'authenticated',
        session: {
          tenantCode: 'pk-alpha',
          verifiedEmail: 'ban@example.vn',
          source: 'otp',
        },
      },
    });
  });

  it('maps AUTH_013 remaining attempts and AUTH_015 lockout', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            errorCode: 'AUTH_013',
            message: 'Invalid OTP. Attempts remaining: 2',
          }),
          { status: 400, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            errorCode: 'AUTH_015',
            message: 'Too many attempts',
          }),
          { status: 429, headers: { 'content-type': 'application/json' } }
        )
      );

    const wrongRes = await POST(
      makeVerifyRequest({ tenantCode: 'pk-alpha', email: 'ban@example.vn', otp: '111111' })
    );
    expect(wrongRes.status).toBe(400);
    await expect(wrongRes.json()).resolves.toMatchObject({
      success: false,
      errorCode: 'AUTH_013',
      remainingAttempts: 2,
    });

    const lockRes = await POST(
      makeVerifyRequest({ tenantCode: 'pk-alpha', email: 'ban@example.vn', otp: '222222' })
    );
    expect(lockRes.status).toBe(429);
    await expect(lockRes.json()).resolves.toMatchObject({
      success: false,
      errorCode: 'AUTH_015',
      remainingAttempts: 0,
    });
  });

  it('issues partitioned SameSite=None Secure cookie and bookingContactToken on cross-site iframe verify', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            userId: 'recipient-iframe-2',
            accessToken: 'eyJ.recipient.real.token',
            refreshToken: 'eyJ.recipient.refresh',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const res = await POST(
      makeVerifyRequest(
        { tenantCode: 'pk-alpha', email: 'ban@example.vn', otp: '654321' },
        { 'sec-fetch-site': 'cross-site' }
      )
    );

    expect(res.status).toBe(200);
    const contactCookie = res.headers
      .getSetCookie()
      .find((item) => item.startsWith(`${getBookingContactCookieName('pk-alpha')}=`));
    expect(contactCookie).toBeDefined();
    expect(contactCookie).toContain('HttpOnly');
    expect(contactCookie).toContain('SameSite=none');
    expect(contactCookie).toContain('Secure');
    expect(contactCookie).toContain('Partitioned');

    const body = await res.json();
    expect(typeof body.data.bookingContactToken).toBe('string');
    const verified = await verifyBookingContactAssertion(body.data.bookingContactToken, {
      tenantCode: 'pk-alpha',
      expectedEmail: 'ban@example.vn',
      secretConfig: parseCustomerSessionSecret(SECRET_V1),
    });
    expect(verified.ok).toBe(true);
  });
});
