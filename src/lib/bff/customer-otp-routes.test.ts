/** @jest-environment node */

import { NextResponse } from 'next/server';

import { CUSTOMER_COOKIE_NAMES, upsertCustomerTenantSession } from '@/lib/auth/customer-session';
import {
  buildCustomerOtpSendEnvUnavailableResponse,
  buildCustomerOtpVerifyFailClosedResponse,
  extractRemainingAttempts,
  handleCustomerOtpSend,
  handleCustomerOtpVerify,
  loadEnvAndRejectActiveSessionEmail,
  rejectMatchingActiveSessionEmail,
  SAME_SESSION_EMAIL_MESSAGE,
} from '@/lib/bff/customer-otp-routes';
import { CUSTOMER_RATE_LIMIT_POLICIES, resetDefaultRateLimitStore } from '@/lib/bff/rate-limit';
import { parseCustomerSessionSecret } from '@/lib/env';

const mockCookieGet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

const SECRET_V1 = 'v1:11111111111111111111111111111111';
const BACKEND_ORIGIN = 'http://backend.internal:8080';

function makeRequest(
  path: string,
  body: unknown,
  headers: Readonly<Record<string, string>> = {}
): Request {
  return new Request(`http://localhost:3000${path}`, {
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

describe('customer-otp-routes', () => {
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

  describe('extractRemainingAttempts', () => {
    it('parses non-negative attempt counts from backend error messages', () => {
      expect(
        extractRemainingAttempts({
          success: false,
          errorCode: 'AUTH_013',
          message: 'Invalid verification code. Attempts remaining: 3',
        })
      ).toBe(3);

      expect(
        extractRemainingAttempts({
          success: false,
          errorCode: 'AUTH_013',
          message: 'attempts remaining: 0',
        })
      ).toBe(0);
    });

    it('returns undefined for invalid envelopes or messages without attempt counts', () => {
      expect(extractRemainingAttempts(null)).toBeUndefined();
      expect(extractRemainingAttempts({ success: false, message: 'Invalid OTP' })).toBeUndefined();
      expect(
        extractRemainingAttempts({
          success: false,
          errorCode: 'AUTH_013',
          message: 'Attempts remaining: -1',
        })
      ).toBeUndefined();
    });
  });

  describe('rejectMatchingActiveSessionEmail and loadEnvAndRejectActiveSessionEmail', () => {
    it('rejects matching active session email case-insensitively and allows other emails', async () => {
      await mockActiveSession('pk-alpha', 'an@example.vn');
      const secretConfig = parseCustomerSessionSecret(SECRET_V1);

      const sameRes = await rejectMatchingActiveSessionEmail(
        'pk-alpha',
        'AN@example.vn',
        secretConfig
      );
      expect(sameRes?.status).toBe(400);
      await expect(sameRes?.json()).resolves.toMatchObject({
        success: false,
        errorCode: 'SYS_002',
        message: SAME_SESSION_EMAIL_MESSAGE,
        data: { email: SAME_SESSION_EMAIL_MESSAGE },
      });

      const otherRes = await rejectMatchingActiveSessionEmail(
        'pk-alpha',
        'ban@example.vn',
        secretConfig
      );
      expect(otherRes).toBeNull();
    });

    it('returns the configured env unavailable response when server env or secret is missing', async () => {
      delete process.env.CUSTOMER_SESSION_SECRET;

      const sendGuard = await loadEnvAndRejectActiveSessionEmail(
        'pk-alpha',
        'ban@example.vn',
        buildCustomerOtpSendEnvUnavailableResponse
      );
      expect(sendGuard.ok).toBe(false);
      if (!sendGuard.ok) {
        expect(sendGuard.response.status).toBe(503);
        await expect(sendGuard.response.json()).resolves.toMatchObject({ errorCode: 'SYS_001' });
      }

      const verifyGuard = await loadEnvAndRejectActiveSessionEmail(
        'pk-alpha',
        'ban@example.vn',
        buildCustomerOtpVerifyFailClosedResponse
      );
      expect(verifyGuard.ok).toBe(false);
      if (!verifyGuard.ok) {
        expect(verifyGuard.response.status).toBe(503);
        await expect(verifyGuard.response.json()).resolves.toMatchObject({ errorCode: 'AUTH_011' });
      }
    });
  });

  describe('handleCustomerOtpSend', () => {
    it('uses the route-specific invalid JSON email prompt', async () => {
      const response = await handleCustomerOtpSend(
        makeRequest('/api/auth/customer/booking-contact/otp/send', '{invalid'),
        {
          invalidJsonEmailMessage: 'Vui lòng nhập email người nhận.',
          buildRateLimitRules: ({ request, email }) =>
            CUSTOMER_RATE_LIMIT_POLICIES.bookingContactOtpSend(request, email),
        }
      );

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        success: false,
        errorCode: 'SYS_002',
        data: { email: 'Vui lòng nhập email người nhận.' },
      });
    });

    it('enforces rate limits before reading env when beforeRateLimit is omitted', async () => {
      delete process.env.NEXTTURN_BACKEND_URL;

      for (let i = 0; i < 5; i += 1) {
        const res = await handleCustomerOtpSend(
          makeRequest(
            '/api/auth/customer/otp/send',
            { tenantCode: 'pk-alpha', email: 'order@example.vn' },
            { 'x-forwarded-for': '203.0.113.41' }
          ),
          {
            invalidJsonEmailMessage: 'Vui lòng nhập email.',
            buildRateLimitRules: ({ request, email }) =>
              CUSTOMER_RATE_LIMIT_POLICIES.otpSend(request, email),
          }
        );
        expect(res.status).toBe(503);
      }

      const rateLimited = await handleCustomerOtpSend(
        makeRequest(
          '/api/auth/customer/otp/send',
          { tenantCode: 'pk-alpha', email: 'order@example.vn' },
          { 'x-forwarded-for': '203.0.113.41' }
        ),
        {
          invalidJsonEmailMessage: 'Vui lòng nhập email.',
          buildRateLimitRules: ({ request, email }) =>
            CUSTOMER_RATE_LIMIT_POLICIES.otpSend(request, email),
        }
      );
      expect(rateLimited.status).toBe(429);
    });

    it('runs beforeRateLimit before consuming rate-limit quota', async () => {
      await mockActiveSession('pk-alpha', 'self@example.vn');
      const buildRateLimitRules = jest.fn(({ request, email }) =>
        CUSTOMER_RATE_LIMIT_POLICIES.bookingContactOtpSend(request, email)
      );

      const rejected = await handleCustomerOtpSend(
        makeRequest('/api/auth/customer/booking-contact/otp/send', {
          tenantCode: 'pk-alpha',
          email: 'self@example.vn',
        }),
        {
          invalidJsonEmailMessage: 'Vui lòng nhập email người nhận.',
          beforeRateLimit: ({ tenantCode, email }) =>
            loadEnvAndRejectActiveSessionEmail(
              tenantCode,
              email,
              buildCustomerOtpSendEnvUnavailableResponse
            ),
          buildRateLimitRules,
        }
      );

      expect(rejected.status).toBe(400);
      expect(buildRateLimitRules).not.toHaveBeenCalled();
    });
  });

  describe('handleCustomerOtpVerify', () => {
    it('runs validateWidgetOrigin before rate limiting', async () => {
      const buildRateLimitRules = jest.fn(({ request, tenantCode, email, otp }) =>
        CUSTOMER_RATE_LIMIT_POLICIES.otpVerify(request, email, `${tenantCode}:${email}:${otp}`)
      );

      const response = await handleCustomerOtpVerify(
        makeRequest('/api/auth/customer/otp/verify', {
          tenantCode: 'pk-alpha',
          email: 'guest@example.vn',
          otp: '123456',
        }),
        {
          validateWidgetOrigin: () => ({
            ok: false,
            response: NextResponse.json(
              { success: false, errorCode: 'WIDGET_ORIGIN_UNTRUSTED', message: 'Untrusted' },
              { status: 403 }
            ),
          }),
          buildRateLimitRules,
          failClosedLogPrefix: '[customer-otp-verify]',
          buildSuccessResponse: async () => NextResponse.json({ success: true }),
        }
      );

      expect(response.status).toBe(403);
      expect(buildRateLimitRules).not.toHaveBeenCalled();
    });

    it('runs beforeRateLimit before consuming verify rate-limit quota', async () => {
      await mockActiveSession('pk-alpha', 'self@example.vn');
      const buildRateLimitRules = jest.fn(({ request, tenantCode, email, otp }) =>
        CUSTOMER_RATE_LIMIT_POLICIES.bookingContactOtpVerify(
          request,
          email,
          `${tenantCode}:${email}:${otp}`
        )
      );

      const response = await handleCustomerOtpVerify(
        makeRequest('/api/auth/customer/booking-contact/otp/verify', {
          tenantCode: 'pk-alpha',
          email: 'self@example.vn',
          otp: '123456',
        }),
        {
          beforeRateLimit: ({ tenantCode, email }) =>
            loadEnvAndRejectActiveSessionEmail(
              tenantCode,
              email,
              buildCustomerOtpVerifyFailClosedResponse
            ),
          buildRateLimitRules,
          failClosedLogPrefix: '[booking-contact-otp-verify]',
          buildSuccessResponse: async () => NextResponse.json({ success: true }),
        }
      );

      expect(response.status).toBe(400);
      expect(buildRateLimitRules).not.toHaveBeenCalled();
    });

    it('logs with the route-specific failClosedLogPrefix when token validation fails', async () => {
      const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              userId: 'recipient-1',
              accessToken: 'mock-keycloak-token',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );

      const response = await handleCustomerOtpVerify(
        makeRequest('/api/auth/customer/booking-contact/otp/verify', {
          tenantCode: 'pk-alpha',
          email: 'recipient@example.vn',
          otp: '123456',
        }),
        {
          buildRateLimitRules: ({ request, tenantCode, email, otp }) =>
            CUSTOMER_RATE_LIMIT_POLICIES.bookingContactOtpVerify(
              request,
              email,
              `${tenantCode}:${email}:${otp}`
            ),
          failClosedLogPrefix: '[booking-contact-otp-verify]',
          buildSuccessResponse: async () => NextResponse.json({ success: true }),
        }
      );

      expect(response.status).toBe(503);
      expect(consoleSpy).toHaveBeenCalledWith(
        '[booking-contact-otp-verify] fail-closed',
        expect.objectContaining({ reason: expect.any(String) })
      );
    });
  });
});
