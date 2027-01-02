/** @jest-environment node */

import { CUSTOMER_COOKIE_NAMES } from '@/lib/auth/customer-session';
import { resetDefaultRateLimitStore } from '@/lib/bff/rate-limit';
import { parseCustomerSessionSecret } from '@/lib/env';
import { resetWidgetConfigCache } from '@/lib/widget/widget-config';
import {
  isWidgetSessionRevoked,
  resetWidgetRevokedSessionStore,
  signWidgetSessionToken,
  WIDGET_SESSION_COOKIE_NAME,
} from '@/lib/widget/widget-session';

import { GET as getSession } from '../session/route';
import { POST } from './route';

const mockCookieGet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

const SECRET_V1 = 'v1:11111111111111111111111111111111';

function makeLogoutRequest(
  tenantSlug = 'pk-alpha',
  headers: Readonly<Record<string, string>> = {}
): Request {
  return new Request(`https://nextturn.example/api/widget/${tenantSlug}/logout`, {
    method: 'POST',
    headers: {
      origin: 'https://nextturn.example',
      'sec-fetch-site': 'same-origin',
      ...headers,
    },
  });
}

describe('POST /api/widget/[tenantSlug]/logout', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      NEXTTURN_BACKEND_URL: 'https://backend.internal:8080',
      CUSTOMER_SESSION_SECRET: SECRET_V1,
    };
    delete process.env.WIDGET_TENANTS_CONFIG;
    mockCookieGet.mockReset();
    resetWidgetConfigCache();
    resetWidgetRevokedSessionStore();
    resetDefaultRateLimitStore();
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/public/tenants/pk-alpha/widget-config')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              tenantCode: 'pk-alpha',
              configured: true,
              widgetApiKey: 'nt_pub_alpha',
              hasSecret: true,
              allowedOrigins: ['https://portal.business.vn'],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: false }), { status: 404 });
    });
  });

  afterEach(() => {
    process.env = originalEnv;
    mockCookieGet.mockReset();
    resetWidgetConfigCache();
    resetWidgetRevokedSessionStore();
    resetDefaultRateLimitStore();
    jest.restoreAllMocks();
  });

  it('rejects CSRF violations before revoking or clearing cookies', async () => {
    const badOrigin = await POST(
      makeLogoutRequest('pk-alpha', { origin: 'https://evil.example' }),
      { params: Promise.resolve({ tenantSlug: 'pk-alpha' }) }
    );
    expect(badOrigin.status).toBe(403);
    expect(await badOrigin.json()).toMatchObject({ errorCode: 'SYS_009' });

    const crossSiteBadOrigin = await POST(
      makeLogoutRequest('pk-alpha', {
        origin: 'https://evil.example',
        'sec-fetch-site': 'cross-site',
      }),
      { params: Promise.resolve({ tenantSlug: 'pk-alpha' }) }
    );
    expect(crossSiteBadOrigin.status).toBe(403);
    expect(await crossSiteBadOrigin.json()).toMatchObject({ errorCode: 'SYS_009' });
  });

  it('allows Sec-Fetch-Site: cross-site when Origin strictly matches the request origin', async () => {
    const response = await POST(makeLogoutRequest('pk-alpha', { 'sec-fetch-site': 'cross-site' }), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });

    expect(response.status).toBe(200);
  });

  it('revokes nt_widget_session cookie sessionId until expiresAt and expires nt_widget_session with Max-Age=0 without touching customer/staff cookies', async () => {
    const config = parseCustomerSessionSecret(SECRET_V1);
    const { token, session } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-123',
        externalMemberId: 'MEM-1',
        fullName: 'Nguyen Van Khach',
        email: 'khach@example.com',
        phoneNumber: '0901234567',
        originDomain: 'https://portal.business.vn',
      },
      config
    );

    mockCookieGet.mockImplementation((name: string) =>
      name === WIDGET_SESSION_COOKIE_NAME ? { name, value: token } : undefined
    );

    const response = await POST(makeLogoutRequest('pk-alpha'), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({
      success: true,
      data: {
        loggedOut: true,
        tenantCode: 'pk-alpha',
      },
    });

    expect(isWidgetSessionRevoked(session.sessionId)).toBe(true);

    const setCookies = response.headers.getSetCookie();
    expect(setCookies).toHaveLength(1);
    const clearedCookie = setCookies[0] ?? '';
    expect(clearedCookie.startsWith(`${WIDGET_SESSION_COOKIE_NAME}=`)).toBe(true);
    expect(clearedCookie).toContain('Max-Age=0');
    expect(clearedCookie).toContain('HttpOnly');
    expect(clearedCookie).toContain('Path=/');
    expect(clearedCookie.toLowerCase()).toContain('samesite=none');
    expect(clearedCookie).toContain('Secure');
    expect(clearedCookie).toContain('Partitioned');
    expect(clearedCookie).not.toContain(CUSTOMER_COOKIE_NAMES.sessionMeta);
    expect(clearedCookie).not.toContain('nt_access_token');

    // Subsequent GET /session with the same cookie must return 401 WIDGET_SESSION_EXPIRED
    const sessionAfterLogout = await getSession(
      new Request('https://nextturn.example/api/widget/pk-alpha/session'),
      { params: Promise.resolve({ tenantSlug: 'pk-alpha' }) }
    );
    expect(sessionAfterLogout.status).toBe(401);
    expect(await sessionAfterLogout.json()).toMatchObject({
      success: false,
      errorCode: 'WIDGET_SESSION_EXPIRED',
    });
  });

  it('revokes X-NextTurn-Widget-Session memory token when no cookie is present', async () => {
    const config = parseCustomerSessionSecret(SECRET_V1);
    const { token, session } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-123',
        externalMemberId: 'MEM-1',
        fullName: 'Nguyen Van Khach',
        email: '',
        phoneNumber: '0901234567',
        originDomain: 'https://portal.business.vn',
      },
      config
    );

    mockCookieGet.mockReturnValue(undefined);

    const response = await POST(
      makeLogoutRequest('pk-alpha', { 'x-nextturn-widget-session': token }),
      { params: Promise.resolve({ tenantSlug: 'pk-alpha' }) }
    );

    expect(response.status).toBe(200);
    expect(isWidgetSessionRevoked(session.sessionId)).toBe(true);

    const sessionAfterLogout = await getSession(
      new Request('https://nextturn.example/api/widget/pk-alpha/session', {
        headers: { 'x-nextturn-widget-session': token },
      }),
      { params: Promise.resolve({ tenantSlug: 'pk-alpha' }) }
    );
    expect(sessionAfterLogout.status).toBe(401);
  });

  it('is idempotent when token is missing or invalid, still expiring nt_widget_session', async () => {
    mockCookieGet.mockReturnValue(undefined);

    const response = await POST(makeLogoutRequest('pk-alpha'), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });

    expect(response.status).toBe(200);
    const setCookies = response.headers.getSetCookie();
    expect(setCookies).toHaveLength(1);
    expect(setCookies[0]).toContain('Max-Age=0');
  });

  it('returns 400 WIDGET_VALIDATION_FAILED on invalid tenantSlug', async () => {
    const response = await POST(makeLogoutRequest('PK_BAD'), {
      params: Promise.resolve({ tenantSlug: 'PK_BAD' }),
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      success: false,
      errorCode: 'WIDGET_VALIDATION_FAILED',
    });
  });

  it('revokes Tenant B header token and preserves Tenant A cookie when logging out of Tenant B', async () => {
    const config = parseCustomerSessionSecret(SECRET_V1);
    const { token: alphaToken, session: alphaSession } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-alpha',
        externalMemberId: 'MEM-A',
        fullName: 'Khach Alpha',
        email: 'alpha@example.com',
        phoneNumber: '',
        originDomain: 'https://portal.business.vn',
      },
      config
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
      },
      config
    );

    mockCookieGet.mockImplementation((name: string) =>
      name === WIDGET_SESSION_COOKIE_NAME ? { name, value: alphaToken } : undefined
    );

    const response = await POST(
      makeLogoutRequest('pk-beta', { 'x-nextturn-widget-session': betaToken }),
      { params: Promise.resolve({ tenantSlug: 'pk-beta' }) }
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      data: {
        loggedOut: true,
        tenantCode: 'pk-beta',
      },
    });
    expect(isWidgetSessionRevoked(betaSession.sessionId)).toBe(true);
    expect(isWidgetSessionRevoked(alphaSession.sessionId)).toBe(false);
    expect(response.headers.getSetCookie()).toEqual([]);

    // Tenant A's session remains active via its preserved cookie
    const alphaSessionRes = await getSession(
      new Request('https://nextturn.example/api/widget/pk-alpha/session'),
      { params: Promise.resolve({ tenantSlug: 'pk-alpha' }) }
    );
    expect(alphaSessionRes.status).toBe(200);
    expect(await alphaSessionRes.json()).toMatchObject({
      success: true,
      data: {
        active: true,
        cookieActive: true,
        transport: 'cookie',
        session: {
          tenantCode: 'pk-alpha',
          userId: 'usr-alpha',
        },
      },
    });
  });

  it('omits Set-Cookie on Tenant B logout when only Tenant A cookie is present and no header is sent', async () => {
    const config = parseCustomerSessionSecret(SECRET_V1);
    const { token: alphaToken, session: alphaSession } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-alpha',
        externalMemberId: 'MEM-A',
        fullName: 'Khach Alpha',
        email: 'alpha@example.com',
        phoneNumber: '',
        originDomain: 'https://portal.business.vn',
      },
      config
    );

    mockCookieGet.mockImplementation((name: string) =>
      name === WIDGET_SESSION_COOKIE_NAME ? { name, value: alphaToken } : undefined
    );

    const response = await POST(makeLogoutRequest('pk-beta'), {
      params: Promise.resolve({ tenantSlug: 'pk-beta' }),
    });

    expect(response.status).toBe(200);
    expect(isWidgetSessionRevoked(alphaSession.sessionId)).toBe(false);
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it('still clears nt_widget_session when CUSTOMER_SESSION_SECRET lookup fails', async () => {
    mockCookieGet.mockImplementation((name: string) =>
      name === WIDGET_SESSION_COOKIE_NAME ? { name, value: 'any.cookie.token' } : undefined
    );
    delete process.env.CUSTOMER_SESSION_SECRET;

    const response = await POST(makeLogoutRequest('pk-alpha'), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });

    expect(response.status).toBe(200);
    const setCookies = response.headers.getSetCookie();
    expect(setCookies).toHaveLength(1);
    expect(setCookies[0]).toContain('Max-Age=0');
  });
});
