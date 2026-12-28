/** @jest-environment node */

import {
  isRecentlyRefreshedAccessToken,
  markRecentlyRefreshedAccessToken,
  MAX_RECENTLY_REFRESHED_TOKENS,
  refreshBffSessionAfterUnauthorized,
  refreshServerSession,
  resetRecentlyRefreshedAccessTokens,
  resolveBffSessionCookies,
} from './auth-token-proxy';

const mockCookieGet = jest.fn();
const mockCookieSet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
    set: mockCookieSet,
  })),
}));

function buildTokenResponse(overrides: Record<string, unknown> = {}) {
  return new Response(
    JSON.stringify({
      success: true,
      data: {
        accessToken: 'new-access-jwt',
        refreshToken: 'new-refresh-jwt',
        expiresIn: 300,
        refreshExpiresIn: 1800,
        userId: 'u-1',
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

describe('auth-token-proxy shared refresh helpers', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: 'http://backend.internal:8080' };
    mockCookieGet.mockReset();
    mockCookieSet.mockReset();
    resetRecentlyRefreshedAccessTokens();
  });

  afterEach(() => {
    process.env = originalEnv;
    resetRecentlyRefreshedAccessTokens();
    jest.restoreAllMocks();
  });

  it('deduplicates concurrent refreshServerSession calls for the same refresh token', async () => {
    let resolveFetch: ((value: Response) => void) | undefined;
    const fetchSpy = jest.spyOn(global, 'fetch').mockReturnValueOnce(
      new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      })
    );

    const p1 = refreshServerSession('rt-concurrent');
    const p2 = refreshServerSession('rt-concurrent');
    const p3 = refreshServerSession('rt-concurrent');

    resolveFetch?.(buildTokenResponse({ accessToken: 'dedup-token-1' }));

    const results = await Promise.all([p1, p2, p3]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    for (const result of results) {
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.tokenData.accessToken).toBe('dedup-token-1');
        expect(result.redirectPath).toBe('/pk-alpha/tenant');
      }
    }
  });

  it('marks shouldClearCookies true only on 401/403 and false on 5xx, network, config, or invalid payload', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'AUTH_008' }), { status: 401 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'AUTH_004' }), { status: 403 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'AUTH_011' }), { status: 503 })
      )
      .mockRejectedValueOnce(new TypeError('network down'))
      .mockResolvedValueOnce(new Response('not-json', { status: 502 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: {} }), { status: 200 })
      );

    const r401 = await refreshServerSession('rt-401');
    expect(r401).toMatchObject({
      ok: false,
      reason: 'upstream-error',
      status: 401,
      shouldClearCookies: true,
    });

    const r403 = await refreshServerSession('rt-403');
    expect(r403).toMatchObject({
      ok: false,
      reason: 'upstream-error',
      status: 403,
      shouldClearCookies: true,
    });

    const r503 = await refreshServerSession('rt-503');
    expect(r503).toMatchObject({
      ok: false,
      reason: 'upstream-error',
      status: 503,
      shouldClearCookies: false,
    });

    const rNet = await refreshServerSession('rt-net');
    expect(rNet).toMatchObject({
      ok: false,
      reason: 'network',
      status: 503,
      shouldClearCookies: false,
    });

    const rJson = await refreshServerSession('rt-json');
    expect(rJson).toMatchObject({
      ok: false,
      reason: 'invalid-json',
      status: 502,
      shouldClearCookies: false,
    });

    const rPayload = await refreshServerSession('rt-payload');
    expect(rPayload).toMatchObject({
      ok: false,
      reason: 'invalid-payload',
      status: 502,
      shouldClearCookies: false,
    });

    delete process.env.NEXTTURN_BACKEND_URL;
    const rConfig = await refreshServerSession('rt-config');
    expect(rConfig).toMatchObject({
      ok: false,
      reason: 'config',
      status: 503,
      shouldClearCookies: false,
    });
  });

  it('resolveBffSessionCookies refreshes missing access token and skips second refresh in refreshBffSessionAfterUnauthorized', async () => {
    mockCookieGet.mockImplementation((name: string) =>
      name === 'nt_refresh_token' ? { name, value: 'rt-single-flight' } : undefined
    );

    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(buildTokenResponse({ accessToken: 'fresh-single-flight-jwt' }));

    const resolved = await resolveBffSessionCookies();
    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      expect(resolved.accessToken).toBe('fresh-single-flight-jwt');
      expect(resolved.refreshed).toBe(true);
    }
    expect(mockCookieSet).toHaveBeenCalledTimes(3);

    // Immediately attempting another refresh for the freshly minted access token is skipped and clears cookies.
    mockCookieSet.mockClear();
    const secondAttempt = await refreshBffSessionAfterUnauthorized('fresh-single-flight-jwt');
    expect(secondAttempt).toBeNull();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(mockCookieSet).toHaveBeenCalledWith(
      'nt_access_token',
      '',
      expect.objectContaining({ maxAge: 0 })
    );
    expect(mockCookieSet).toHaveBeenCalledWith(
      'nt_refresh_token',
      '',
      expect.objectContaining({ maxAge: 0 })
    );
    expect(mockCookieSet).toHaveBeenCalledWith(
      'nt_session_meta',
      '',
      expect.objectContaining({ maxAge: 0 })
    );
  });

  it('refreshBffSessionAfterUnauthorized clears cookies when refreshToken is absent or backend rejects refresh, but preserves cookies on 503/network errors', async () => {
    // 1. Missing refreshToken -> clears cookies
    mockCookieGet.mockReturnValue(undefined);
    const missingRtResult = await refreshBffSessionAfterUnauthorized('revoked-jwt');
    expect(missingRtResult).toBeNull();
    expect(mockCookieSet).toHaveBeenCalledTimes(3);
    expect(mockCookieSet).toHaveBeenCalledWith(
      'nt_access_token',
      '',
      expect.objectContaining({ maxAge: 0 })
    );

    // 2. Transient 503 during refresh -> preserves cookies
    mockCookieSet.mockClear();
    mockCookieGet.mockImplementation((name: string) =>
      name === 'nt_refresh_token' ? { name, value: 'rt-503' } : undefined
    );
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'AUTH_011' }), { status: 503 })
      )
      .mockRejectedValueOnce(new TypeError('network down'))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'AUTH_008' }), { status: 401 })
      );

    expect(await refreshBffSessionAfterUnauthorized('jwt-503')).toBeNull();
    expect(mockCookieSet).not.toHaveBeenCalled();

    // 3. Transient network error during refresh -> preserves cookies
    expect(await refreshBffSessionAfterUnauthorized('jwt-network')).toBeNull();
    expect(mockCookieSet).not.toHaveBeenCalled();

    // 4. Upstream 401 on refresh -> clears cookies
    expect(await refreshBffSessionAfterUnauthorized('jwt-401')).toBeNull();
    expect(mockCookieSet).toHaveBeenCalledTimes(3);
    expect(mockCookieSet).toHaveBeenCalledWith(
      'nt_refresh_token',
      '',
      expect.objectContaining({ maxAge: 0 })
    );
  });

  it('resolveBffSessionCookies clears leftover session cookies on 401 when refreshToken is absent', async () => {
    mockCookieGet.mockImplementation((name: string) => {
      if (name === 'nt_access_token') {
        // Expired JWT (exp = 1)
        const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString(
          'base64url'
        );
        const payload = Buffer.from(JSON.stringify({ exp: 1 })).toString('base64url');
        return { name, value: `${header}.${payload}.sig` };
      }
      if (name === 'nt_session_meta') {
        return {
          name,
          value: JSON.stringify({
            userId: 'u-1',
            email: 'admin@pk-alpha.vn',
            fullName: 'Nguyễn Văn An',
            roles: ['TENANT_ADMIN'],
            primaryRole: 'TENANT_ADMIN',
            tenantCode: 'pk-alpha',
          }),
        };
      }
      return undefined;
    });

    const resolved = await resolveBffSessionCookies();
    expect(resolved.ok).toBe(false);
    if (!resolved.ok) {
      expect(resolved.response.status).toBe(401);
      const setCookies = resolved.response.headers.getSetCookie();
      for (const cookieName of ['nt_access_token', 'nt_refresh_token', 'nt_session_meta']) {
        expect(setCookies.find((c) => c.startsWith(`${cookieName}=`))).toContain('Max-Age=0');
      }
    }

    expect(mockCookieSet).toHaveBeenCalledWith(
      'nt_access_token',
      '',
      expect.objectContaining({ maxAge: 0 })
    );
    expect(mockCookieSet).toHaveBeenCalledWith(
      'nt_refresh_token',
      '',
      expect.objectContaining({ maxAge: 0 })
    );
    expect(mockCookieSet).toHaveBeenCalledWith(
      'nt_session_meta',
      '',
      expect.objectContaining({ maxAge: 0 })
    );
  });

  it('expires recently refreshed access tokens after 5,000 ms and evicts oldest entries at the 10,000-entry bound', () => {
    const t0 = 1_700_000_000_000;

    markRecentlyRefreshedAccessToken('tok-ttl', t0);
    expect(isRecentlyRefreshedAccessToken('tok-ttl', t0 + 4_999)).toBe(true);
    expect(isRecentlyRefreshedAccessToken('tok-ttl', t0 + 5_000)).toBe(false);

    resetRecentlyRefreshedAccessTokens();

    for (let i = 0; i < MAX_RECENTLY_REFRESHED_TOKENS; i += 1) {
      markRecentlyRefreshedAccessToken(`tok-${i}`, t0);
    }

    // Inserting entry 10,001 evicts tok-0 while retaining newer entries.
    markRecentlyRefreshedAccessToken('tok-overflow', t0);
    expect(isRecentlyRefreshedAccessToken('tok-0', t0 + 1_000)).toBe(false);
    expect(
      isRecentlyRefreshedAccessToken(`tok-${MAX_RECENTLY_REFRESHED_TOKENS - 1}`, t0 + 1_000)
    ).toBe(true);
    expect(isRecentlyRefreshedAccessToken('tok-overflow', t0 + 1_000)).toBe(true);
  });
});
