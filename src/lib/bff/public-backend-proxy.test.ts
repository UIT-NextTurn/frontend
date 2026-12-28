/** @jest-environment node */

import { buildBffErrorResponse } from '@/lib/bff/envelope';
import {
  buildPublicJsonResponse,
  buildPublicProxyErrorResponse,
  proxyPublicBackend,
} from '@/lib/bff/public-backend-proxy';

const BACKEND_ORIGIN = 'http://backend.internal:8080';

const DEFAULT_MESSAGES = {
  configError: 'Nền tảng chưa sẵn sàng.',
  networkError: 'Không thể kết nối máy chủ.',
  invalidJson: 'Phản hồi không hợp lệ.',
};

describe('public-backend-proxy', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: BACKEND_ORIGIN };
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('returns a 503 transport error when backendUrl is not configured', async () => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: '' };
    const fetchSpy = jest.spyOn(global, 'fetch');

    const result = await proxyPublicBackend({
      path: '/api/v1/public/calendar/settings',
      tenantCode: 'clinic-a',
      messages: DEFAULT_MESSAGES,
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe('transport');
      const response = buildPublicProxyErrorResponse(result);
      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toMatchObject({
        success: false,
        errorCode: 'SYS_001',
        message: DEFAULT_MESSAGES.configError,
      });
    }
  });

  it('sends GET with no-store, omit credentials, X-Tenant-Code, query, and extra headers', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { ok: true } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const result = await proxyPublicBackend({
      path: '/api/v1/public/tickets/recover',
      query: { customerPhone: '0901234567', ignored: undefined },
      tenantCode: 'clinic-a',
      headers: {
        'X-Phone-Verification-Token': 'tok-123',
        Authorization: undefined,
      },
      messages: DEFAULT_MESSAGES,
    });

    expect(result).toEqual({
      ok: true,
      status: 200,
      payload: { success: true, data: { ok: true } },
      backendUrl: BACKEND_ORIGIN,
    });

    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe(`${BACKEND_ORIGIN}/api/v1/public/tickets/recover?customerPhone=0901234567`);
    expect(init?.method).toBe('GET');
    expect(init?.cache).toBe('no-store');
    expect(init?.credentials).toBe('omit');
    const headers = new Headers(init?.headers);
    expect(headers.get('accept')).toBe('application/json');
    expect(headers.get('x-tenant-code')).toBe('clinic-a');
    expect(headers.get('x-phone-verification-token')).toBe('tok-123');
    expect(headers.get('authorization')).toBeNull();
    expect(headers.get('content-type')).toBeNull();
  });

  it('omits X-Tenant-Code when tenantCode is not provided and sends JSON body for POST', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { id: '1' } }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      })
    );

    const result = await proxyPublicBackend({
      path: '/api/v1/public/example',
      method: 'POST',
      headers: { 'X-Ticket-Access-Token': 'access-1' },
      body: { holdingMinutes: 10 },
      messages: DEFAULT_MESSAGES,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.status).toBe(201);
    }

    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe(`${BACKEND_ORIGIN}/api/v1/public/example`);
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(JSON.stringify({ holdingMinutes: 10 }));
    const headers = new Headers(init?.headers);
    expect(headers.get('x-tenant-code')).toBeNull();
    expect(headers.get('content-type')).toBe('application/json');
    expect(headers.get('x-ticket-access-token')).toBe('access-1');
  });

  it('returns a 503 transport error on network failure', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('ECONNREFUSED'));

    const result = await proxyPublicBackend({
      path: '/api/v1/public/calendar/settings',
      tenantCode: 'clinic-a',
      messages: DEFAULT_MESSAGES,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe('transport');
      const response = buildPublicProxyErrorResponse(result);
      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toMatchObject({
        success: false,
        errorCode: 'SYS_001',
        message: DEFAULT_MESSAGES.networkError,
      });
    }
  });

  it.each([
    [200, 502],
    [503, 503],
  ])('maps non-JSON upstream response (HTTP %i -> BFF %i)', async (upstreamStatus, bffStatus) => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response('<html>error</html>', { status: upstreamStatus }));

    const result = await proxyPublicBackend({
      path: '/api/v1/public/calendar/settings',
      tenantCode: 'clinic-a',
      messages: DEFAULT_MESSAGES,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe('transport');
      const response = buildPublicProxyErrorResponse(result);
      expect(response.status).toBe(bffStatus);
      await expect(response.json()).resolves.toMatchObject({
        success: false,
        errorCode: 'SYS_001',
        message: DEFAULT_MESSAGES.invalidJson,
      });
    }
  });

  it('returns an upstream failure with Retry-After and supports default or custom mappers', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: false, errorCode: 'TENANT_001', message: 'raw' }), {
        status: 404,
        headers: { 'content-type': 'application/json', 'retry-after': '12' },
      })
    );

    const result = await proxyPublicBackend({
      path: '/api/v1/public/calendar/settings',
      tenantCode: 'clinic-a',
      messages: DEFAULT_MESSAGES,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe('upstream');
      if (result.kind === 'upstream') {
        expect(result.upstreamStatus).toBe(404);
        expect(result.retryAfterHeader).toBe('12');
      }

      const defaultResponse = buildPublicProxyErrorResponse(result);
      expect(defaultResponse.status).toBe(404);
      await expect(defaultResponse.json()).resolves.toMatchObject({
        success: false,
        errorCode: 'TENANT_001',
      });

      const customResponse = buildPublicProxyErrorResponse(result, () =>
        buildBffErrorResponse(418, 'CUSTOM_001', 'Custom mapped')
      );
      expect(customResponse.status).toBe(418);
      await expect(customResponse.json()).resolves.toMatchObject({
        success: false,
        errorCode: 'CUSTOM_001',
        message: 'Custom mapped',
      });
    }
  });

  it('wraps success data with Cache-Control: no-store via buildPublicJsonResponse', async () => {
    const response = buildPublicJsonResponse({ items: [1, 2] }, 201);
    expect(response.status).toBe(201);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      success: true,
      data: { items: [1, 2] },
    });
  });
});
