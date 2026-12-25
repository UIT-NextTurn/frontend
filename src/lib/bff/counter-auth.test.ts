/** @jest-environment node */

import { proxyCounterBackend, requireCounterSession } from './counter-auth';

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
        accessToken: 'refreshed-cs-jwt',
        refreshToken: 'refreshed-cs-rt',
        expiresIn: 300,
        refreshExpiresIn: 1800,
        userId: 'cs-1',
        email: 'counter@pk-alpha.vn',
        fullName: 'Lê Minh',
        roles: ['COUNTER_STAFF'],
        primaryRole: 'COUNTER_STAFF',
        tenantCode: 'pk-alpha',
        ...overrides,
      },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  );
}

describe('counter-auth session refresh and 401 retry', () => {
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

  it('refreshes missing nt_access_token for COUNTER_STAFF and persists rotated cookies', async () => {
    stubCookies({ nt_refresh_token: 'valid-cs-rt' });
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(buildRefreshSuccessResponse({ accessToken: 'cs-jwt-from-refresh' }));

    const result = await requireCounterSession(
      new Request('http://localhost:3000/api/counter/snapshot')
    );

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.accessToken).toBe('cs-jwt-from-refresh');
      expect(result.tenantCode).toBe('pk-alpha');
      expect(result.session.primaryRole).toBe('COUNTER_STAFF');
    }
    expect(mockCookieSet).toHaveBeenCalledWith(
      'nt_access_token',
      'cs-jwt-from-refresh',
      expect.objectContaining({ httpOnly: true, sameSite: 'lax', maxAge: 300 })
    );
  });

  it('clears cookies and returns 401 SYS_008 on 401/403 refresh rejection', async () => {
    stubCookies({ nt_refresh_token: 'revoked-cs-rt' });
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: false, errorCode: 'AUTH_008' }), {
        status: 403,
        headers: { 'content-type': 'application/json' },
      })
    );

    const result = await requireCounterSession(
      new Request('http://localhost:3000/api/counter/snapshot')
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(401);
      expect((await result.response.json()).errorCode).toBe('SYS_008');
      expect(result.response.headers.getSetCookie().join('\n')).toContain('Max-Age=0');
    }
  });

  it('preserves cookies and returns 503 SYS_001 when backend refresh fails transiently', async () => {
    stubCookies({ nt_refresh_token: 'transient-cs-rt' });
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new TypeError('network down'));

    const result = await requireCounterSession(
      new Request('http://localhost:3000/api/counter/snapshot')
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(503);
      expect(result.response.headers.getSetCookie()).toHaveLength(0);
    }
    expect(mockCookieSet).not.toHaveBeenCalled();
  });

  it('refreshes once and retries proxyCounterBackend on upstream 401', async () => {
    stubCookies({ nt_refresh_token: 'cs-skew-rt' });
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'SYS_008' }), { status: 401 })
      )
      .mockResolvedValueOnce(buildRefreshSuccessResponse({ accessToken: 'retry-cs-jwt' }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: { tickets: [] } }), {
          status: 200,
          headers: { date: 'Fri, 25 Dec 2026 04:00:00 GMT' },
        })
      );

    const result = await proxyCounterBackend({
      path: '/api/v1/queue/snapshot',
      method: 'GET',
      accessToken: 'stale-cs-jwt',
      tenantCode: 'pk-alpha',
    });

    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(result).toEqual({
      ok: true,
      status: 200,
      payload: { success: true, data: { tickets: [] } },
      dateHeader: 'Fri, 25 Dec 2026 04:00:00 GMT',
    });
    const retryHeaders = new Headers(fetchSpy.mock.calls[2]?.[1]?.headers);
    expect(retryHeaders.get('authorization')).toBe('Bearer retry-cs-jwt');
  });
});
