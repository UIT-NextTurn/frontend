/** @jest-environment node */

import { POST } from './route';

const mockCookieGet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

function findSetCookie(setCookies: string[], name: string): string | undefined {
  return setCookies.find((header) => header.startsWith(`${name}=`));
}

function makeLogoutRequest(headers: Readonly<Record<string, string>> = {}): Request {
  return new Request('http://localhost:3000/api/auth/logout', {
    method: 'POST',
    headers: {
      Origin: 'http://localhost:3000',
      'Sec-Fetch-Site': 'same-origin',
      ...headers,
    },
  });
}

describe('POST /api/auth/logout', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: 'http://backend.internal:8080' };
  });

  afterEach(() => {
    mockCookieGet.mockReset();
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('forwards server-side tokens to backend logout and clears all httpOnly session cookies', async () => {
    mockCookieGet.mockImplementation((name: string) => {
      if (name === 'nt_access_token') {
        return { name, value: 'server-access-jwt' };
      }
      if (name === 'nt_refresh_token') {
        return { name, value: 'server-refresh-jwt' };
      }
      return undefined;
    });

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, message: 'Logged out' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const response = await POST(makeLogoutRequest());
    const body = await response.json();

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchSpy.mock.calls[0] ?? [];
    expect(calledUrl).toBe('http://backend.internal:8080/api/v1/auth/logout');
    expect(calledInit?.method).toBe('POST');
    expect(calledInit?.body).toBe(JSON.stringify({ refreshToken: 'server-refresh-jwt' }));

    const headers = new Headers(calledInit?.headers);
    expect(headers.get('Authorization')).toBe('Bearer server-access-jwt');

    expect(response.status).toBe(200);
    expect(body).toEqual({
      success: true,
      data: {
        redirectPath: '/login',
      },
    });

    const setCookies = response.headers.getSetCookie();
    expect(findSetCookie(setCookies, 'nt_access_token')).toContain('Max-Age=0');
    expect(findSetCookie(setCookies, 'nt_refresh_token')).toContain('Max-Age=0');
    expect(findSetCookie(setCookies, 'nt_session_meta')).toContain('Max-Age=0');
  });

  it('still clears local cookies cleanly when backend logout fails or tokens are missing', async () => {
    mockCookieGet.mockReturnValue(undefined);
    const fetchSpy = jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('Network down'));

    const response = await POST(makeLogoutRequest());
    const body = await response.json();

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(200);
    expect(body).toEqual({
      success: true,
      data: {
        redirectPath: '/login',
      },
    });

    const setCookies = response.headers.getSetCookie();
    expect(findSetCookie(setCookies, 'nt_access_token')).toContain('Max-Age=0');
    expect(findSetCookie(setCookies, 'nt_refresh_token')).toContain('Max-Age=0');
    expect(findSetCookie(setCookies, 'nt_session_meta')).toContain('Max-Age=0');
  });

  it('returns Keycloak front-channel ssoLogoutUrl when refresh token is absent', async () => {
    mockCookieGet.mockReturnValue(undefined);
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, message: 'Logged out' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              loginUrl:
                'http://nextturn-dev:8180/realms/nextturn/protocol/openid-connect/auth?client_id=nextturn-backend&response_type=code&scope=openid&redirect_uri=http://localhost:3000/auth/callback&portal=superadmin',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );

    const request = makeLogoutRequest();
    const response = await POST(request);
    const body = await response.json();

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(response.status).toBe(200);
    expect(body).toEqual({
      success: true,
      data: {
        redirectPath: '/login',
        ssoLogoutUrl:
          'http://nextturn-dev:8180/realms/nextturn/protocol/openid-connect/logout?client_id=nextturn-backend&post_logout_redirect_uri=http%3A%2F%2Flocalhost%3A3000%2Flogin',
      },
    });
  });

  it.each([
    {
      label: 'missing Origin header',
      headers: { 'Sec-Fetch-Site': 'same-origin' } as Record<string, string>,
    },
    {
      label: 'cross-origin Origin header',
      headers: {
        Origin: 'https://evil.example',
        'Sec-Fetch-Site': 'same-origin',
      } as Record<string, string>,
    },
    {
      label: 'non-same-origin Sec-Fetch-Site header',
      headers: {
        Origin: 'http://localhost:3000',
        'Sec-Fetch-Site': 'same-site',
      } as Record<string, string>,
    },
  ])(
    'returns 403 SYS_009 without calling fetch or clearing cookies on $label',
    async ({ headers }) => {
      mockCookieGet.mockImplementation((name: string) =>
        name === 'nt_access_token' ? { name, value: 'server-access-jwt' } : undefined
      );
      const fetchSpy = jest.spyOn(global, 'fetch');

      const response = await POST(
        new Request('http://localhost:3000/api/auth/logout', {
          method: 'POST',
          headers,
        })
      );
      const body = await response.json();

      expect(fetchSpy).not.toHaveBeenCalled();
      expect(mockCookieGet).not.toHaveBeenCalled();
      expect(response.status).toBe(403);
      expect(body.success).toBe(false);
      expect(body.errorCode).toBe('SYS_009');
      expect(response.headers.getSetCookie()).toHaveLength(0);
    }
  );
});
