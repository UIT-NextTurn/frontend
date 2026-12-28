/** @jest-environment node */

import { GET } from './route';

const LOGIN_URL =
  'https://sso.nextturn.local/realms/superadmin/protocol/openid-connect/auth?client_id=nextturn';

function buildLoginRequest(): Request {
  return new Request('http://localhost:3000/api/auth/superadmin/login');
}

describe('GET /api/auth/superadmin/login', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: 'http://backend.internal:8080' };
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('redirects to the platform login URL without a tenant header and never exposes the backend origin', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            tenantId: null,
            tenantCode: null,
            tenantName: null,
            status: 'ACTIVE',
            organisationId: null,
            loginUrl: LOGIN_URL,
            allowedRoles: ['SUPERADMIN'],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await GET(buildLoginRequest());

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(LOGIN_URL);
    expect(response.headers.get('location')).not.toContain('backend.internal');
    expect(response.headers.get('cache-control')).toBe('no-store');

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchSpy.mock.calls[0] ?? [];
    expect(calledUrl).toBe('http://backend.internal:8080/api/v1/auth/superadmin/login-url');
    expect(calledInit?.method).toBe('GET');
    expect(new Headers(calledInit?.headers).has('X-Tenant-Code')).toBe(false);
  });

  it.each([
    {
      scenario: 'the backend rejects with 503',
      respond: () => Promise.resolve(new Response('Service Unavailable', { status: 503 })),
    },
    {
      scenario: 'the backend is unreachable',
      respond: () => Promise.reject(new Error('Connection refused')),
    },
    {
      scenario: 'the backend payload is not JSON',
      respond: () => Promise.resolve(new Response('not-json', { status: 200 })),
    },
    {
      scenario: 'the backend payload carries an unsafe login URL',
      respond: () =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              success: true,
              data: { loginUrl: 'javascript:alert(1)' },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        ),
    },
  ])('redirects to the retryable outage state when $scenario', async ({ respond }) => {
    jest.spyOn(global, 'fetch').mockImplementationOnce(respond);

    const response = await GET(buildLoginRequest());

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('http://localhost:3000/admin/login?error=outage');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('redirects to the retryable outage state when the backend URL is missing', async () => {
    delete process.env.NEXTTURN_BACKEND_URL;
    const fetchSpy = jest.spyOn(global, 'fetch');

    const response = await GET(buildLoginRequest());

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('http://localhost:3000/admin/login?error=outage');
  });

  it('redirects outage responses to the forwarded public origin from x-forwarded-host and x-forwarded-proto', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response('Service Unavailable', { status: 503 }));

    const response = await GET(
      new Request('http://frontend.internal:3000/api/auth/superadmin/login', {
        headers: {
          'x-forwarded-host': 'portal.nextturn.vn',
          'x-forwarded-proto': 'https',
        },
      })
    );

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(
      'https://portal.nextturn.vn/admin/login?error=outage'
    );
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('falls back to host with x-forwarded-proto when x-forwarded-host is omitted during an outage', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response('Service Unavailable', { status: 503 }));

    const response = await GET(
      new Request('http://frontend.internal:3000/api/auth/superadmin/login', {
        headers: {
          host: 'portal.nextturn.vn',
          'x-forwarded-proto': 'https',
        },
      })
    );

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(
      'https://portal.nextturn.vn/admin/login?error=outage'
    );
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('preserves a valid next admin path on the forwarded public origin during an outage', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response('Service Unavailable', { status: 503 }));

    const response = await GET(
      new Request(
        'http://frontend.internal:3000/api/auth/superadmin/login?next=%2Fadmin%2Ftenants',
        {
          headers: {
            'x-forwarded-host': 'portal.nextturn.vn',
            'x-forwarded-proto': 'https',
          },
        }
      )
    );

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(
      'https://portal.nextturn.vn/admin/login?error=outage&next=%2Fadmin%2Ftenants'
    );
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});
