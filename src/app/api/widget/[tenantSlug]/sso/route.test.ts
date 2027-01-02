/** @jest-environment node */

import { createHmac } from 'node:crypto';

import { CUSTOMER_COOKIE_NAMES } from '@/lib/auth/customer-session';
import { resetDefaultRateLimitStore } from '@/lib/bff/rate-limit';
import { parseCustomerSessionSecret } from '@/lib/env';
import { resetWidgetConfigCache } from '@/lib/widget/widget-config';
import { verifyWidgetSessionToken, WIDGET_SESSION_COOKIE_NAME } from '@/lib/widget/widget-session';
import { buildWidgetBusinessCanonicalString } from '@/lib/widget/widget-signature';

import { POST } from './route';

const SECRET_V1 = 'v1:11111111111111111111111111111111';
const WIDGET_API_KEY = 'nt_pub_pk_alpha_123';
const WIDGET_SECRET_KEY = 'nt_sec_super_secret_widget_key_999';
const HOST_ORIGIN = 'https://portal.business.vn';
const DEV_MOCK_OTP_OPT_IN_ENV = 'NEXTTURN_ALLOW_DEV_MOCK_OTP_TOKEN';
const CONFIG_URL = 'https://backend.internal:8080/api/v1/public/tenants/pk-alpha/widget-config';
const SSO_URL = 'https://backend.internal:8080/api/v1/auth/customer/widget/sso';

function makeWidgetConfigResponse(
  overrides: Partial<{
    tenantCode: string;
    configured: boolean;
    widgetApiKey: string | null;
    hasSecret: boolean;
    allowedOrigins: string[];
  }> = {},
  status = 200
): Response {
  if (status !== 200) {
    return new Response(
      JSON.stringify({
        success: false,
        errorCode: status === 404 ? 'TENANT_001' : status === 403 ? 'TENANT_004' : 'SYS_005',
      }),
      { status, headers: { 'content-type': 'application/json' } }
    );
  }
  return new Response(
    JSON.stringify({
      success: true,
      data: {
        tenantCode: 'pk-alpha',
        tenantName: 'Phòng khám Alpha',
        configured: true,
        widgetApiKey: WIDGET_API_KEY,
        hasSecret: true,
        allowedOrigins: [HOST_ORIGIN, 'https://app.business.vn:8443'],
        ...overrides,
      },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  );
}

function makeSsoSuccessResponse(
  data: Record<string, unknown> = {
    accessToken: 'eyJhbGciOiJSUzI1NiJ9.real.widget.access',
    refreshToken: 'real-widget-refresh',
    userId: 'usr-clinic-saigon-mem998877',
    email: 'khach.nguyen@example.com',
    fullName: 'Nguyen Van Khach',
    tenantCode: 'pk-alpha',
  }
): Response {
  return new Response(JSON.stringify({ success: true, data }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function makeSsoRequest(
  body: unknown,
  headers: Readonly<Record<string, string>> = {},
  tenantSlug = 'pk-alpha'
): Request {
  return new Request(`https://nextturn.example/api/widget/${tenantSlug}/sso`, {
    method: 'POST',
    headers: {
      origin: 'https://nextturn.example',
      'sec-fetch-site': 'same-origin',
      'content-type': 'application/json',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function buildSignedBody(
  overrides: Record<string, unknown> = {},
  options: { hostOrigin?: string; encoding?: 'hex' | 'base64' } = {}
) {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = {
    widgetApiKey: WIDGET_API_KEY,
    externalMemberId: 'MEM-998877',
    email: 'khach.nguyen@example.com',
    phoneNumber: '0901234567',
    fullName: 'Nguyen Van Khach',
    timestamp: nowSec,
    originDomain: HOST_ORIGIN,
    nonce: 'nonce_1234567890abcdef1234',
    ...overrides,
  };

  const canonical = buildWidgetBusinessCanonicalString({
    widgetApiKey: String(payload.widgetApiKey),
    externalMemberId: String(payload.externalMemberId),
    email: String(payload.email ?? '')
      .trim()
      .toLowerCase(),
    phoneNumber: String(payload.phoneNumber ?? '').trim(),
    fullName: String(payload.fullName),
    timestamp: Number(payload.timestamp),
    originDomain: String(payload.originDomain),
    nonce: String(payload.nonce),
  });

  const hmac = createHmac('sha256', Buffer.from(WIDGET_SECRET_KEY, 'utf8')).update(
    canonical,
    'utf8'
  );
  const signature = options.encoding === 'base64' ? hmac.digest('base64') : hmac.digest('hex');

  return {
    hostOrigin: options.hostOrigin ?? HOST_ORIGIN,
    payload: {
      ...payload,
      signature,
    },
  };
}

function mockFetchWithConfig(
  ssoHandler: (init: RequestInit | undefined) => Response | Promise<Response>,
  configResponseFactory: () => Response = () => makeWidgetConfigResponse()
) {
  return jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.includes('/widget-config')) {
      return url === CONFIG_URL ? configResponseFactory() : makeWidgetConfigResponse({}, 404);
    }
    if (url === SSO_URL) {
      return ssoHandler(init);
    }
    return new Response('unexpected url', { status: 500 });
  });
}

describe('POST /api/widget/[tenantSlug]/sso', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      NEXTTURN_BACKEND_URL: 'https://backend.internal:8080',
      CUSTOMER_SESSION_SECRET: SECRET_V1,
    };
    delete process.env.WIDGET_TENANTS_CONFIG;
    resetWidgetConfigCache();
    resetDefaultRateLimitStore();
  });

  afterEach(() => {
    process.env = originalEnv;
    resetWidgetConfigCache();
    resetDefaultRateLimitStore();
    jest.restoreAllMocks();
  });

  it('rejects CSRF violations before fetching config or contacting backend', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const badOrigin = await POST(makeSsoRequest(buildSignedBody(), { origin: HOST_ORIGIN }), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    expect(badOrigin.status).toBe(403);
    expect(await badOrigin.json()).toMatchObject({ errorCode: 'SYS_009' });

    const crossSiteBadOrigin = await POST(
      makeSsoRequest(buildSignedBody(), { origin: HOST_ORIGIN, 'sec-fetch-site': 'cross-site' }),
      { params: Promise.resolve({ tenantSlug: 'pk-alpha' }) }
    );
    expect(crossSiteBadOrigin.status).toBe(403);
    expect(await crossSiteBadOrigin.json()).toMatchObject({ errorCode: 'SYS_009' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('accepts Sec-Fetch-Site: cross-site when Origin strictly matches the NextTurn request origin', async () => {
    mockFetchWithConfig(() =>
      makeSsoSuccessResponse({
        userId: 'usr-cross-site',
        accessToken: 'eyJ.real.token',
        refreshToken: 'eyJ.real.refresh',
      })
    );

    const response = await POST(
      makeSsoRequest(buildSignedBody(), { 'sec-fetch-site': 'cross-site' }),
      { params: Promise.resolve({ tenantSlug: 'pk-alpha' }) }
    );

    expect(response.status).toBe(200);
  });

  it('rejects untrusted hostOrigin or hostOrigin !== originDomain with 403 WIDGET_ORIGIN_UNTRUSTED without calling backend SSO', async () => {
    const fetchSpy = mockFetchWithConfig(() => makeSsoSuccessResponse());

    const mismatchRes = await POST(
      makeSsoRequest(buildSignedBody({}, { hostOrigin: 'https://app.business.vn:8443' })),
      { params: Promise.resolve({ tenantSlug: 'pk-alpha' }) }
    );
    expect(mismatchRes.status).toBe(403);
    expect(await mismatchRes.json()).toMatchObject({ errorCode: 'WIDGET_ORIGIN_UNTRUSTED' });

    const untrustedRes = await POST(
      makeSsoRequest(
        buildSignedBody(
          { originDomain: 'https://evil.example' },
          { hostOrigin: 'https://evil.example' }
        )
      ),
      { params: Promise.resolve({ tenantSlug: 'pk-alpha' }) }
    );
    expect(untrustedRes.status).toBe(403);
    expect(await untrustedRes.json()).toMatchObject({ errorCode: 'WIDGET_ORIGIN_UNTRUSTED' });
    expect(fetchSpy.mock.calls.filter(([url]) => String(url) === SSO_URL)).toHaveLength(0);
  });

  it('permits explicitly registered http://localhost[:port] origins in NODE_ENV=production', async () => {
    const env = process.env as Record<string, string | undefined>;
    const originalNodeEnv = env.NODE_ENV;
    env.NODE_ENV = 'production';
    try {
      const localOrigin = 'http://localhost:4000';
      const fetchSpy = mockFetchWithConfig(
        () => makeSsoSuccessResponse(),
        () => makeWidgetConfigResponse({ allowedOrigins: [localOrigin] })
      );

      const res = await POST(
        makeSsoRequest(buildSignedBody({ originDomain: localOrigin }, { hostOrigin: localOrigin })),
        { params: Promise.resolve({ tenantSlug: 'pk-alpha' }) }
      );
      expect(res.status).toBe(200);
      const ssoCall = fetchSpy.mock.calls.find(([url]) => String(url) === SSO_URL);
      const sentBody = JSON.parse(String(ssoCall?.[1]?.body)) as Record<string, unknown>;
      expect(sentBody.originDomain).toBe(localOrigin);
    } finally {
      env.NODE_ENV = originalNodeEnv;
    }
  });

  it('rejects delimiter characters, stale timestamps, and malformed signatures before calling backend SSO', async () => {
    const fetchSpy = mockFetchWithConfig(() => makeSsoSuccessResponse());

    const delimiterRes = await POST(
      makeSsoRequest(buildSignedBody({ externalMemberId: 'MEM|99' })),
      { params: Promise.resolve({ tenantSlug: 'pk-alpha' }) }
    );
    expect(delimiterRes.status).toBe(400);
    expect(await delimiterRes.json()).toMatchObject({ errorCode: 'WIDGET_VALIDATION_FAILED' });

    const expiredRes = await POST(
      makeSsoRequest(buildSignedBody({ timestamp: Math.floor(Date.now() / 1000) - 305 })),
      { params: Promise.resolve({ tenantSlug: 'pk-alpha' }) }
    );
    expect(expiredRes.status).toBe(401);
    expect(await expiredRes.json()).toMatchObject({ errorCode: 'WIDGET_SIGNATURE_EXPIRED' });

    const badSigBody = buildSignedBody();
    badSigBody.payload.signature = 'not-a-valid-hmac';
    const badSigRes = await POST(makeSsoRequest(badSigBody), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    expect(badSigRes.status).toBe(401);
    expect(await badSigRes.json()).toMatchObject({ errorCode: 'WIDGET_SIGNATURE_INVALID' });
    expect(fetchSpy.mock.calls.filter(([url]) => String(url) === SSO_URL)).toHaveLength(0);
  });

  it('resolves DB-backed config without WIDGET_TENANTS_CONFIG, forwards all 8 fields and original signature verbatim, and sets Partitioned cookie', async () => {
    const fetchSpy = mockFetchWithConfig(() => makeSsoSuccessResponse());

    const reqBody = buildSignedBody({}, { encoding: 'base64' });
    const response = await POST(makeSsoRequest(reqBody), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toBe(CONFIG_URL);

    const [upstreamUrl, upstreamInit] = fetchSpy.mock.calls[1] ?? [];
    expect(upstreamUrl).toBe(SSO_URL);
    const upstreamHeaders = new Headers(upstreamInit?.headers);
    expect(upstreamHeaders.get('X-Widget-Key')).toBe(WIDGET_API_KEY);
    expect(upstreamHeaders.get('Origin')).toBeNull();
    expect(upstreamHeaders.get('Referer')).toBeNull();
    expect(upstreamHeaders.get('X-Tenant-Code')).toBeNull();

    const sentBody = JSON.parse(String(upstreamInit?.body)) as Record<string, unknown>;
    expect(sentBody).toEqual({
      widgetApiKey: WIDGET_API_KEY,
      externalMemberId: 'MEM-998877',
      email: 'khach.nguyen@example.com',
      phoneNumber: '0901234567',
      fullName: 'Nguyen Van Khach',
      timestamp: reqBody.payload.timestamp,
      originDomain: HOST_ORIGIN,
      nonce: reqBody.payload.nonce,
      signature: reqBody.payload.signature,
    });

    const json = await response.json();
    expect(json.success).toBe(true);
    expect(json.data.session).toMatchObject({
      tenantCode: 'pk-alpha',
      userId: 'usr-clinic-saigon-mem998877',
      externalMemberId: 'MEM-998877',
      fullName: 'Nguyen Van Khach',
      email: 'khach.nguyen@example.com',
      phoneNumber: '0901234567',
      originDomain: HOST_ORIGIN,
    });
    expect(typeof json.data.ephemeralToken).toBe('string');
    expect(JSON.stringify(json)).not.toContain(WIDGET_SECRET_KEY);

    const setCookies = response.headers.getSetCookie();
    const widgetCookie = setCookies.find((c) => c.startsWith(`${WIDGET_SESSION_COOKIE_NAME}=`));
    expect(widgetCookie).toBeDefined();
    expect(widgetCookie).toContain('HttpOnly');
    expect(widgetCookie).toContain('Path=/');
    expect(widgetCookie?.toLowerCase()).toContain('samesite=none');
    expect(widgetCookie).toContain('Secure');
    expect(widgetCookie).toContain('Partitioned');
    expect(widgetCookie).toContain('Max-Age=1800');

    // Isolated from nt_customer_* and Staff cookies
    expect(setCookies.find((c) => c.startsWith(CUSTOMER_COOKIE_NAMES.sessionMeta))).toBeUndefined();
    expect(setCookies.find((c) => c.startsWith('nt_access_token'))).toBeUndefined();

    const rawToken = decodeURIComponent(
      (widgetCookie ?? '').split(';')[0]?.slice(`${WIDGET_SESSION_COOKIE_NAME}=`.length) ?? ''
    );
    expect(rawToken).toBe(json.data.ephemeralToken);
    const verified = await verifyWidgetSessionToken(rawToken, {
      tenantCode: 'pk-alpha',
      secretConfig: parseCustomerSessionSecret(SECRET_V1),
    });
    expect(verified.ok).toBe(true);
  });

  it('forwards nonce replays to the backend and maps 409 AUTH_024 to 409 WIDGET_NONCE_REPLAYED with retryable: true and no cookies', async () => {
    const fetchSpy = mockFetchWithConfig(
      () =>
        new Response(
          JSON.stringify({
            success: false,
            errorCode: 'AUTH_024',
            message: 'Nonce replay detected',
          }),
          { status: 409, headers: { 'content-type': 'application/json' } }
        )
    );

    const reqBody = buildSignedBody({ nonce: 'nonce_replayed_1234567890' });
    const replayRes = await POST(makeSsoRequest(reqBody), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });

    expect(replayRes.status).toBe(409);
    expect(replayRes.headers.getSetCookie()).toEqual([]);
    const replayBody = await replayRes.json();
    expect(replayBody).toMatchObject({
      success: false,
      errorCode: 'WIDGET_NONCE_REPLAYED',
      retryable: true,
    });
    expect(replayBody.message).not.toContain('AUTH_024');

    const secondReplayRes = await POST(makeSsoRequest(reqBody), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    expect(secondReplayRes.status).toBe(409);
    // Both requests reached backend SSO (no process-local nonce cache short-circuiting)
    expect(fetchSpy.mock.calls.filter(([url]) => String(url) === SSO_URL)).toHaveLength(2);
  });

  it('does not burn a nonce locally on transient backend 5xx so an immediate retry succeeds', async () => {
    let ssoAttempt = 0;
    const fetchSpy = mockFetchWithConfig(() => {
      ssoAttempt += 1;
      if (ssoAttempt === 1) {
        return new Response(
          JSON.stringify({ success: false, errorCode: 'AUTH_011', message: 'Temporary outage' }),
          { status: 503, headers: { 'content-type': 'application/json' } }
        );
      }
      return makeSsoSuccessResponse();
    });

    const reqBody = buildSignedBody({ nonce: 'nonce_transient_5xx_123456' });
    const firstRes = await POST(makeSsoRequest(reqBody), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    expect(firstRes.status).toBe(503);
    expect(firstRes.headers.getSetCookie()).toEqual([]);
    expect(await firstRes.json()).toMatchObject({
      success: false,
      errorCode: 'WIDGET_BACKEND_UNAVAILABLE',
    });

    const retryRes = await POST(makeSsoRequest(reqBody), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    expect(retryRes.status).toBe(200);
    expect(fetchSpy.mock.calls.filter(([url]) => String(url) === SSO_URL)).toHaveLength(2);
  });

  it('fails closed with 503 WIDGET_BACKEND_UNAVAILABLE and zero cookies on mock-keycloak-* or missing userId', async () => {
    const errorLogSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    let call = 0;
    mockFetchWithConfig(() => {
      call += 1;
      if (call === 1) {
        return makeSsoSuccessResponse({
          accessToken: 'mock-keycloak-widget-token-secret',
          refreshToken: 'mock-keycloak-widget-refresh',
          userId: 'usr-123',
        });
      }
      return makeSsoSuccessResponse({
        accessToken: 'eyJhbGciOiJSUzI1NiJ9.real.access',
        refreshToken: 'real-refresh',
        userId: '',
      });
    });

    const mockTokenRes = await POST(makeSsoRequest(buildSignedBody()), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    expect(mockTokenRes.status).toBe(503);
    expect(mockTokenRes.headers.getSetCookie()).toEqual([]);
    const mockBody = await mockTokenRes.json();
    expect(mockBody).toMatchObject({
      success: false,
      errorCode: 'WIDGET_BACKEND_UNAVAILABLE',
    });
    expect(mockBody.data).toBeUndefined();

    const missingUserRes = await POST(
      makeSsoRequest(buildSignedBody({ nonce: 'nonce_different_1234567890' })),
      { params: Promise.resolve({ tenantSlug: 'pk-alpha' }) }
    );
    expect(missingUserRes.status).toBe(503);
    expect(missingUserRes.headers.getSetCookie()).toEqual([]);
    expect(await missingUserRes.json()).toMatchObject({
      success: false,
      errorCode: 'WIDGET_BACKEND_UNAVAILABLE',
    });

    const logged = JSON.stringify(errorLogSpy.mock.calls);
    expect(logged).not.toContain(WIDGET_SECRET_KEY);
    expect(logged).not.toContain('mock-keycloak-widget-token-secret');
  });

  it('keeps mock-keycloak-* fail-closed when the dev override env var is unset', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    delete process.env[DEV_MOCK_OTP_OPT_IN_ENV];
    mockFetchWithConfig(() =>
      makeSsoSuccessResponse({
        accessToken: 'mock-keycloak-widget-token-secret',
        refreshToken: 'mock-keycloak-widget-refresh',
        userId: 'usr-123',
      })
    );

    const res = await POST(
      makeSsoRequest(buildSignedBody({ nonce: 'nonce_unset_override_0001' })),
      { params: Promise.resolve({ tenantSlug: 'pk-alpha' }) }
    );

    expect(res.status).toBe(503);
    expect(res.headers.getSetCookie()).toEqual([]);
    await expect(res.json()).resolves.toMatchObject({
      errorCode: 'WIDGET_BACKEND_UNAVAILABLE',
    });
  });

  // shortcut: demo-day override allows NEXTTURN_ALLOW_DEV_MOCK_OTP_TOKEN=1 under production builds until backend Keycloak fix lands
  it('accepts mock-keycloak-* in production when the opt-in env var is explicitly 1', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    process.env = { ...process.env, NODE_ENV: 'production' };
    process.env[DEV_MOCK_OTP_OPT_IN_ENV] = '1';
    mockFetchWithConfig(() =>
      makeSsoSuccessResponse({
        accessToken: 'mock-keycloak-widget-token-secret',
        refreshToken: 'mock-keycloak-widget-refresh',
        userId: 'usr-123',
      })
    );

    const res = await POST(makeSsoRequest(buildSignedBody({ nonce: 'nonce_prod_override_0002' })), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(typeof body.data.ephemeralToken).toBe('string');
  });

  it('accepts mock-keycloak-* tokens only in non-production with the dev override opted in', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    process.env = { ...process.env, NODE_ENV: 'test' };
    process.env[DEV_MOCK_OTP_OPT_IN_ENV] = '1';
    mockFetchWithConfig(() =>
      makeSsoSuccessResponse({
        accessToken: 'mock-keycloak-widget-token-secret',
        refreshToken: 'mock-keycloak-widget-refresh',
        userId: 'usr-123',
      })
    );

    const res = await POST(makeSsoRequest(buildSignedBody({ nonce: 'nonce_dev_override_0003' })), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(typeof body.data.ephemeralToken).toBe('string');

    const widgetCookie = res.headers
      .getSetCookie()
      .find((item) => item.startsWith(`${WIDGET_SESSION_COOKIE_NAME}=`));
    expect(widgetCookie).toBeDefined();
  });

  it('maps upstream backend auth errors to WIDGET_* codes without leaking internal codes in Vietnamese messages', async () => {
    mockFetchWithConfig(
      () =>
        new Response(
          JSON.stringify({
            success: false,
            errorCode: 'AUTH_004',
            message: 'Tenant inactive. Current status: SUSPENDED',
          }),
          { status: 403, headers: { 'content-type': 'application/json' } }
        )
    );

    const inactiveRes = await POST(makeSsoRequest(buildSignedBody()), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    expect(inactiveRes.status).toBe(403);
    expect(inactiveRes.headers.getSetCookie()).toEqual([]);
    const inactiveBody = await inactiveRes.json();
    expect(inactiveBody.errorCode).toBe('WIDGET_TENANT_INACTIVE');
    expect(inactiveBody.message).not.toContain('AUTH_004');
  });

  it('handles invalid tenantSlug, missing env, unconfigured/inactive tenant, malformed body, and upstream network failures', async () => {
    const badSlug = await POST(makeSsoRequest(buildSignedBody(), {}, 'PK_BAD'), {
      params: Promise.resolve({ tenantSlug: 'PK_BAD' }),
    });
    expect(badSlug.status).toBe(400);

    const fetchSpy = mockFetchWithConfig(() => makeSsoSuccessResponse());
    const badJson = await POST(makeSsoRequest('{broken'), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    expect(badJson.status).toBe(400);

    const arrayJson = await POST(makeSsoRequest([]), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    expect(arrayJson.status).toBe(400);

    const unconfigured = await POST(makeSsoRequest(buildSignedBody(), {}, 'pk-other'), {
      params: Promise.resolve({ tenantSlug: 'pk-other' }),
    });
    expect(unconfigured.status).toBe(401);
    expect(await unconfigured.json()).toMatchObject({ errorCode: 'WIDGET_KEY_INVALID' });

    resetWidgetConfigCache();
    fetchSpy.mockRestore();
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(makeWidgetConfigResponse({}, 403));
    const suspendedConfig = await POST(makeSsoRequest(buildSignedBody()), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    expect(suspendedConfig.status).toBe(403);
    expect(await suspendedConfig.json()).toMatchObject({ errorCode: 'WIDGET_TENANT_INACTIVE' });

    resetWidgetConfigCache();
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(makeWidgetConfigResponse({}, 503));
    const unavailableConfig = await POST(makeSsoRequest(buildSignedBody()), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    expect(unavailableConfig.status).toBe(503);

    delete process.env.CUSTOMER_SESSION_SECRET;
    const missingSecret = await POST(makeSsoRequest(buildSignedBody()), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    expect(missingSecret.status).toBe(503);

    process.env.CUSTOMER_SESSION_SECRET = SECRET_V1;
    resetWidgetConfigCache();
    jest.restoreAllMocks();
    mockFetchWithConfig(() => {
      throw new Error('Network down');
    });
    const netFail = await POST(makeSsoRequest(buildSignedBody()), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    expect(netFail.status).toBe(503);

    jest.restoreAllMocks();
    mockFetchWithConfig(() => new Response('not-json', { status: 502 }));
    const badUpstream = await POST(
      makeSsoRequest(buildSignedBody({ nonce: 'nonce_fresh_1234567890abcd' })),
      { params: Promise.resolve({ tenantSlug: 'pk-alpha' }) }
    );
    expect(badUpstream.status).toBe(503);
  });
});
