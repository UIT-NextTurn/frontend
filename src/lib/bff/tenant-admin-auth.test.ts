/** @jest-environment node */

import {
  proxyTenantBackend,
  proxyTenantBackendDownload,
  requireTenantAdminSession,
} from './tenant-admin-auth';

const mockCookieGet = jest.fn();
const mockCookieSet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
    set: mockCookieSet,
  })),
}));

function stubCookies(values: Record<string, string | undefined>) {
  mockCookieGet.mockImplementation((name: string) => {
    const value = values[name];
    return value === undefined ? undefined : { name, value };
  });
}

function buildRefreshSuccessResponse(overrides: Record<string, unknown> = {}) {
  return new Response(
    JSON.stringify({
      success: true,
      data: {
        accessToken: 'refreshed-ta-jwt',
        refreshToken: 'refreshed-ta-rt',
        expiresIn: 300,
        refreshExpiresIn: 1800,
        userId: 'ta-1',
        email: 'admin@pk-alpha.vn',
        fullName: 'Nguyễn Văn An',
        roles: ['TENANT_ADMIN'],
        primaryRole: 'TENANT_ADMIN',
        tenantCode: 'pk-alpha',
        ...overrides,
      },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  );
}

describe('tenant-admin-auth session refresh and 401 retry', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: 'http://backend.internal:8080' };
    mockCookieGet.mockReset();
    mockCookieSet.mockReset();
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('refreshes missing nt_access_token using nt_refresh_token and persists rotated cookies', async () => {
    stubCookies({ nt_refresh_token: 'valid-ta-rt' });
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(buildRefreshSuccessResponse({ accessToken: 'ta-jwt-from-refresh' }));

    const result = await requireTenantAdminSession(
      new Request('http://localhost:3000/api/tenant/services')
    );

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.accessToken).toBe('ta-jwt-from-refresh');
      expect(result.tenantCode).toBe('pk-alpha');
    }
    expect(mockCookieSet).toHaveBeenCalledWith(
      'nt_access_token',
      'ta-jwt-from-refresh',
      expect.objectContaining({ httpOnly: true, sameSite: 'lax', maxAge: 300 })
    );
    expect(mockCookieSet).toHaveBeenCalledWith(
      'nt_refresh_token',
      'refreshed-ta-rt',
      expect.objectContaining({ httpOnly: true, sameSite: 'lax', maxAge: 1800 })
    );
  });

  it('clears cookies and returns 401 SYS_008 when refresh is rejected with 401 or 403', async () => {
    stubCookies({ nt_refresh_token: 'revoked-ta-rt' });
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: false, errorCode: 'AUTH_008' }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      })
    );

    const result = await requireTenantAdminSession(
      new Request('http://localhost:3000/api/tenant/services')
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(401);
      expect((await result.response.json()).errorCode).toBe('SYS_008');
      expect(result.response.headers.getSetCookie().join('\n')).toContain('Max-Age=0');
    }
    expect(mockCookieSet).toHaveBeenCalledWith(
      'nt_refresh_token',
      '',
      expect.objectContaining({ maxAge: 0 })
    );
  });

  it('preserves cookies and returns 503 SYS_001 on transient backend refresh outage', async () => {
    stubCookies({ nt_refresh_token: 'valid-ta-rt-503' });
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: false, errorCode: 'AUTH_011' }), {
        status: 503,
        headers: { 'content-type': 'application/json' },
      })
    );

    const result = await requireTenantAdminSession(
      new Request('http://localhost:3000/api/tenant/services')
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(503);
      expect(result.response.headers.getSetCookie()).toHaveLength(0);
    }
    expect(mockCookieSet).not.toHaveBeenCalled();
  });

  it('refreshes once and retries proxyTenantBackend transparently on upstream 401', async () => {
    stubCookies({ nt_refresh_token: 'clock-skew-rt' });
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'SYS_008' }), { status: 401 })
      )
      .mockResolvedValueOnce(buildRefreshSuccessResponse({ accessToken: 'retry-ta-jwt' }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: [{ id: 'svc-1' }] }), { status: 200 })
      );

    const result = await proxyTenantBackend({
      path: '/api/v1/services',
      method: 'GET',
      accessToken: 'stale-in-flight-jwt',
      tenantCode: 'pk-alpha',
    });

    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(result).toEqual({
      ok: true,
      status: 200,
      payload: { success: true, data: [{ id: 'svc-1' }] },
    });
    const retryHeaders = new Headers(fetchSpy.mock.calls[2]?.[1]?.headers);
    expect(retryHeaders.get('authorization')).toBe('Bearer retry-ta-jwt');
    expect(mockCookieSet).toHaveBeenCalledWith(
      'nt_access_token',
      'retry-ta-jwt',
      expect.objectContaining({ httpOnly: true })
    );
  });

  it('refreshes once and retries proxyTenantBackendDownload transparently on upstream 401', async () => {
    stubCookies({ nt_refresh_token: 'download-skew-rt' });
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'SYS_008' }), { status: 401 })
      )
      .mockResolvedValueOnce(buildRefreshSuccessResponse({ accessToken: 'retry-download-jwt' }))
      .mockResolvedValueOnce(
        new Response('col1,col2\n1,2\n', {
          status: 200,
          headers: {
            'content-type': 'text/csv',
            'content-disposition': 'attachment; filename="report.csv"',
          },
        })
      );

    const result = await proxyTenantBackendDownload({
      path: '/api/v1/analytics/export',
      accessToken: 'stale-download-jwt',
      tenantCode: 'pk-alpha',
    });

    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.contentType).toBe('text/csv');
    }
  });

  it('never retries more than once if the retried upstream call also returns 401', async () => {
    stubCookies({ nt_refresh_token: 'double-401-rt' });
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'SYS_008' }), { status: 401 })
      )
      .mockResolvedValueOnce(buildRefreshSuccessResponse({ accessToken: 'retry-once-jwt' }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'SYS_008' }), { status: 401 })
      );

    const result = await proxyTenantBackend({
      path: '/api/v1/services',
      method: 'GET',
      accessToken: 'initial-401-jwt',
      tenantCode: 'pk-alpha',
    });

    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(result).toMatchObject({ ok: false, status: 401 });
  });
});
