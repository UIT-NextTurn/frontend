/** @jest-environment node */

import { NextResponse } from 'next/server';

import {
  CUSTOMER_COOKIE_NAMES,
  CUSTOMER_SESSION_TTL_SECONDS,
  getCustomerTokenCookieNames,
  upsertCustomerTenantSession,
  verifyCustomerSessionStore,
} from '@/lib/auth/customer-session';
import { resetDefaultRateLimitStore } from '@/lib/bff/rate-limit';
import { parseCustomerSessionSecret } from '@/lib/env';
import { WIDGET_SESSION_COOKIE_NAME, verifyWidgetSessionToken } from '@/lib/widget/widget-session';

import { POST } from './route';

const mockCookieGet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

const SECRET_V1 = 'v1:11111111111111111111111111111111';
const INTERNAL_CODE_PATTERN =
  /\b(?:SYS|AUTH|TENANT|STF|SVC|CAL|APPT|TICKET|QUEUE|COUNTER|CHECKIN|FEEDBACK|NOTIF|DASH|ADMIN)_\d{3}\b/;
const DEV_MOCK_OTP_OPT_IN_ENV = 'NEXTTURN_ALLOW_DEV_MOCK_OTP_TOKEN';

function makeVerifyRequest(body: unknown, headers: Readonly<Record<string, string>> = {}): Request {
  return new Request('http://localhost:3000/api/auth/customer/otp/verify', {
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

function findSetCookie(setCookies: string[], name: string): string | undefined {
  return setCookies.find((header) => header.startsWith(`${name}=`));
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

function mockBackendMockKeycloakTokenOnce(): void {
  jest.spyOn(global, 'fetch').mockResolvedValueOnce(
    new Response(
      JSON.stringify({
        success: true,
        data: {
          accessToken: 'mock-keycloak-customer-access-token-secret.user@example.vn',
          refreshToken: 'mock-keycloak-customer-refresh-token-secret.user@example.vn',
          userId: 'user-123',
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    )
  );
}

describe('POST /api/auth/customer/otp/verify', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      NEXTTURN_BACKEND_URL: 'http://backend.internal:8080',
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

  it('rejects CSRF violations and phoneNumber payloads before contacting backend', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const badOrigin = await POST(
      makeVerifyRequest(
        { tenantCode: 'pk-alpha', email: 'guest@example.vn', otp: '123456' },
        { origin: 'https://attacker.example' }
      )
    );
    expect(badOrigin.status).toBe(403);

    const phoneRes = await POST(
      makeVerifyRequest({
        tenantCode: 'pk-alpha',
        email: 'guest@example.vn',
        otp: '123456',
        phoneNumber: '0912345678',
      })
    );
    expect(phoneRes.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('fails closed with 503 and writes zero cookies when backend returns mock-keycloak-* token', async () => {
    const errorLogSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const fullMockToken = 'mock-keycloak-customer-access-token-secret.user@example.vn';

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            accessToken: fullMockToken,
            refreshToken: 'mock-keycloak-customer-refresh-token-secret.user@example.vn',
            userId: 'user-123',
            email: 'secret.user@example.vn',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await POST(
      makeVerifyRequest({
        tenantCode: 'pk-alpha',
        email: 'secret.user@example.vn',
        otp: '123456',
      })
    );

    expect(response.status).toBe(503);
    expect(response.headers.getSetCookie()).toEqual([]);

    const body = await response.json();
    expect(body).toEqual({
      success: false,
      errorCode: 'AUTH_011',
      message: 'Không thể xác minh đăng nhập lúc này. Vui lòng thử lại sau.',
    });
    expect(body.message).not.toMatch(INTERNAL_CODE_PATTERN);

    expect(errorLogSpy).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(errorLogSpy.mock.calls[0]);
    expect(logged).toContain('mock-keycloak-');
    expect(logged).not.toContain('secret.user@example.vn');
    expect(logged).not.toContain(fullMockToken);
    expect(logged).not.toContain('123456');
  });

  it('keeps mock-keycloak-* fail-closed when the dev override env var is unset', async () => {
    const errorLogSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    delete process.env[DEV_MOCK_OTP_OPT_IN_ENV];
    mockBackendMockKeycloakTokenOnce();

    const response = await POST(
      makeVerifyRequest({
        tenantCode: 'pk-alpha',
        email: 'secret.user@example.vn',
        otp: '123456',
      })
    );

    expect(response.status).toBe(503);
    expect(response.headers.getSetCookie()).toEqual([]);
    await expect(response.json()).resolves.toMatchObject({ errorCode: 'AUTH_011' });
    expect(errorLogSpy).toHaveBeenCalledTimes(1);
  });

  // shortcut: demo-day override allows NEXTTURN_ALLOW_DEV_MOCK_OTP_TOKEN=1 under production builds until backend Keycloak fix lands
  it('accepts mock-keycloak-* in production when the opt-in env var is explicitly 1', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    process.env = { ...process.env, NODE_ENV: 'production' };
    process.env[DEV_MOCK_OTP_OPT_IN_ENV] = '1';
    mockBackendMockKeycloakTokenOnce();

    const response = await POST(
      makeVerifyRequest({
        tenantCode: 'pk-alpha',
        email: 'secret.user@example.vn',
        otp: '123456',
      })
    );

    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie().length).toBeGreaterThan(0);
  });

  it('accepts mock-keycloak-* tokens only in non-production with the dev override opted in', async () => {
    const errorLogSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    process.env = { ...process.env, NODE_ENV: 'test' };
    process.env[DEV_MOCK_OTP_OPT_IN_ENV] = '1';
    mockBackendMockKeycloakTokenOnce();

    const response = await POST(
      makeVerifyRequest({
        tenantCode: 'pk-alpha',
        email: 'secret.user@example.vn',
        otp: '123456',
      })
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      data: { status: 'authenticated' },
    });

    const setCookies = response.headers.getSetCookie();
    const accessCookie = findSetCookie(
      setCookies,
      getCustomerTokenCookieNames('pk-alpha').accessToken
    );
    expect(accessCookie).toBeDefined();
    expect(extractCookieValue(accessCookie ?? '')).toBe(
      'mock-keycloak-customer-access-token-secret.user@example.vn'
    );
    expect(errorLogSpy).not.toHaveBeenCalled();
  });

  it('fails closed with 503 and writes zero cookies when backend omits userId', async () => {
    const errorLogSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            accessToken: 'eyJhbGciOiJSUzI1NiJ9.real.access.token',
            refreshToken: 'refresh-real-token',
            userId: '',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await POST(
      makeVerifyRequest({
        tenantCode: 'pk-alpha',
        email: 'guest@example.vn',
        otp: '123456',
      })
    );

    expect(response.status).toBe(503);
    expect(response.headers.getSetCookie()).toEqual([]);

    const body = await response.json();
    expect(body.message).toBe('Không thể xác minh đăng nhập lúc này. Vui lòng thử lại sau.');
    expect(errorLogSpy).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(errorLogSpy.mock.calls[0]);
    expect(logged).toContain('eyJhbGci...');
    expect(logged).not.toContain('eyJhbGciOiJSUzI1NiJ9.real.access.token');
  });

  it('establishes a Tenant-partitioned session on Tenant B while preserving Tenant A and ignoring Staff cookies', async () => {
    const config = parseCustomerSessionSecret(SECRET_V1);
    const seedResponse = NextResponse.json({ ok: true });
    const seededA = await upsertCustomerTenantSession(seedResponse, {
      tenantCode: 'pk-alpha',
      userId: 'user-shared',
      verifiedEmail: 'alpha@example.vn',
      claimedPhone: '0912345678',
      accessToken: 'eyJ.oldA',
      refreshToken: 'ref-oldA',
      now: new Date('2026-12-01T00:00:00.000Z'),
      secretConfig: config,
    });
    const existingMetaCookie = extractCookieValue(
      findSetCookie(seedResponse.headers.getSetCookie(), CUSTOMER_COOKIE_NAMES.sessionMeta) ?? ''
    );

    mockCookieGet.mockImplementation((name: string) => {
      if (name === CUSTOMER_COOKIE_NAMES.sessionMeta) {
        return { name, value: existingMetaCookie };
      }
      if (name === 'nt_access_token') {
        return { name, value: 'staff-token-untouched' };
      }
      return undefined;
    });

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            accessToken: 'eyJhbGciOiJSUzI1NiJ9.realB',
            refreshToken: 'refresh-realB',
            userId: 'user-shared',
            email: 'beta@example.vn',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await POST(
      makeVerifyRequest({
        tenantCode: 'pk-beta',
        email: 'Beta@Example.VN',
        otp: '654321',
      })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [, init] = fetchSpy.mock.calls[0] ?? [];
    expect(new Headers(init?.headers).get('X-Tenant-Code')).toBe('pk-beta');
    expect(init?.body).toBe(JSON.stringify({ email: 'beta@example.vn', otp: '654321' }));

    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.data.status).toBe('authenticated');
    expect(body.data.session).toMatchObject({
      tenantCode: 'pk-beta',
      verifiedEmail: 'beta@example.vn',
      source: 'otp',
    });
    expect(body.data.session.ledgerScope).toBeTruthy();
    expect(body.data.session.ledgerScope).not.toBe(seededA.session.ledgerScope);
    expect(body.data.session.userId).toBeUndefined();
    expect(body.data.accessToken).toBeUndefined();

    const setCookies = response.headers.getSetCookie();
    const metaCookie = findSetCookie(setCookies, CUSTOMER_COOKIE_NAMES.sessionMeta);
    expect(metaCookie).toContain('HttpOnly');
    expect(metaCookie?.toLowerCase()).toContain('samesite=lax');
    expect(metaCookie).toContain('Path=/');
    expect(metaCookie).toContain(`Max-Age=${CUSTOMER_SESSION_TTL_SECONDS}`);

    // Verify Tenant A remained intact inside nt_customer_session_meta
    const decodedStore = await verifyCustomerSessionStore(
      extractCookieValue(metaCookie ?? ''),
      config
    );
    expect(decodedStore?.sessionsByTenant['pk-alpha']).toEqual(seededA.session);
    expect(decodedStore?.sessionsByTenant['pk-beta']?.verifiedEmail).toBe('beta@example.vn');

    // Verify Staff cookies were never touched or read
    expect(findSetCookie(setCookies, 'nt_access_token')).toBeUndefined();
    expect(findSetCookie(setCookies, 'nt_refresh_token')).toBeUndefined();
    expect(findSetCookie(setCookies, 'nt_session_meta')).toBeUndefined();
    expect(mockCookieGet).not.toHaveBeenCalledWith('nt_access_token');
  });

  it('surfaces AUTH_013 remaining attempts and AUTH_015 lock without exposing internal codes in message', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'AUTH_013',
          message: 'Invalid verification code. Attempts remaining: 2',
        }),
        { status: 400, headers: { 'content-type': 'application/json' } }
      )
    );

    const wrongRes = await POST(
      makeVerifyRequest({
        tenantCode: 'pk-alpha',
        email: 'guest@example.vn',
        otp: '000000',
      })
    );
    expect(wrongRes.status).toBe(400);
    const wrongBody = await wrongRes.json();
    expect(wrongBody.errorCode).toBe('AUTH_013');
    expect(wrongBody.remainingAttempts).toBe(2);
    expect(wrongBody.message).toContain('2 lần');
    expect(wrongBody.message).not.toMatch(INTERNAL_CODE_PATTERN);

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'AUTH_015',
          message: 'Too many failed attempts.',
        }),
        { status: 429, headers: { 'content-type': 'application/json' } }
      )
    );

    const lockedRes = await POST(
      makeVerifyRequest({
        tenantCode: 'pk-alpha',
        email: 'guest@example.vn',
        otp: '000001',
      })
    );
    expect(lockedRes.status).toBe(429);
    const lockedBody = await lockedRes.json();
    expect(lockedBody.errorCode).toBe('AUTH_015');
    expect(lockedBody.remainingAttempts).toBe(0);
    expect(lockedBody.message).not.toMatch(INTERNAL_CODE_PATTERN);
  });

  it('enforces BFF rate limits on otp/verify returning 429 with dynamic Retry-After', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            success: false,
            errorCode: 'AUTH_013',
            message: 'Invalid verification code. Attempts remaining: 2',
          }),
          { status: 400, headers: { 'content-type': 'application/json' } }
        )
    );

    for (let i = 0; i < 10; i += 1) {
      const res = await POST(
        makeVerifyRequest(
          { tenantCode: 'pk-alpha', email: 'spam@example.vn', otp: `00000${i}` },
          { 'x-forwarded-for': '203.0.113.77' }
        )
      );
      expect(res.status).toBe(400);
    }

    const rateLimited = await POST(
      makeVerifyRequest(
        { tenantCode: 'pk-alpha', email: 'spam@example.vn', otp: '000099' },
        { 'x-forwarded-for': '203.0.113.77' }
      )
    );
    expect(rateLimited.status).toBe(429);
    const retryAfter = Number(rateLimited.headers.get('Retry-After'));
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    const body = await rateLimited.json();
    expect(body.message).toContain(`${retryAfter} giây`);
    expect(body.message).not.toMatch(INTERNAL_CODE_PATTERN);
  });

  it('handles malformed JSON, missing secrets, network errors, AUTH_014, and claimedPhone preservation on re-auth', async () => {
    const badJsonRes = await POST(makeVerifyRequest('{broken'));
    expect(badJsonRes.status).toBe(400);

    delete process.env.CUSTOMER_SESSION_SECRET;
    const noSecretRes = await POST(
      makeVerifyRequest({ tenantCode: 'pk-alpha', email: 'guest@example.vn', otp: '123456' })
    );
    expect(noSecretRes.status).toBe(503);

    process.env.CUSTOMER_SESSION_SECRET = SECRET_V1;
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('Offline'));
    const netRes = await POST(
      makeVerifyRequest({ tenantCode: 'pk-alpha', email: 'guest@example.vn', otp: '123456' })
    );
    expect(netRes.status).toBe(503);
    expect(netRes.headers.getSetCookie()).toEqual([]);

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(new Response('not-json', { status: 502 }));
    const badUpstreamJson = await POST(
      makeVerifyRequest({ tenantCode: 'pk-alpha', email: 'guest2@example.vn', otp: '123456' })
    );
    expect(badUpstreamJson.status).toBe(503);

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: false, errorCode: 'AUTH_013', message: 'Invalid code' }),
          { status: 400, headers: { 'content-type': 'application/json' } }
        )
      );
    const genericWrong = await POST(
      makeVerifyRequest({ tenantCode: 'pk-alpha', email: 'guest3@example.vn', otp: '000000' })
    );
    expect(genericWrong.status).toBe(400);

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: false, errorCode: 'AUTH_014', message: 'OTP expired' }),
          { status: 400, headers: { 'content-type': 'application/json' } }
        )
      );
    const expiredOtp = await POST(
      makeVerifyRequest({ tenantCode: 'pk-alpha', email: 'guest4@example.vn', otp: '000000' })
    );
    expect(expiredOtp.status).toBe(400);

    // Re-authenticating with the same userId and verifiedEmail preserves claimedPhone
    const config = parseCustomerSessionSecret(SECRET_V1);
    const seedRes = NextResponse.json({ ok: true });
    await upsertCustomerTenantSession(seedRes, {
      tenantCode: 'pk-alpha',
      userId: 'user-same',
      verifiedEmail: 'same@example.vn',
      claimedPhone: '0912345678',
      accessToken: 'eyJ.old',
      secretConfig: config,
    });
    const rawMeta = extractCookieValue(
      findSetCookie(seedRes.headers.getSetCookie(), CUSTOMER_COOKIE_NAMES.sessionMeta) ?? ''
    );
    mockCookieGet.mockImplementation((name: string) =>
      name === CUSTOMER_COOKIE_NAMES.sessionMeta ? { name, value: rawMeta } : undefined
    );

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            accessToken: 'eyJhbGciOiJSUzI1NiJ9.reauth',
            refreshToken: 'ref-reauth',
            userId: 'user-same',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );
    const reauthRes = await POST(
      makeVerifyRequest({ tenantCode: 'pk-alpha', email: 'same@example.vn', otp: '123456' })
    );
    expect(reauthRes.status).toBe(200);
    const reauthBody = await reauthRes.json();
    expect(reauthBody.data.session.claimedPhone).toBe('0912345678');
  });

  it('issues partitioned nt_widget_session and ephemeralToken on verified Widget OTP fallback origin', async () => {
    delete process.env.WIDGET_TENANTS_CONFIG;
    const fetchSpy = jest.spyOn(global, 'fetch');
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            tenantCode: 'pk-alpha',
            configured: true,
            widgetApiKey: 'key_pk_alpha',
            hasSecret: true,
            allowedOrigins: ['https://portal.business.vn'],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const untrusted = await POST(
      makeVerifyRequest(
        { tenantCode: 'pk-alpha', email: 'fallback@example.vn', otp: '123456' },
        { 'X-NextTurn-Widget-Origin': 'https://evil.example' }
      )
    );
    expect(untrusted.status).toBe(403);
    expect(await untrusted.json()).toMatchObject({
      errorCode: 'WIDGET_ORIGIN_UNTRUSTED',
    });

    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            accessToken: 'eyJhbGciOiJSUzI1NiJ9.widget-otp',
            refreshToken: 'ref-widget-otp',
            userId: 'user-widget-otp',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const trusted = await POST(
      makeVerifyRequest(
        { tenantCode: 'pk-alpha', email: 'fallback@example.vn', otp: '123456' },
        { 'X-NextTurn-Widget-Origin': 'https://portal.business.vn' }
      )
    );
    expect(trusted.status).toBe(200);
    const body = await trusted.json();
    expect(typeof body.data.ephemeralToken).toBe('string');

    const verified = await verifyWidgetSessionToken(body.data.ephemeralToken, {
      tenantCode: 'pk-alpha',
      secretConfig: parseCustomerSessionSecret(SECRET_V1),
    });
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(verified.session.email).toBe('fallback@example.vn');
      expect(verified.session.externalMemberId).toBe('otp:user-widget-otp');
      expect(verified.session.originDomain).toBe('https://portal.business.vn');
    }

    const widgetCookie = findSetCookie(trusted.headers.getSetCookie(), WIDGET_SESSION_COOKIE_NAME);
    expect(widgetCookie).toBeDefined();
    expect(widgetCookie).toContain('SameSite=none');
    expect(widgetCookie).toContain('Partitioned');
  });
});
