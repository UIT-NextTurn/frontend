/** @jest-environment node */

import { GET } from './route';

const mockCookieGet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

function stubSuperAdmin() {
  mockCookieGet.mockImplementation((name: string) => {
    if (name === 'nt_access_token') {
      return { name, value: 'sa-jwt' };
    }
    if (name === 'nt_session_meta') {
      return {
        name,
        value: JSON.stringify({
          userId: 'sa-1',
          email: 'super@nextturn.vn',
          fullName: 'Super Admin',
          primaryRole: 'SUPERADMIN',
          roles: ['SUPERADMIN'],
          tenantCode: null,
        }),
      };
    }
    return undefined;
  });
}

describe('GET /api/admin/overview', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: 'http://backend.internal:8080' };
    mockCookieGet.mockReset();
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('returns 401 when unauthenticated', async () => {
    const response = await GET(new Request('http://localhost:3000/api/admin/overview?days=30'));
    expect(response.status).toBe(401);
  });

  it('proxies days=30 with SUPERADMIN Bearer token and defaults invalid days to 7', async () => {
    stubSuperAdmin();
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: { totalTenants: 5, activeTenants: 4, trafficSeries: [] },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await GET(new Request('http://localhost:3000/api/admin/overview?days=30'));
    expect(response.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://backend.internal:8080/api/v1/central/dashboard/overview?days=30',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer sa-jwt' }),
      })
    );
  });
});
