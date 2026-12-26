/** @jest-environment node */

import { CUSTOMER_COOKIE_NAMES } from '@/lib/auth/customer-session';
import { parseCustomerSessionSecret } from '@/lib/env';
import {
  resetWidgetRevokedSessionStore,
  revokeWidgetSession,
  signWidgetSessionToken,
  WIDGET_SESSION_COOKIE_NAME,
} from '@/lib/widget/widget-session';

import { GET } from './route';

const mockCookieGet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

const SECRET_V1 = 'v1:11111111111111111111111111111111';

function makeSessionRequest(
  tenantSlug = 'pk-alpha',
  headers: Readonly<Record<string, string>> = {}
): Request {
  return new Request(`https://nextturn.example/api/widget/${tenantSlug}/session`, {
    method: 'GET',
    headers,
  });
}

describe('GET /api/widget/[tenantSlug]/session', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      CUSTOMER_SESSION_SECRET: SECRET_V1,
      WIDGET_TENANTS_CONFIG: JSON.stringify({
        'pk-alpha': {
          widgetApiKey: 'nt_pub_alpha',
          widgetSecretKey: 'nt_sec_alpha_secret',
          allowedOrigins: ['https://portal.business.vn'],
        },
      }),
    };
    mockCookieGet.mockReset();
    resetWidgetRevokedSessionStore();
  });

  afterEach(() => {
    process.env = originalEnv;
    mockCookieGet.mockReset();
    resetWidgetRevokedSessionStore();
  });

  it('returns 200 cookie mode when nt_widget_session cookie is valid and ignores customer/staff cookies', async () => {
    const config = parseCustomerSessionSecret(SECRET_V1);
    const { token } = await signWidgetSessionToken(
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

    const response = await GET(makeSessionRequest('pk-alpha'), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({
      success: true,
      data: {
        active: true,
        cookieActive: true,
        transport: 'cookie',
        session: {
          tenantCode: 'pk-alpha',
          userId: 'usr-123',
          externalMemberId: 'MEM-1',
          fullName: 'Nguyen Van Khach',
          email: 'khach@example.com',
          phoneNumber: '0901234567',
          originDomain: 'https://portal.business.vn',
          expiresAt: expect.any(Number),
        },
      },
    });
    expect(mockCookieGet).not.toHaveBeenCalledWith(CUSTOMER_COOKIE_NAMES.sessionMeta);
    expect(mockCookieGet).not.toHaveBeenCalledWith('nt_access_token');
  });

  it('falls back to X-NextTurn-Widget-Session memory mode only when nt_widget_session cookie is absent', async () => {
    const config = parseCustomerSessionSecret(SECRET_V1);
    const { token } = await signWidgetSessionToken(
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

    const response = await GET(
      makeSessionRequest('pk-alpha', { 'x-nextturn-widget-session': token }),
      { params: Promise.resolve({ tenantSlug: 'pk-alpha' }) }
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      success: true,
      data: {
        active: true,
        cookieActive: false,
        transport: 'memory',
        session: {
          tenantCode: 'pk-alpha',
          phoneNumber: '0901234567',
        },
      },
    });
  });

  it('does NOT fall back to X-NextTurn-Widget-Session when nt_widget_session cookie exists but is invalid', async () => {
    const config = parseCustomerSessionSecret(SECRET_V1);
    const { token } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-123',
        externalMemberId: 'MEM-1',
        fullName: 'Nguyen Van Khach',
        email: 'khach@example.com',
        phoneNumber: '',
        originDomain: 'https://portal.business.vn',
      },
      config
    );

    mockCookieGet.mockImplementation((name: string) =>
      name === WIDGET_SESSION_COOKIE_NAME ? { name, value: 'tampered.cookie.value' } : undefined
    );

    const response = await GET(
      makeSessionRequest('pk-alpha', { 'x-nextturn-widget-session': token }),
      { params: Promise.resolve({ tenantSlug: 'pk-alpha' }) }
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      success: false,
      errorCode: 'WIDGET_SESSION_EXPIRED',
    });
  });

  it('returns 401 WIDGET_SESSION_EXPIRED when missing, revoked, wrong tenant, or origin removed from config', async () => {
    mockCookieGet.mockReturnValue(undefined);
    const missingRes = await GET(makeSessionRequest('pk-alpha'), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    expect(missingRes.status).toBe(401);
    expect(await missingRes.json()).toMatchObject({ errorCode: 'WIDGET_SESSION_EXPIRED' });

    const config = parseCustomerSessionSecret(SECRET_V1);
    const { token, session } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-123',
        externalMemberId: 'MEM-1',
        fullName: 'Nguyen Van Khach',
        email: 'khach@example.com',
        phoneNumber: '',
        originDomain: 'https://portal.business.vn',
      },
      config
    );
    revokeWidgetSession(session.sessionId, session.expiresAt);

    mockCookieGet.mockImplementation((name: string) =>
      name === WIDGET_SESSION_COOKIE_NAME ? { name, value: token } : undefined
    );
    const revokedRes = await GET(makeSessionRequest('pk-alpha'), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    expect(revokedRes.status).toBe(401);

    resetWidgetRevokedSessionStore();
    const wrongTenantRes = await GET(makeSessionRequest('pk-beta'), {
      params: Promise.resolve({ tenantSlug: 'pk-beta' }),
    });
    expect(wrongTenantRes.status).toBe(401);

    // Origin removed from allowlist
    process.env.WIDGET_TENANTS_CONFIG = JSON.stringify({
      'pk-alpha': {
        widgetApiKey: 'nt_pub_alpha',
        widgetSecretKey: 'nt_sec_alpha_secret',
        allowedOrigins: ['https://other.business.vn'],
      },
    });
    const removedOriginRes = await GET(makeSessionRequest('pk-alpha'), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    expect(removedOriginRes.status).toBe(401);
  });

  it('rejects invalid tenantSlug, missing secret, and mismatched originDomain query', async () => {
    const badSlug = await GET(makeSessionRequest('PK_BAD'), {
      params: Promise.resolve({ tenantSlug: 'PK_BAD' }),
    });
    expect(badSlug.status).toBe(400);

    const config = parseCustomerSessionSecret(SECRET_V1);
    const { token } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-123',
        externalMemberId: 'MEM-1',
        fullName: 'Nguyen Van Khach',
        email: 'khach@example.com',
        phoneNumber: '',
        originDomain: 'https://portal.business.vn',
      },
      config
    );
    mockCookieGet.mockImplementation((name: string) =>
      name === WIDGET_SESSION_COOKIE_NAME ? { name, value: token } : undefined
    );

    const mismatchOrigin = await GET(
      new Request(
        'https://nextturn.example/api/widget/pk-alpha/session?originDomain=https://other.vn'
      ),
      { params: Promise.resolve({ tenantSlug: 'pk-alpha' }) }
    );
    expect(mismatchOrigin.status).toBe(401);

    delete process.env.CUSTOMER_SESSION_SECRET;
    const noSecret = await GET(makeSessionRequest('pk-alpha'), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    expect(noSecret.status).toBe(503);
  });
});
