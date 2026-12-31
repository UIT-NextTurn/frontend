/**
 * @jest-environment node
 */
import { GET } from './route';

const mockCookieGet = jest.fn();
const mockRefreshServerSession = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

jest.mock('@/lib/bff/auth-token-proxy', () => ({
  refreshServerSession: (...args: unknown[]) => mockRefreshServerSession(...args),
}));

describe('GET /api/auth/resume', () => {
  afterEach(() => {
    mockCookieGet.mockReset();
    mockRefreshServerSession.mockReset();
    jest.restoreAllMocks();
  });

  it('redirects to /login with reason=expired, tenantCode, and next when refresh cookie is missing', async () => {
    mockCookieGet.mockReturnValue(undefined);

    const response = await GET(
      new Request('http://localhost:3000/api/auth/resume?next=%2Fpk-alpha%2Fcounter%2Fintake')
    );

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(
      'http://localhost:3000/login?reason=expired&tenantCode=pk-alpha&next=%2Fpk-alpha%2Fcounter%2Fintake'
    );
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(mockRefreshServerSession).not.toHaveBeenCalled();
  });

  it('redirects to /admin/login with reason=expired and next and clears cookies when admin refresh fails with 401', async () => {
    mockCookieGet.mockImplementation((name: string) =>
      name === 'nt_refresh_token' ? { name, value: 'stale-refresh' } : undefined
    );
    mockRefreshServerSession.mockResolvedValue({
      ok: false,
      reason: 'upstream-error',
      status: 401,
      shouldClearCookies: true,
    });

    const response = await GET(
      new Request('http://localhost:3000/api/auth/resume?next=%2Fadmin%2Fquotas')
    );

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(
      'http://localhost:3000/admin/login?reason=expired&next=%2Fadmin%2Fquotas'
    );
    expect(response.headers.get('cache-control')).toBe('no-store');
    const setCookies = response.headers.getSetCookie();
    expect(setCookies.length).toBeGreaterThan(0);
    expect(setCookies.some((cookie) => cookie.startsWith('nt_refresh_token=;'))).toBe(true);
    expect(setCookies.some((cookie) => cookie.startsWith('nt_access_token=;'))).toBe(true);
  });

  it.each([
    {
      label: '502 invalid-payload',
      failure: {
        ok: false as const,
        reason: 'invalid-payload' as const,
        status: 502,
        shouldClearCookies: false,
      },
      next: '/pk-alpha/counter/intake',
      expectedLocation:
        'http://localhost:3000/login?reason=unavailable&tenantCode=pk-alpha&next=%2Fpk-alpha%2Fcounter%2Fintake',
    },
    {
      label: '503 upstream-error',
      failure: {
        ok: false as const,
        reason: 'upstream-error' as const,
        status: 503,
        shouldClearCookies: false,
      },
      next: '/admin/quotas',
      expectedLocation:
        'http://localhost:3000/admin/login?reason=unavailable&next=%2Fadmin%2Fquotas',
    },
    {
      label: 'network failure',
      failure: {
        ok: false as const,
        reason: 'network' as const,
        status: 503,
        shouldClearCookies: false,
      },
      next: '/pk-alpha/tenant/services',
      expectedLocation:
        'http://localhost:3000/login?reason=unavailable&tenantCode=pk-alpha&next=%2Fpk-alpha%2Ftenant%2Fservices',
    },
  ])(
    'preserves session cookies and redirects with reason=unavailable on transient $label',
    async ({ failure, next, expectedLocation }) => {
      mockCookieGet.mockImplementation((name: string) =>
        name === 'nt_refresh_token' ? { name, value: 'valid-refresh' } : undefined
      );
      mockRefreshServerSession.mockResolvedValue(failure);

      const response = await GET(
        new Request(`http://localhost:3000/api/auth/resume?next=${encodeURIComponent(next)}`)
      );

      expect(response.status).toBe(307);
      expect(response.headers.get('location')).toBe(expectedLocation);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.getSetCookie()).toEqual([]);
    }
  );

  it('refreshes cookies and redirects back to the validated deep route on success', async () => {
    mockCookieGet.mockImplementation((name: string) =>
      name === 'nt_refresh_token' ? { name, value: 'valid-refresh' } : undefined
    );
    mockRefreshServerSession.mockResolvedValue({
      ok: true,
      tokenData: {
        accessToken: 'new-access',
        refreshToken: 'new-refresh',
        expiresIn: 300,
        refreshExpiresIn: 1800,
      },
      session: {
        userId: 'cs-1',
        email: 'counter@pk-alpha.vn',
        fullName: 'Lê Minh',
        primaryRole: 'COUNTER_STAFF',
        roles: ['COUNTER_STAFF'],
        tenantCode: 'pk-alpha',
      },
      redirectPath: '/pk-alpha/counter',
    });

    const response = await GET(
      new Request('http://localhost:3000/api/auth/resume?next=%2Fpk-alpha%2Fcounter%2Fintake')
    );

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('http://localhost:3000/pk-alpha/counter/intake');
  });

  it('falls back to the authenticated portal root when next does not match refreshed role or tenant', async () => {
    mockCookieGet.mockImplementation((name: string) =>
      name === 'nt_refresh_token' ? { name, value: 'valid-refresh' } : undefined
    );
    mockRefreshServerSession.mockResolvedValue({
      ok: true,
      tokenData: {
        accessToken: 'new-access',
        refreshToken: 'new-refresh',
        expiresIn: 300,
        refreshExpiresIn: 1800,
      },
      session: {
        userId: 'cs-1',
        email: 'counter@pk-alpha.vn',
        fullName: 'Lê Minh',
        primaryRole: 'COUNTER_STAFF',
        roles: ['COUNTER_STAFF'],
        tenantCode: 'pk-alpha',
      },
      redirectPath: '/pk-alpha/counter',
    });

    const response = await GET(
      new Request('http://localhost:3000/api/auth/resume?next=%2Fpk-beta%2Ftenant%2Fservices')
    );

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('http://localhost:3000/pk-alpha/counter');
  });
});
