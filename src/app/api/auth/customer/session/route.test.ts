/** @jest-environment node */

import { NextResponse } from 'next/server';

import {
  CUSTOMER_COOKIE_NAMES,
  CUSTOMER_SESSION_TTL_SECONDS,
  upsertCustomerTenantSession,
  verifyCustomerSessionStore,
} from '@/lib/auth/customer-session';
import { parseCustomerSessionSecret } from '@/lib/env';

import { GET } from './route';

const mockCookieGet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

const SECRET_V1 = 'v1:11111111111111111111111111111111';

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

function makeInspectRequest(tenantCode?: string): Request {
  const url =
    tenantCode === undefined
      ? 'http://localhost:3000/api/auth/customer/session'
      : `http://localhost:3000/api/auth/customer/session?tenantCode=${encodeURIComponent(tenantCode)}`;
  return new Request(url, { method: 'GET' });
}

describe('GET /api/auth/customer/session', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      CUSTOMER_SESSION_SECRET: SECRET_V1,
    };
    mockCookieGet.mockReset();
  });

  afterEach(() => {
    process.env = originalEnv;
    mockCookieGet.mockReset();
    jest.restoreAllMocks();
  });

  it('rejects missing or invalid tenantCode query parameter with 400 SYS_002', async () => {
    const missingRes = await GET(makeInspectRequest());
    expect(missingRes.status).toBe(400);
    const missingBody = await missingRes.json();
    expect(missingBody.errorCode).toBe('SYS_002');
    expect(missingBody.data?.tenantCode).toBeTruthy();

    const invalidRes = await GET(makeInspectRequest('PK_INVALID'));
    expect(invalidRes.status).toBe(400);
  });

  it('returns 503 when CUSTOMER_SESSION_SECRET is missing or invalid', async () => {
    delete process.env.CUSTOMER_SESSION_SECRET;
    const response = await GET(makeInspectRequest('pk-alpha'));
    expect(response.status).toBe(503);
  });

  it('returns public session metadata including ledgerScope without tokens, slides TTL, and preserves other Tenants', async () => {
    const config = parseCustomerSessionSecret(SECRET_V1);
    const t0 = new Date('2026-01-15T08:00:00.000Z');
    const seedRes = NextResponse.json({ ok: true });
    const seedA = upsertCustomerTenantSession(seedRes, {
      tenantCode: 'pk-alpha',
      userId: 'user-1',
      verifiedEmail: 'alpha@example.vn',
      claimedPhone: '0912345678',
      accessToken: 'eyJ.secretAccess',
      refreshToken: 'secretRefresh',
      now: t0,
      secretConfig: config,
    });
    const seedB = upsertCustomerTenantSession(seedRes, {
      existingStore: seedA.store,
      tenantCode: 'pk-beta',
      userId: 'user-1',
      verifiedEmail: 'beta@example.vn',
      accessToken: 'eyJ.secretAccessB',
      now: t0,
      secretConfig: config,
    });
    const rawMeta = extractCookieValue(
      findSetCookie(seedRes.headers.getSetCookie(), CUSTOMER_COOKIE_NAMES.sessionMeta) ?? ''
    );

    mockCookieGet.mockImplementation((name: string) => {
      if (name === CUSTOMER_COOKIE_NAMES.sessionMeta) {
        return { name, value: rawMeta };
      }
      return undefined;
    });

    const beforeCall = Date.now();
    const response = await GET(makeInspectRequest('pk-alpha'));

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');

    const body = await response.json();
    expect(body).toEqual({
      success: true,
      data: {
        status: 'authenticated',
        tenantCode: 'pk-alpha',
        session: {
          tenantCode: 'pk-alpha',
          ledgerScope: seedA.session.ledgerScope,
          verifiedEmail: 'alpha@example.vn',
          claimedPhone: '0912345678',
          source: 'otp',
          issuedAt: seedA.session.issuedAt,
          expiresAt: expect.any(String),
        },
      },
    });
    expect(body.data.session.userId).toBeUndefined();
    expect(body.data.session.accessToken).toBeUndefined();
    expect(body.data.session.refreshToken).toBeUndefined();
    expect(Date.parse(body.data.session.expiresAt)).toBeGreaterThanOrEqual(
      beforeCall + CUSTOMER_SESSION_TTL_SECONDS * 1000 - 5_000
    );

    const setCookies = response.headers.getSetCookie();
    const updatedCookie = findSetCookie(setCookies, CUSTOMER_COOKIE_NAMES.sessionMeta);
    expect(updatedCookie).toContain(`Max-Age=${CUSTOMER_SESSION_TTL_SECONDS}`);
    const decoded = verifyCustomerSessionStore(extractCookieValue(updatedCookie ?? ''), config);
    expect(decoded?.sessionsByTenant['pk-beta']).toEqual(seedB.session);

    // Staff cookies untouched
    expect(mockCookieGet).not.toHaveBeenCalledWith('nt_access_token');
    expect(findSetCookie(setCookies, 'nt_access_token')).toBeUndefined();
    expect(findSetCookie(setCookies, 'nt_session_meta')).toBeUndefined();
  });

  it('returns expired state when the target Tenant session has expired', async () => {
    const config = parseCustomerSessionSecret(SECRET_V1);
    const seedRes = NextResponse.json({ ok: true });
    upsertCustomerTenantSession(seedRes, {
      tenantCode: 'pk-alpha',
      userId: 'user-1',
      verifiedEmail: 'alpha@example.vn',
      accessToken: 'eyJ.old',
      now: new Date('2020-01-01T00:00:00.000Z'),
      secretConfig: config,
    });
    const rawMeta = extractCookieValue(
      findSetCookie(seedRes.headers.getSetCookie(), CUSTOMER_COOKIE_NAMES.sessionMeta) ?? ''
    );

    mockCookieGet.mockImplementation((name: string) =>
      name === CUSTOMER_COOKIE_NAMES.sessionMeta ? { name, value: rawMeta } : undefined
    );

    const response = await GET(makeInspectRequest('pk-alpha'));
    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(await response.json()).toEqual({
      success: true,
      data: {
        status: 'expired',
        tenantCode: 'pk-alpha',
        session: null,
      },
    });
  });

  it('returns unauthenticated when cookie is missing, invalid, or scoped only to another Tenant', async () => {
    mockCookieGet.mockReturnValue(undefined);
    const emptyRes = await GET(makeInspectRequest('pk-beta'));
    expect(emptyRes.status).toBe(200);
    expect(await emptyRes.json()).toEqual({
      success: true,
      data: {
        status: 'unauthenticated',
        tenantCode: 'pk-beta',
        session: null,
      },
    });

    const config = parseCustomerSessionSecret(SECRET_V1);
    const seedRes = NextResponse.json({ ok: true });
    upsertCustomerTenantSession(seedRes, {
      tenantCode: 'pk-alpha',
      userId: 'user-1',
      verifiedEmail: 'alpha@example.vn',
      accessToken: 'eyJ.a',
      secretConfig: config,
    });
    const rawMeta = extractCookieValue(
      findSetCookie(seedRes.headers.getSetCookie(), CUSTOMER_COOKIE_NAMES.sessionMeta) ?? ''
    );
    mockCookieGet.mockImplementation((name: string) =>
      name === CUSTOMER_COOKIE_NAMES.sessionMeta ? { name, value: rawMeta } : undefined
    );

    const otherTenantRes = await GET(makeInspectRequest('pk-beta'));
    expect(otherTenantRes.status).toBe(200);
    expect(otherTenantRes.headers.getSetCookie()).toEqual([]);
    expect(await otherTenantRes.json()).toEqual({
      success: true,
      data: {
        status: 'unauthenticated',
        tenantCode: 'pk-beta',
        session: null,
      },
    });
  });
});
