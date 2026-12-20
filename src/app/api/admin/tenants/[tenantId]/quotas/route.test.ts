/** @jest-environment node */

import { PUT } from './route';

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

describe('PUT /api/admin/tenants/[tenantId]/quotas', () => {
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

  it('rejects maxStaffs = -1 via mirrored validateQuotaInputs before calling backend', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    const response = await PUT(
      new Request('http://localhost:3000/api/admin/tenants/t-1/quotas', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
        },
        body: JSON.stringify({
          maxStaffs: -1,
          dailyTicketQuota: 10000,
          maxServices: 100,
          maxAppointments: 25000,
        }),
      }),
      { params: Promise.resolve({ tenantId: 't-1' }) }
    );

    expect(response.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
    const json = (await response.json()) as { errorCode: string; data: Record<string, string> };
    expect(json.errorCode).toBe('SYS_002');
    expect(json.data.maxStaffs).toBeTruthy();
  });

  it.each([
    ['TENANT_012', 400],
    ['TENANT_013', 400],
    ['TENANT_014', 400],
    ['SYS_005', 500],
  ])('maps backend %s cleanly without leaking raw code in message', async (code, status) => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: code }), { status })
      );

    const response = await PUT(
      new Request('http://localhost:3000/api/admin/tenants/t-1/quotas', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
        },
        body: JSON.stringify({
          maxStaffs: 10,
          dailyTicketQuota: -1,
          maxServices: 50,
          maxAppointments: -1,
        }),
      }),
      { params: Promise.resolve({ tenantId: 't-1' }) }
    );

    expect(response.status).toBe(status);
    const json = (await response.json()) as { errorCode: string; message: string };
    expect(json.errorCode).toBe(code);
    expect(json.message).not.toContain(code);
  });
});
