/** @jest-environment node */

import { ENTERPRISE_QUOTA_PRESET } from '@/features/platform/quota-preset';

import { POST } from './route';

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

function makeApproveRequest(tenantId: string) {
  return new Request(`http://localhost:3000/api/admin/tenants/${tenantId}/approve`, {
    method: 'POST',
    headers: { origin: 'http://localhost:3000' },
  });
}

describe('POST /api/admin/tenants/[tenantId]/approve', () => {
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

  it('chains approve then PUT /quotas with ENTERPRISE_QUOTA_PRESET on full success', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: { id: 't-1', tenantCode: 'pk-1', status: 'ACTIVE' },
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: ENTERPRISE_QUOTA_PRESET,
          }),
          { status: 200 }
        )
      );

    const response = await POST(makeApproveRequest('t-1'), {
      params: Promise.resolve({ tenantId: 't-1' }),
    });

    expect(response.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const json = (await response.json()) as {
      success: boolean;
      warning?: unknown;
      data: { quotas: unknown };
    };
    expect(json.success).toBe(true);
    expect(json.warning).toBeUndefined();
    expect(json.data.quotas).toEqual(ENTERPRISE_QUOTA_PRESET);
  });

  it('returns HTTP 200 with QUOTA_ELEVATION_FAILED warning when approve succeeds but quota PUT fails', async () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: { id: 't-1', status: 'ACTIVE', quotas: { maxStaffs: 5 } },
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'SYS_005' }), { status: 500 })
      );

    const response = await POST(makeApproveRequest('t-1'), {
      params: Promise.resolve({ tenantId: 't-1' }),
    });

    expect(response.status).toBe(200);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    const json = (await response.json()) as {
      success: boolean;
      warning: { code: string; retryable: boolean; message: string };
    };
    expect(json.success).toBe(true);
    expect(json.warning.code).toBe('QUOTA_ELEVATION_FAILED');
    expect(json.warning.retryable).toBe(true);
    expect(json.warning.message).not.toContain('SYS_005');
  });

  it('maps TENANT_019 to already-processed Vietnamese copy without calling quotas', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'TENANT_019' }), { status: 409 })
      );

    const response = await POST(makeApproveRequest('t-1'), {
      params: Promise.resolve({ tenantId: 't-1' }),
    });

    expect(response.status).toBe(409);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const json = (await response.json()) as { errorCode: string; message: string };
    expect(json.errorCode).toBe('TENANT_019');
    expect(json.message).toContain('Hồ sơ đã được xử lý bởi người khác');
  });
});
