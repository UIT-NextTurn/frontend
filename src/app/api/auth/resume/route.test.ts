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

  it('redirects to /admin/login with reason=expired and next when admin refresh fails', async () => {
    mockCookieGet.mockImplementation((name: string) =>
      name === 'nt_refresh_token' ? { name, value: 'stale-refresh' } : undefined
    );
    mockRefreshServerSession.mockResolvedValue({
      ok: false,
      status: 401,
      message: 'Session expired',
    });

    const response = await GET(
      new Request('http://localhost:3000/api/auth/resume?next=%2Fadmin%2Fquotas')
    );

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(
      'http://localhost:3000/admin/login?reason=expired&next=%2Fadmin%2Fquotas'
    );
  });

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
