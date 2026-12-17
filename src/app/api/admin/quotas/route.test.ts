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

describe('GET /api/admin/quotas', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: 'http://backend.internal:8080' };
    mockCookieGet.mockReset();
    stubSuperAdmin();
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('sanitizes invalid filter to ALL and returns unpaged watchboard payload', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            filter: 'ALL',
            totalTenants: 2,
            warningCount: 1,
            criticalCount: 0,
            tenants: [],
          },
        }),
        { status: 200 }
      )
    );

    const response = await GET(new Request('http://localhost:3000/api/admin/quotas?filter=BAD'));
    expect(response.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://backend.internal:8080/api/v1/central/dashboard/quotas?filter=ALL',
      expect.anything()
    );
  });
});
