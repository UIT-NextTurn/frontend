/** @jest-environment node */

import { NextResponse } from 'next/server';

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

function makeSendRequest(body: unknown, headers: Readonly<Record<string, string>> = {}): Request {
  return new Request('http://localhost:3000/api/auth/customer/booking-contact/otp/send', {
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

describe('POST /api/auth/customer/booking-contact/otp/send', () => {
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

  it('rejects CSRF violations and non-email payloads', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const csrfRes = await POST(
      makeSendRequest(
        { tenantCode: 'pk-alpha', email: 'ban@example.vn' },
        { origin: 'https://evil.example' }
      )
    );
    expect(csrfRes.status).toBe(403);

    const phoneRes = await POST(
      makeSendRequest({ tenantCode: 'pk-alpha', email: 'ban@example.vn', phone: '0901234567' })
    );
    expect(phoneRes.status).toBe(400);
    await expect(phoneRes.json()).resolves.toMatchObject({
      success: false,
      errorCode: 'SYS_002',
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rejects recipient email identical to the active Tenant session email', async () => {
    await mockActiveSession('pk-alpha', 'an@example.vn');
    const fetchSpy = jest.spyOn(global, 'fetch');

    const res = await POST(makeSendRequest({ tenantCode: 'pk-alpha', email: 'AN@example.vn' }));

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({
      success: false,
      errorCode: 'SYS_002',
      data: {
        email: 'Email người nhận phải khác email phiên hiện tại.',
      },
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('sends recipient OTP, strips existingUser, and writes zero cookies', async () => {
    await mockActiveSession('pk-alpha', 'an@example.vn');

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            email: 'ban@example.vn',
            expiresInSeconds: 300,
            resendCooldownSeconds: 60,
            existingUser: true,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const res = await POST(makeSendRequest({ tenantCode: 'pk-alpha', email: 'ban@example.vn' }));

    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie()).toHaveLength(0);
    expect(fetchSpy).toHaveBeenCalledWith(
      `${BACKEND_ORIGIN}/api/v1/auth/customer/otp/send`,
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'X-Tenant-Code': 'pk-alpha' }),
        body: JSON.stringify({ email: 'ban@example.vn' }),
      })
    );

    const body = await res.json();
    expect(body).toEqual({
      success: true,
      data: {
        email: 'ban@example.vn',
        expiresInSeconds: 300,
        resendCooldownSeconds: 60,
      },
    });
    expect(body.data).not.toHaveProperty('existingUser');
  });

  it('maps AUTH_017 cooldown and enforces rate limits', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'AUTH_017',
          message: 'Please wait 45 seconds',
        }),
        { status: 429, headers: { 'content-type': 'application/json' } }
      )
    );

    const res = await POST(makeSendRequest({ tenantCode: 'pk-alpha', email: 'ban@example.vn' }));
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('45');
    const body = await res.json();
    expect(body.retryAfterSeconds).toBe(45);

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'AUTH_017',
          message: 'Vui lòng chờ 33 giây trước khi gửi lại.',
        }),
        { status: 429, headers: { 'content-type': 'application/json' } }
      )
    );

    const vnRes = await POST(makeSendRequest({ tenantCode: 'pk-alpha', email: 'ban2@example.vn' }));
    expect(vnRes.status).toBe(429);
    expect(vnRes.headers.get('Retry-After')).toBe('33');
    const vnBody = await vnRes.json();
    expect(vnBody.retryAfterSeconds).toBe(33);

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'AUTH_017',
          message: 'Cooldown active',
          data: { cooldownSeconds: 50 },
        }),
        { status: 429, headers: { 'content-type': 'application/json' } }
      )
    );

    const structuredRes = await POST(
      makeSendRequest({ tenantCode: 'pk-alpha', email: 'ban3@example.vn' })
    );
    expect(structuredRes.status).toBe(429);
    expect(structuredRes.headers.get('Retry-After')).toBe('50');
    const structuredBody = await structuredRes.json();
    expect(structuredBody.retryAfterSeconds).toBe(50);

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'AUTH_017',
          message: 'Cooldown',
        }),
        { status: 429, headers: { 'content-type': 'application/json' } }
      )
    );

    const fallbackRes = await POST(
      makeSendRequest({ tenantCode: 'pk-alpha', email: 'ban4@example.vn' })
    );
    expect(fallbackRes.status).toBe(429);
    expect(fallbackRes.headers.get('Retry-After')).toBe('60');
    const fallbackBody = await fallbackRes.json();
    expect(fallbackBody.retryAfterSeconds).toBe(60);
  });

  it('does not let upstream Retry-After: 5 override AUTH_017 cooldown or AUTH_018 86400 lockout', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'AUTH_017',
          message: 'Please wait 45 seconds before requesting a new verification code.',
        }),
        { status: 429, headers: { 'content-type': 'application/json', 'retry-after': '5' } }
      )
    );

    const cooldownRes = await POST(
      makeSendRequest({ tenantCode: 'pk-alpha', email: 'ban-header@example.vn' })
    );
    expect(cooldownRes.status).toBe(429);
    expect(cooldownRes.headers.get('Retry-After')).toBe('45');
    const cooldownBody = await cooldownRes.json();
    expect(cooldownBody.errorCode).toBe('AUTH_017');
    expect(cooldownBody.retryAfterSeconds).toBe(45);
    expect(cooldownBody.message).toContain('45 giây');

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'AUTH_018',
          message: 'Daily limit of 5 verification codes reached.',
        }),
        { status: 429, headers: { 'content-type': 'application/json', 'retry-after': '5' } }
      )
    );

    const lockoutRes = await POST(
      makeSendRequest({ tenantCode: 'pk-alpha', email: 'ban-lockout@example.vn' })
    );
    expect(lockoutRes.status).toBe(429);
    expect(lockoutRes.headers.get('Retry-After')).toBe('86400');
    const lockoutBody = await lockoutRes.json();
    expect(lockoutBody.errorCode).toBe('AUTH_018');
    expect(lockoutBody.retryAfterSeconds).toBe(86400);
    expect(lockoutBody.message).toContain('24 giờ');
  });
});
