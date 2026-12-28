/** @jest-environment node */

import { resetRecentlyRefreshedAccessTokens } from '@/lib/bff/auth-token-proxy';

import { POST } from './route';

const mockCookieGet = jest.fn();
const mockCookieSet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
    set: mockCookieSet,
  })),
}));

const BACKEND_ORIGIN = 'http://backend.internal:8080';
const LOCAL_ORIGIN = 'http://localhost:3000';
const STREAM_TOKEN = 'opaque-stream-token-value';
const STREAM_SESSION_COOKIE =
  'nt_stream_session=opaque-session-value; Path=/api/v1; Max-Age=36000; HttpOnly; SameSite=Lax';

function stubStaffSession(
  options: {
    tenantCode?: string | null;
    primaryRole?: string;
    accessToken?: string | null;
  } = {}
): void {
  const values: Record<string, string> = {
    nt_access_token: options.accessToken ?? 'raw-access-jwt',
    nt_session_meta: JSON.stringify({
      userId: 'user-1',
      email: 'admin@pk-alpha.vn',
      fullName: 'Nguyễn Văn An',
      primaryRole: options.primaryRole ?? 'TENANT_ADMIN',
      roles: [options.primaryRole ?? 'TENANT_ADMIN'],
      tenantCode: options.tenantCode === undefined ? 'pk-alpha' : options.tenantCode,
    }),
  };
  mockCookieGet.mockImplementation((name: string) => {
    const value = values[name];
    return value === undefined ? undefined : { name, value };
  });
}

function readHeaders(init: RequestInit | undefined): Headers {
  return new Headers(init?.headers);
}

function readSetCookieHeaders(response: Response): string[] {
  return response.headers.getSetCookie();
}

describe('POST /api/dashboard/overview/bootstrap', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: BACKEND_ORIGIN };
    mockCookieGet.mockReset();
    mockCookieSet.mockReset();
    resetRecentlyRefreshedAccessTokens();
    stubStaffSession();
  });

  afterEach(() => {
    process.env = originalEnv;
    resetRecentlyRefreshedAccessTokens();
    jest.restoreAllMocks();
  });

  it('mints a stream token, exchanges it with a JSON body, forwards the backend cookie, and returns 204 no-store', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: { streamToken: STREAM_TOKEN, expiresInSeconds: 30 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(null, {
          status: 204,
          headers: {
            'cache-control': 'no-store',
            'set-cookie': STREAM_SESSION_COOKIE,
          },
        })
      );

    const response = await POST(
      new Request(`${LOCAL_ORIGIN}/api/dashboard/overview/bootstrap`, {
        method: 'POST',
        headers: {
          origin: LOCAL_ORIGIN,
          'x-tenant-code': 'spoofed-tenant',
        },
      })
    );

    expect(fetchSpy).toHaveBeenCalledTimes(2);

    const [tokenUrl, tokenInit] = fetchSpy.mock.calls[0] ?? [];
    const tokenHeaders = readHeaders(tokenInit);
    expect(tokenUrl).toBe(`${BACKEND_ORIGIN}/api/v1/dashboard/overview/stream-token`);
    expect(tokenInit?.method).toBe('POST');
    expect(tokenHeaders.get('authorization')).toBe('Bearer raw-access-jwt');
    expect(tokenHeaders.get('x-tenant-code')).toBe('pk-alpha');
    expect(tokenHeaders.get('origin')).toBe(LOCAL_ORIGIN);
    expect(tokenInit?.body).toBeUndefined();

    const [sessionUrl, sessionInit] = fetchSpy.mock.calls[1] ?? [];
    const sessionHeaders = readHeaders(sessionInit);
    expect(sessionUrl).toBe(`${BACKEND_ORIGIN}/api/v1/dashboard/overview/stream-session`);
    expect(String(sessionUrl)).not.toContain(STREAM_TOKEN);
    expect(sessionInit?.method).toBe('POST');
    expect(sessionHeaders.get('authorization')).toBe('Bearer raw-access-jwt');
    expect(sessionHeaders.get('x-tenant-code')).toBe('pk-alpha');
    expect(sessionHeaders.get('origin')).toBe(LOCAL_ORIGIN);
    expect(sessionHeaders.get('content-type')).toBe('application/json');
    expect(sessionInit?.body).toBe(JSON.stringify({ streamToken: STREAM_TOKEN }));

    expect(response.status).toBe(204);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(readSetCookieHeaders(response)).toEqual([STREAM_SESSION_COOKIE]);

    const body = await response.text();
    expect(body).toBe('');
    expect(body).not.toContain(STREAM_TOKEN);
    const serializedHeaders = Array.from(response.headers.entries()).map(
      ([name, value]) => `${name}: ${value}`
    );
    expect(serializedHeaders.join('\n')).not.toContain(STREAM_TOKEN);
  });

  it('rejects a missing or cross-origin Origin before touching the backend', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const invalidOriginHeaders: Array<Record<string, string>> = [
      {},
      { origin: 'https://evil.example' },
      { origin: 'null' },
      { origin: 'not-a-url' },
      { origin: 'http://localhost:3000, http://evil.example' },
    ];

    for (const headers of invalidOriginHeaders) {
      const response = await POST(
        new Request(`${LOCAL_ORIGIN}/api/dashboard/overview/bootstrap`, {
          method: 'POST',
          headers,
        })
      );
      const body = await response.json();

      expect(response.status).toBe(403);
      expect(body.success).toBe(false);
      expect(body.errorCode).toBe('SYS_009');
    }

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('accepts an Origin matching X-Forwarded-Proto and X-Forwarded-Host behind a proxy', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: { streamToken: STREAM_TOKEN } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(null, { status: 204, headers: { 'set-cookie': STREAM_SESSION_COOKIE } })
      );

    const response = await POST(
      new Request('http://127.0.0.1:3000/api/dashboard/overview/bootstrap', {
        method: 'POST',
        headers: {
          origin: 'https://clinic.nextturn.vn',
          'x-forwarded-proto': 'https',
          'x-forwarded-host': 'clinic.nextturn.vn',
        },
      })
    );

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(readHeaders(fetchSpy.mock.calls[0]?.[1]).get('origin')).toBe(
      'https://clinic.nextturn.vn'
    );
    expect(response.status).toBe(204);
  });

  it('accepts an HTTPS same-origin request with Host and X-Forwarded-Proto when X-Forwarded-Host is omitted', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: { streamToken: STREAM_TOKEN } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(null, { status: 204, headers: { 'set-cookie': STREAM_SESSION_COOKIE } })
      );

    const response = await POST(
      new Request('http://127.0.0.1:3000/api/dashboard/overview/bootstrap', {
        method: 'POST',
        headers: {
          origin: 'https://app.example.com',
          host: 'app.example.com',
          'x-forwarded-proto': 'https',
        },
      })
    );

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(readHeaders(fetchSpy.mock.calls[0]?.[1]).get('origin')).toBe('https://app.example.com');
    expect(response.status).toBe(204);
  });

  it('returns 401 without a staff session and 403 for a Platform Administrator session', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    mockCookieGet.mockReturnValue(undefined);
    const anonymousResponse = await POST(
      new Request(`${LOCAL_ORIGIN}/api/dashboard/overview/bootstrap`, {
        method: 'POST',
        headers: { origin: LOCAL_ORIGIN },
      })
    );
    expect(anonymousResponse.status).toBe(401);
    expect((await anonymousResponse.json()).errorCode).toBe('SYS_008');
    const anonymousSetCookies = readSetCookieHeaders(anonymousResponse);
    for (const cookieName of ['nt_access_token', 'nt_refresh_token', 'nt_session_meta']) {
      expect(anonymousSetCookies.find((c) => c.startsWith(`${cookieName}=`))).toContain(
        'Max-Age=0'
      );
    }

    stubStaffSession({ tenantCode: null, primaryRole: 'SUPERADMIN' });
    const superadminResponse = await POST(
      new Request(`${LOCAL_ORIGIN}/api/dashboard/overview/bootstrap`, {
        method: 'POST',
        headers: { origin: LOCAL_ORIGIN },
      })
    );
    expect(superadminResponse.status).toBe(403);
    expect((await superadminResponse.json()).errorCode).toBe('SYS_009');

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns 503 when the backend URL is not configured', async () => {
    delete process.env.NEXTTURN_BACKEND_URL;
    const fetchSpy = jest.spyOn(global, 'fetch');

    const response = await POST(
      new Request(`${LOCAL_ORIGIN}/api/dashboard/overview/bootstrap`, {
        method: 'POST',
        headers: { origin: LOCAL_ORIGIN },
      })
    );

    expect(response.status).toBe(503);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each([401, 403, 429])(
    'maps a stream-token %s rejection without exchanging the session',
    async (status) => {
      const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            errorCode: status === 401 ? 'SYS_008' : status === 403 ? 'SYS_009' : 'AUTH_015',
            message: 'Rejected',
          }),
          {
            status,
            headers: {
              'content-type': 'application/json',
              ...(status === 429 ? { 'retry-after': '5' } : {}),
            },
          }
        )
      );

      const response = await POST(
        new Request(`${LOCAL_ORIGIN}/api/dashboard/overview/bootstrap`, {
          method: 'POST',
          headers: { origin: LOCAL_ORIGIN },
        })
      );

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(response.status).toBe(status);
      if (status === 401) {
        const setCookies = readSetCookieHeaders(response);
        for (const cookieName of ['nt_access_token', 'nt_refresh_token', 'nt_session_meta']) {
          expect(setCookies.find((c) => c.startsWith(`${cookieName}=`))).toContain('Max-Age=0');
        }
      }
      if (status === 429) {
        expect(response.headers.get('retry-after')).toBe('5');
      }
    }
  );

  it('rejects a malformed stream-token success payload without leaking the token', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { streamToken: '' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const response = await POST(
      new Request(`${LOCAL_ORIGIN}/api/dashboard/overview/bootstrap`, {
        method: 'POST',
        headers: { origin: LOCAL_ORIGIN },
      })
    );
    const body = await response.text();

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(502);
    expect(body).not.toContain(STREAM_TOKEN);
  });

  it('maps a stream-session rejection and never forwards a cookie or the token', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: { streamToken: STREAM_TOKEN } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'SYS_009', message: 'Denied' }), {
          status: 403,
          headers: { 'content-type': 'application/json' },
        })
      );

    const response = await POST(
      new Request(`${LOCAL_ORIGIN}/api/dashboard/overview/bootstrap`, {
        method: 'POST',
        headers: { origin: LOCAL_ORIGIN },
      })
    );
    const body = await response.text();

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(response.status).toBe(403);
    expect(readSetCookieHeaders(response)).toEqual([]);
    expect(body).not.toContain(STREAM_TOKEN);
  });

  it('fails with 502 when a successful stream-session exchange omits the nt_stream_session cookie', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: { streamToken: STREAM_TOKEN } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(null, {
          status: 204,
          headers: { 'set-cookie': 'other_cookie=other-value; Path=/api/v1; HttpOnly' },
        })
      );

    const response = await POST(
      new Request(`${LOCAL_ORIGIN}/api/dashboard/overview/bootstrap`, {
        method: 'POST',
        headers: { origin: LOCAL_ORIGIN },
      })
    );

    expect(response.status).toBe(502);
    expect(readSetCookieHeaders(response)).toEqual([]);
  });

  it('forwards only the nt_stream_session cookie when the backend sets several cookies', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: { streamToken: STREAM_TOKEN } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(null, {
          status: 204,
          headers: [
            ['set-cookie', 'other_cookie=other-value; Path=/api/v1; HttpOnly'],
            ['set-cookie', STREAM_SESSION_COOKIE],
          ],
        })
      );

    const response = await POST(
      new Request(`${LOCAL_ORIGIN}/api/dashboard/overview/bootstrap`, {
        method: 'POST',
        headers: { origin: LOCAL_ORIGIN },
      })
    );

    expect(response.status).toBe(204);
    expect(readSetCookieHeaders(response)).toEqual([STREAM_SESSION_COOKIE]);
  });

  it('returns 503 when either backend call fails at the network layer', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockRejectedValueOnce(new Error('ECONNREFUSED'))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: { streamToken: STREAM_TOKEN } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )
      .mockRejectedValueOnce(new Error('ECONNRESET'));

    const tokenFailure = await POST(
      new Request(`${LOCAL_ORIGIN}/api/dashboard/overview/bootstrap`, {
        method: 'POST',
        headers: { origin: LOCAL_ORIGIN },
      })
    );
    expect(tokenFailure.status).toBe(503);

    const sessionFailure = await POST(
      new Request(`${LOCAL_ORIGIN}/api/dashboard/overview/bootstrap`, {
        method: 'POST',
        headers: { origin: LOCAL_ORIGIN },
      })
    );
    expect(sessionFailure.status).toBe(503);

    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it('maps a non-JSON backend error envelope without exposing upstream text', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }));

    const response = await POST(
      new Request(`${LOCAL_ORIGIN}/api/dashboard/overview/bootstrap`, {
        method: 'POST',
        headers: { origin: LOCAL_ORIGIN },
      })
    );
    const body = await response.text();

    expect(response.status).toBe(502);
    expect(body).not.toContain('Bad Gateway');
  });

  it('drops upstream error data so an echoed stream token never reaches the browser', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'SYS_008',
          message: 'Session expired',
          data: { streamToken: STREAM_TOKEN },
        }),
        { status: 401, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await POST(
      new Request(`${LOCAL_ORIGIN}/api/dashboard/overview/bootstrap`, {
        method: 'POST',
        headers: { origin: LOCAL_ORIGIN },
      })
    );
    const body = await response.json();

    expect(response.status).toBe(401);
    expect(body.success).toBe(false);
    expect(body.data).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain(STREAM_TOKEN);
  });

  it('refreshes missing nt_access_token using nt_refresh_token and attaches rotated auth cookies alongside nt_stream_session', async () => {
    mockCookieGet.mockImplementation((name: string) =>
      name === 'nt_refresh_token' ? { name, value: 'valid-bootstrap-rt' } : undefined
    );

    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              accessToken: 'refreshed-bootstrap-jwt',
              refreshToken: 'rotated-bootstrap-rt',
              expiresIn: 300,
              refreshExpiresIn: 1800,
              userId: 'user-1',
              email: 'admin@pk-alpha.vn',
              fullName: 'Nguyễn Văn An',
              roles: ['TENANT_ADMIN'],
              primaryRole: 'TENANT_ADMIN',
              tenantCode: 'pk-alpha',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: { streamToken: STREAM_TOKEN } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(null, {
          status: 204,
          headers: { 'set-cookie': STREAM_SESSION_COOKIE },
        })
      );

    const response = await POST(
      new Request(`${LOCAL_ORIGIN}/api/dashboard/overview/bootstrap`, {
        method: 'POST',
        headers: { origin: LOCAL_ORIGIN },
      })
    );

    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(fetchSpy.mock.calls[0]?.[0]).toBe(`${BACKEND_ORIGIN}/api/v1/auth/refresh`);
    expect(readHeaders(fetchSpy.mock.calls[1]?.[1]).get('authorization')).toBe(
      'Bearer refreshed-bootstrap-jwt'
    );
    expect(response.status).toBe(204);

    const setCookies = readSetCookieHeaders(response);
    expect(setCookies).toEqual([STREAM_SESSION_COOKIE]);
    expect(mockCookieSet).toHaveBeenCalledWith(
      'nt_access_token',
      'refreshed-bootstrap-jwt',
      expect.objectContaining({ maxAge: 300 })
    );
    expect(mockCookieSet).toHaveBeenCalledWith(
      'nt_refresh_token',
      'rotated-bootstrap-rt',
      expect.objectContaining({ maxAge: 1800 })
    );
    expect(mockCookieSet).toHaveBeenCalledWith(
      'nt_session_meta',
      expect.stringContaining('"tenantCode":"pk-alpha"'),
      expect.objectContaining({ maxAge: 1800 })
    );
  });

  it('refreshes once and retries stream-token transparently when upstream returns 401 for an in-flight token', async () => {
    mockCookieGet.mockImplementation((name: string) => {
      if (name === 'nt_access_token') {
        return { name, value: 'skewed-access-jwt' };
      }
      if (name === 'nt_refresh_token') {
        return { name, value: 'skewed-bootstrap-rt' };
      }
      if (name === 'nt_session_meta') {
        return {
          name,
          value: JSON.stringify({
            userId: 'user-1',
            email: 'admin@pk-alpha.vn',
            fullName: 'Nguyễn Văn An',
            primaryRole: 'TENANT_ADMIN',
            roles: ['TENANT_ADMIN'],
            tenantCode: 'pk-alpha',
          }),
        };
      }
      return undefined;
    });

    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'SYS_008' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              accessToken: 'retried-bootstrap-jwt',
              refreshToken: 'retried-bootstrap-rt',
              expiresIn: 300,
              refreshExpiresIn: 1800,
              userId: 'user-1',
              email: 'admin@pk-alpha.vn',
              fullName: 'Nguyễn Văn An',
              roles: ['TENANT_ADMIN'],
              primaryRole: 'TENANT_ADMIN',
              tenantCode: 'pk-alpha',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: { streamToken: STREAM_TOKEN } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(null, {
          status: 204,
          headers: { 'set-cookie': STREAM_SESSION_COOKIE },
        })
      );

    const response = await POST(
      new Request(`${LOCAL_ORIGIN}/api/dashboard/overview/bootstrap`, {
        method: 'POST',
        headers: { origin: LOCAL_ORIGIN },
      })
    );

    expect(fetchSpy).toHaveBeenCalledTimes(4);
    expect(response.status).toBe(204);
    const setCookies = readSetCookieHeaders(response);
    expect(setCookies).toEqual([STREAM_SESSION_COOKIE]);
    expect(mockCookieSet).toHaveBeenCalledWith(
      'nt_access_token',
      'retried-bootstrap-jwt',
      expect.objectContaining({ maxAge: 300 })
    );
    expect(mockCookieSet).toHaveBeenCalledWith(
      'nt_refresh_token',
      'retried-bootstrap-rt',
      expect.objectContaining({ maxAge: 1800 })
    );
  });

  it('clears session cookies and never sets active cookies when stream-token or stream-session returns terminal 401 after refresh', async () => {
    mockCookieGet.mockImplementation((name: string) =>
      name === 'nt_refresh_token' ? { name, value: 'terminal-401-rt' } : undefined
    );

    const refreshPayload = {
      success: true,
      data: {
        accessToken: 'fresh-but-rejected-jwt',
        refreshToken: 'rotated-but-rejected-rt',
        expiresIn: 300,
        refreshExpiresIn: 1800,
        userId: 'user-1',
        email: 'admin@pk-alpha.vn',
        fullName: 'Nguyễn Văn An',
        roles: ['TENANT_ADMIN'],
        primaryRole: 'TENANT_ADMIN',
        tenantCode: 'pk-alpha',
      },
    };

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify(refreshPayload), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'SYS_008' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        })
      );

    const streamToken401 = await POST(
      new Request(`${LOCAL_ORIGIN}/api/dashboard/overview/bootstrap`, {
        method: 'POST',
        headers: { origin: LOCAL_ORIGIN },
      })
    );

    expect(streamToken401.status).toBe(401);
    const token401Cookies = readSetCookieHeaders(streamToken401);
    for (const cookieName of ['nt_access_token', 'nt_refresh_token', 'nt_session_meta']) {
      const header = token401Cookies.find((c) => c.startsWith(`${cookieName}=`));
      expect(header).toContain('Max-Age=0');
      expect(header).not.toContain('fresh-but-rejected-jwt');
      expect(header).not.toContain('rotated-but-rejected-rt');
    }
    expect(mockCookieSet).toHaveBeenLastCalledWith(
      'nt_session_meta',
      '',
      expect.objectContaining({ maxAge: 0 })
    );

    // Also verify terminal 401 from stream-session clears cookies after a successful stream-token
    mockCookieSet.mockClear();
    resetRecentlyRefreshedAccessTokens();
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify(refreshPayload), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: { streamToken: STREAM_TOKEN } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'SYS_008' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        })
      );

    const streamSession401 = await POST(
      new Request(`${LOCAL_ORIGIN}/api/dashboard/overview/bootstrap`, {
        method: 'POST',
        headers: { origin: LOCAL_ORIGIN },
      })
    );

    expect(streamSession401.status).toBe(401);
    const session401Cookies = readSetCookieHeaders(streamSession401);
    for (const cookieName of ['nt_access_token', 'nt_refresh_token', 'nt_session_meta']) {
      const header = session401Cookies.find((c) => c.startsWith(`${cookieName}=`));
      expect(header).toContain('Max-Age=0');
      expect(header).not.toContain('fresh-but-rejected-jwt');
      expect(header).not.toContain('rotated-but-rejected-rt');
    }
    expect(mockCookieSet).toHaveBeenLastCalledWith(
      'nt_session_meta',
      '',
      expect.objectContaining({ maxAge: 0 })
    );
  });

  it('clears cookies on 401/403 refresh rejection and preserves cookies on transient 503 during bootstrap', async () => {
    mockCookieGet.mockImplementation((name: string) =>
      name === 'nt_refresh_token' ? { name, value: 'revoked-bootstrap-rt' } : undefined
    );

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'AUTH_008' }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'AUTH_011' }), {
          status: 503,
          headers: { 'content-type': 'application/json' },
        })
      );

    const revokedRes = await POST(
      new Request(`${LOCAL_ORIGIN}/api/dashboard/overview/bootstrap`, {
        method: 'POST',
        headers: { origin: LOCAL_ORIGIN },
      })
    );
    expect(revokedRes.status).toBe(401);
    expect(readSetCookieHeaders(revokedRes).join('\n')).toContain('Max-Age=0');

    mockCookieGet.mockImplementation((name: string) =>
      name === 'nt_refresh_token' ? { name, value: 'transient-bootstrap-rt' } : undefined
    );
    const outageRes = await POST(
      new Request(`${LOCAL_ORIGIN}/api/dashboard/overview/bootstrap`, {
        method: 'POST',
        headers: { origin: LOCAL_ORIGIN },
      })
    );
    expect(outageRes.status).toBe(503);
    expect(readSetCookieHeaders(outageRes)).toHaveLength(0);
  });
});
