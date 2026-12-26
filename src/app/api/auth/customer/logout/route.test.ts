/** @jest-environment node */

import { NextResponse } from 'next/server';

import {
  getLookupAttestationCookieName,
  LOOKUP_ATTESTATION_COOKIE_NAME,
  signLookupAttestation,
} from '@/features/appointments/lookup-attestation';
import {
  BOOKING_CONTACT_COOKIE_NAME,
  getBookingContactCookieName,
  signBookingContactAssertion,
} from '@/lib/auth/booking-contact-assertion';
import {
  CUSTOMER_COOKIE_NAMES,
  getCustomerTokenCookieNames,
  upsertCustomerTenantSession,
  verifyCustomerSessionStore,
} from '@/lib/auth/customer-session';
import { resetDefaultRateLimitStore } from '@/lib/bff/rate-limit';
import { parseCustomerSessionSecret } from '@/lib/env';

import { POST } from './route';

const mockCookieGet = jest.fn();
const mockCookieGetAll = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
    getAll: mockCookieGetAll,
  })),
}));

const SECRET_V1 = 'v1:11111111111111111111111111111111';
const INTERNAL_CODE_PATTERN =
  /\b(?:SYS|AUTH|TENANT|STF|SVC|CAL|APPT|TICKET|QUEUE|COUNTER|CHECKIN|FEEDBACK|NOTIF|DASH|ADMIN)_\d{3}\b/;

function makeLogoutRequest(
  body?: unknown,
  headers: Readonly<Record<string, string>> = {}
): Request {
  return new Request('http://localhost:3000/api/auth/customer/logout', {
    method: 'POST',
    headers: {
      origin: 'http://localhost:3000',
      'sec-fetch-site': 'same-origin',
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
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

describe('POST /api/auth/customer/logout', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      NEXTTURN_BACKEND_URL: 'http://backend.internal:8080',
      CUSTOMER_SESSION_SECRET: SECRET_V1,
    };
    mockCookieGet.mockReset();
    mockCookieGetAll.mockReset();
    mockCookieGetAll.mockReturnValue([]);
    resetDefaultRateLimitStore();
  });

  afterEach(() => {
    process.env = originalEnv;
    mockCookieGet.mockReset();
    mockCookieGetAll.mockReset();
    resetDefaultRateLimitStore();
    jest.restoreAllMocks();
  });

  it('rejects CSRF violations and enforces per-IP rate limiting with 429 Retry-After', async () => {
    const badOrigin = await POST(makeLogoutRequest({}, { origin: 'https://evil.example' }));
    expect(badOrigin.status).toBe(403);

    jest.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify({ success: true })));
    for (let i = 0; i < 30; i += 1) {
      const ok = await POST(makeLogoutRequest({}, { 'x-forwarded-for': '203.0.113.44' }));
      expect(ok.status).toBe(200);
    }

    const blocked = await POST(makeLogoutRequest({}, { 'x-forwarded-for': '203.0.113.44' }));
    expect(blocked.status).toBe(429);
    const retryAfter = Number(blocked.headers.get('Retry-After'));
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    const blockedBody = await blocked.json();
    expect(blockedBody.message).toContain(`${retryAfter} giây`);
    expect(blockedBody.message).not.toMatch(INTERNAL_CODE_PATTERN);
  });

  it('rejects malformed JSON or unknown fields with 400 SYS_002', async () => {
    const badJson = await POST(makeLogoutRequest('{broken'));
    expect(badJson.status).toBe(400);

    const extraField = await POST(makeLogoutRequest({ unknownField: true }));
    expect(extraField.status).toBe(400);
  });

  it('revokes only the target Tenant tokens, clears its assertion/attestation cookies, preserves other Tenants, and never touches Staff cookies', async () => {
    const config = parseCustomerSessionSecret(SECRET_V1);
    const seedRes = NextResponse.json({ ok: true });
    const afterA = await upsertCustomerTenantSession(seedRes, {
      tenantCode: 'pk-alpha',
      userId: 'user-1',
      verifiedEmail: 'alpha@example.vn',
      accessToken: 'eyJ.custAccessA',
      refreshToken: 'custRefreshA',
      secretConfig: config,
    });
    const afterB = await upsertCustomerTenantSession(seedRes, {
      existingStore: afterA.store,
      tenantCode: 'pk-beta',
      userId: 'user-1',
      verifiedEmail: 'beta@example.vn',
      accessToken: 'eyJ.custAccessB',
      refreshToken: 'custRefreshB',
      secretConfig: config,
    });
    const rawMeta = extractCookieValue(
      findSetCookie(seedRes.headers.getSetCookie(), CUSTOMER_COOKIE_NAMES.sessionMeta) ?? ''
    );
    const alphaTokens = getCustomerTokenCookieNames('pk-alpha');
    const betaTokens = getCustomerTokenCookieNames('pk-beta');
    const legacyAlphaAssertion = await signBookingContactAssertion(
      {
        tenantCode: 'pk-alpha',
        userId: 'recipient-1',
        verifiedEmail: 'recipient@example.vn',
        secretConfig: config,
      },
      config
    );
    const legacyAlphaAttestation = await signLookupAttestation(
      {
        tenantCode: 'pk-alpha',
        appointmentCode: 'APT-20261211-0001',
        customerPhone: '0912345678',
        secretConfig: config,
      },
      config
    );

    const cookieMap: Record<string, string> = {
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: rawMeta,
      [alphaTokens.accessToken]: 'eyJ.custAccessA',
      [alphaTokens.refreshToken]: 'custRefreshA',
      [betaTokens.accessToken]: 'eyJ.custAccessB',
      [betaTokens.refreshToken]: 'custRefreshB',
      [BOOKING_CONTACT_COOKIE_NAME]: legacyAlphaAssertion,
      [LOOKUP_ATTESTATION_COOKIE_NAME]: legacyAlphaAttestation,
      nt_access_token: 'staff-token',
    };
    mockCookieGet.mockImplementation((name: string) =>
      cookieMap[name] ? { name, value: cookieMap[name] } : undefined
    );
    mockCookieGetAll.mockImplementation(() =>
      Object.entries(cookieMap).map(([name, value]) => ({ name, value }))
    );

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );
    const response = await POST(makeLogoutRequest({ tenantCode: 'pk-alpha' }));

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({
      success: true,
      data: {
        loggedOut: true,
        scope: 'tenant',
        tenantCode: 'pk-alpha',
      },
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe('http://backend.internal:8080/api/v1/auth/customer/logout');
    expect(init?.body).toBe(JSON.stringify({ refreshToken: 'custRefreshA' }));
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer eyJ.custAccessA');

    const setCookies = response.headers.getSetCookie();
    const updatedMeta = findSetCookie(setCookies, CUSTOMER_COOKIE_NAMES.sessionMeta);
    expect(updatedMeta).not.toContain('Max-Age=0');
    const decoded = await verifyCustomerSessionStore(extractCookieValue(updatedMeta ?? ''), config);
    expect(Object.keys(decoded?.sessionsByTenant ?? {})).toEqual(['pk-beta']);
    expect(decoded?.sessionsByTenant['pk-beta']).toEqual(afterB.session);

    // Target tenant's token, assertion, attestation, and matching legacy global cookies are expired
    expect(findSetCookie(setCookies, alphaTokens.accessToken)).toContain('Max-Age=0');
    expect(findSetCookie(setCookies, alphaTokens.refreshToken)).toContain('Max-Age=0');
    expect(findSetCookie(setCookies, getBookingContactCookieName('pk-alpha'))).toContain(
      'Max-Age=0'
    );
    expect(findSetCookie(setCookies, getLookupAttestationCookieName('pk-alpha'))).toContain(
      'Max-Age=0'
    );
    expect(findSetCookie(setCookies, BOOKING_CONTACT_COOKIE_NAME)).toContain('Max-Age=0');
    expect(findSetCookie(setCookies, LOOKUP_ATTESTATION_COOKIE_NAME)).toContain('Max-Age=0');

    // Other tenant's cookies are untouched
    expect(findSetCookie(setCookies, betaTokens.accessToken)).toBeUndefined();
    expect(findSetCookie(setCookies, betaTokens.refreshToken)).toBeUndefined();
    expect(findSetCookie(setCookies, getBookingContactCookieName('pk-beta'))).toBeUndefined();
    expect(findSetCookie(setCookies, getLookupAttestationCookieName('pk-beta'))).toBeUndefined();

    // Staff OIDC cookies are untouched
    expect(mockCookieGet).not.toHaveBeenCalledWith('nt_access_token');
    expect(findSetCookie(setCookies, 'nt_access_token')).toBeUndefined();
    expect(findSetCookie(setCookies, 'nt_refresh_token')).toBeUndefined();
    expect(findSetCookie(setCookies, 'nt_session_meta')).toBeUndefined();
  });

  it('revokes all tenant-scoped and legacy tokens on backend and expires all Customer cookies on last-tenant logout or clearAll', async () => {
    const config = parseCustomerSessionSecret(SECRET_V1);
    const seedRes = NextResponse.json({ ok: true });
    await upsertCustomerTenantSession(seedRes, {
      tenantCode: 'pk-alpha',
      userId: 'user-1',
      verifiedEmail: 'alpha@example.vn',
      accessToken: 'eyJ.realAccess',
      refreshToken: 'realRefreshToken',
      secretConfig: config,
    });
    const rawMeta = extractCookieValue(
      findSetCookie(seedRes.headers.getSetCookie(), CUSTOMER_COOKIE_NAMES.sessionMeta) ?? ''
    );
    const alphaTokens = getCustomerTokenCookieNames('pk-alpha');
    const betaTokens = getCustomerTokenCookieNames('pk-beta');

    const lastTenantCookies: Record<string, string> = {
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: rawMeta,
      [alphaTokens.accessToken]: 'eyJ.realAccess',
      [alphaTokens.refreshToken]: 'realRefreshToken',
    };
    mockCookieGet.mockImplementation((name: string) =>
      lastTenantCookies[name] ? { name, value: lastTenantCookies[name] } : undefined
    );
    mockCookieGetAll.mockImplementation(() =>
      Object.entries(lastTenantCookies).map(([name, value]) => ({ name, value }))
    );

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const response = await POST(makeLogoutRequest({ tenantCode: 'pk-alpha' }));
    expect(response.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe('http://backend.internal:8080/api/v1/auth/customer/logout');
    expect(init?.body).toBe(JSON.stringify({ refreshToken: 'realRefreshToken' }));
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer eyJ.realAccess');

    const setCookies = response.headers.getSetCookie();
    for (const cookieName of [
      ...Object.values(CUSTOMER_COOKIE_NAMES),
      alphaTokens.accessToken,
      alphaTokens.refreshToken,
      getBookingContactCookieName('pk-alpha'),
      getLookupAttestationCookieName('pk-alpha'),
      BOOKING_CONTACT_COOKIE_NAME,
      LOOKUP_ATTESTATION_COOKIE_NAME,
    ]) {
      expect(findSetCookie(setCookies, cookieName)).toContain('Max-Age=0');
    }

    // Also test clearAll / empty body with multi-tenant + legacy global cookies when backend fails -> still clears all cookies
    const clearAllCookieMap: Record<string, string> = {
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: rawMeta,
      [alphaTokens.accessToken]: 'eyJ.realAccess',
      [alphaTokens.refreshToken]: 'realRefreshToken',
      [betaTokens.accessToken]: 'eyJ.betaAccess',
      [CUSTOMER_COOKIE_NAMES.accessToken]: 'eyJ.legacyAccess',
      [CUSTOMER_COOKIE_NAMES.refreshToken]: 'legacyRefresh',
    };
    mockCookieGet.mockImplementation((name: string) =>
      clearAllCookieMap[name] ? { name, value: clearAllCookieMap[name] } : undefined
    );
    mockCookieGetAll.mockImplementation(() =>
      Object.entries(clearAllCookieMap).map(([name, value]) => ({ name, value }))
    );

    fetchSpy.mockClear();
    fetchSpy.mockRejectedValue(new Error('Network down'));
    const clearAllRes = await POST(makeLogoutRequest());
    expect(clearAllRes.status).toBe(200);
    // Revokes pk-alpha, pk-beta, and legacy global token pairs
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(await clearAllRes.json()).toEqual({
      success: true,
      data: {
        loggedOut: true,
        scope: 'all',
        tenantCode: null,
      },
    });
    const clearAllSetCookies = clearAllRes.headers.getSetCookie();
    for (const cookieName of [
      ...Object.values(CUSTOMER_COOKIE_NAMES),
      alphaTokens.accessToken,
      alphaTokens.refreshToken,
      betaTokens.accessToken,
      betaTokens.refreshToken,
      getBookingContactCookieName('pk-alpha'),
      getBookingContactCookieName('pk-beta'),
      getLookupAttestationCookieName('pk-alpha'),
      getLookupAttestationCookieName('pk-beta'),
      BOOKING_CONTACT_COOKIE_NAME,
      LOOKUP_ATTESTATION_COOKIE_NAME,
    ]) {
      expect(findSetCookie(clearAllSetCookies, cookieName)).toContain('Max-Age=0');
    }
  });
});
