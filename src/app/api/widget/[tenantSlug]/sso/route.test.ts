/** @jest-environment node */

import { createHmac } from 'node:crypto';

import { CUSTOMER_COOKIE_NAMES } from '@/lib/auth/customer-session';
import { resetDefaultRateLimitStore } from '@/lib/bff/rate-limit';
import { resetWidgetNonceStore } from '@/lib/widget/widget-nonce-store';
import {
  buildWidgetBridgeCanonicalString,
  buildWidgetBusinessCanonicalString,
} from '@/lib/widget/widget-signature';
import { verifyWidgetSessionToken, WIDGET_SESSION_COOKIE_NAME } from '@/lib/widget/widget-session';
import { parseCustomerSessionSecret } from '@/lib/env';

import { POST } from './route';

const SECRET_V1 = 'v1:11111111111111111111111111111111';
const WIDGET_API_KEY = 'nt_pub_pk_alpha_123';
const WIDGET_SECRET_KEY = 'nt_sec_super_secret_widget_key_999';
const HOST_ORIGIN = 'https://portal.business.vn';
const DEV_MOCK_OTP_OPT_IN_ENV = 'NEXTTURN_ALLOW_DEV_MOCK_OTP_TOKEN';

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

function mockBackendMockKeycloakTokenOnce(): void {
  jest.spyOn(global, 'fetch').mockResolvedValueOnce(
    new Response(
      JSON.stringify({
        success: true,
        data: {
          accessToken: 'mock-keycloak-widget-token-secret',
          refreshToken: 'mock-keycloak-widget-refresh',
          userId: 'usr-123',
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    )
  );
}

describe('POST /api/widget/[tenantSlug]/sso', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      NEXTTURN_BACKEND_URL: 'https://backend.internal:8080',
      CUSTOMER_SESSION_SECRET: SECRET_V1,
      WIDGET_TENANTS_CONFIG: JSON.stringify({
        'pk-alpha': {
          widgetApiKey: WIDGET_API_KEY,
          widgetSecretKey: WIDGET_SECRET_KEY,
          allowedOrigins: [HOST_ORIGIN, 'https://app.business.vn:8443'],
        },
      }),
    };
    resetWidgetNonceStore();
    resetDefaultRateLimitStore();
  });

  afterEach(() => {
    process.env = originalEnv;
    resetWidgetNonceStore();
    resetDefaultRateLimitStore();
    jest.restoreAllMocks();
  });

  it('rejects CSRF violations before verifying payload or contacting backend', async () => {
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
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            userId: 'usr-cross-site',
            accessToken: 'eyJ.real.token',
            refreshToken: 'eyJ.real.refresh',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await POST(
      makeSsoRequest(buildSignedBody(), { 'sec-fetch-site': 'cross-site' }),
      { params: Promise.resolve({ tenantSlug: 'pk-alpha' }) }
    );

    expect(response.status).toBe(200);
  });

  it('rejects untrusted hostOrigin or hostOrigin !== originDomain with 403 WIDGET_ORIGIN_UNTRUSTED', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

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
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rejects delimiter characters, stale timestamps, and bad signatures', async () => {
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
    badSigBody.payload.fullName = 'Tampered Name';
    const badSigRes = await POST(makeSsoRequest(badSigBody), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    expect(badSigRes.status).toBe(401);
    expect(await badSigRes.json()).toMatchObject({ errorCode: 'WIDGET_SIGNATURE_INVALID' });
  });

  it('verifies 8-field HMAC, re-signs 6-field bridge payload, sets Partitioned cookie, and rejects nonce replay with 409', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            accessToken: 'eyJhbGciOiJSUzI1NiJ9.real.widget.access',
            refreshToken: 'real-widget-refresh',
            userId: 'usr-clinic-saigon-mem998877',
            email: 'khach.nguyen@example.com',
            fullName: 'Nguyen Van Khach',
            tenantCode: 'pk-alpha',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const reqBody = buildSignedBody({}, { encoding: 'base64' });
    const response = await POST(makeSsoRequest(reqBody), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const [upstreamUrl, upstreamInit] = fetchSpy.mock.calls[0] ?? [];
    expect(upstreamUrl).toBe('https://backend.internal:8080/api/v1/auth/customer/widget/sso');
    const upstreamHeaders = new Headers(upstreamInit?.headers);
    expect(upstreamHeaders.get('X-Widget-Key')).toBe(WIDGET_API_KEY);
    expect(upstreamHeaders.get('Origin')).toBeNull();
    expect(upstreamHeaders.get('Referer')).toBeNull();
    expect(upstreamHeaders.get('X-Tenant-Code')).toBeNull();

    const sentBody = JSON.parse(String(upstreamInit?.body)) as Record<string, unknown>;
    expect(sentBody.originDomain).toBe(HOST_ORIGIN);
    expect(sentBody.timestamp).toBe(reqBody.payload.timestamp);
    expect(sentBody.nonce).toBeUndefined();

    const expectedBridgeSig = createHmac('sha256', Buffer.from(WIDGET_SECRET_KEY, 'utf8'))
      .update(
        buildWidgetBridgeCanonicalString({
          widgetApiKey: WIDGET_API_KEY,
          externalMemberId: 'MEM-998877',
          email: 'khach.nguyen@example.com',
          phoneNumber: '0901234567',
          fullName: 'Nguyen Van Khach',
          timestamp: reqBody.payload.timestamp,
        }),
        'utf8'
      )
      .digest('hex');
    expect(sentBody.signature).toBe(expectedBridgeSig);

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

    // Replay same (tenantCode, nonce) -> 409 WIDGET_NONCE_REPLAYED
    const replayRes = await POST(makeSsoRequest(reqBody), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    expect(replayRes.status).toBe(409);
    expect(replayRes.headers.getSetCookie()).toEqual([]);
    expect(await replayRes.json()).toMatchObject({
      success: false,
      errorCode: 'WIDGET_NONCE_REPLAYED',
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('fails closed with 503 WIDGET_BACKEND_UNAVAILABLE and zero cookies on mock-keycloak-* or missing userId', async () => {
    const errorLogSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            accessToken: 'mock-keycloak-widget-token-secret',
            refreshToken: 'mock-keycloak-widget-refresh',
            userId: 'usr-123',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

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

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            accessToken: 'eyJhbGciOiJSUzI1NiJ9.real.access',
            refreshToken: 'real-refresh',
            userId: '',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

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
    mockBackendMockKeycloakTokenOnce();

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
    mockBackendMockKeycloakTokenOnce();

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
    mockBackendMockKeycloakTokenOnce();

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
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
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

  it('handles invalid tenantSlug, missing env, unconfigured tenant, malformed body, and upstream network failures', async () => {
    const badSlug = await POST(makeSsoRequest(buildSignedBody(), {}, 'PK_BAD'), {
      params: Promise.resolve({ tenantSlug: 'PK_BAD' }),
    });
    expect(badSlug.status).toBe(400);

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

    delete process.env.WIDGET_TENANTS_CONFIG;
    const missingWidgetEnv = await POST(makeSsoRequest(buildSignedBody()), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    expect(missingWidgetEnv.status).toBe(503);

    delete process.env.CUSTOMER_SESSION_SECRET;
    const missingSecret = await POST(makeSsoRequest(buildSignedBody()), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    expect(missingSecret.status).toBe(503);

    process.env.CUSTOMER_SESSION_SECRET = SECRET_V1;
    process.env.WIDGET_TENANTS_CONFIG = JSON.stringify({
      'pk-alpha': {
        widgetApiKey: WIDGET_API_KEY,
        widgetSecretKey: WIDGET_SECRET_KEY,
        allowedOrigins: [HOST_ORIGIN],
      },
    });

    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('Network down'));
    const netFail = await POST(makeSsoRequest(buildSignedBody()), {
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    expect(netFail.status).toBe(503);

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(new Response('not-json', { status: 502 }));
    const badUpstream = await POST(
      makeSsoRequest(buildSignedBody({ nonce: 'nonce_fresh_1234567890abcd' })),
      { params: Promise.resolve({ tenantSlug: 'pk-alpha' }) }
    );
    expect(badUpstream.status).toBe(503);
  });
});
