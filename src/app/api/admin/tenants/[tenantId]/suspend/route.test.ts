/** @jest-environment node */

import { POST as activatePost } from '../activate/route';
import { POST as suspendPost } from './route';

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

describe('Platform Admin tenant lifecycle error mapping (suspend & activate)', () => {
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

  it('maps TENANT_017 and TENANT_011 on suspend to specific Vietnamese recovery copy', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            errorCode: 'TENANT_017',
            message: 'Tổ chức này đã ở trạng thái tạm ngừng (SUSPENDED).',
          }),
          { status: 400 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            errorCode: 'TENANT_011',
            message: 'Keycloak sync failed',
          }),
          { status: 500 }
        )
      );

    const request1 = new Request('http://localhost:3000/api/admin/tenants/t-1/suspend', {
      method: 'POST',
      headers: { origin: 'http://localhost:3000' },
    });
    const response1 = await suspendPost(request1, {
      params: Promise.resolve({ tenantId: 't-1' }),
    });
    expect(response1.status).toBe(400);
    const body1 = (await response1.json()) as { errorCode: string; message: string };
    expect(body1.errorCode).toBe('TENANT_017');
    expect(body1.message).toContain('tạm ngưng');
    expect(body1.message).not.toContain('Tổ chức');
    expect(body1.message).not.toContain('TENANT_017');

    const request2 = new Request('http://localhost:3000/api/admin/tenants/t-1/suspend', {
      method: 'POST',
      headers: { origin: 'http://localhost:3000' },
    });
    const response2 = await suspendPost(request2, {
      params: Promise.resolve({ tenantId: 't-1' }),
    });
    expect(response2.status).toBe(500);
    const body2 = (await response2.json()) as { errorCode: string; message: string };
    expect(body2.errorCode).toBe('TENANT_011');
    expect(body2.message).toContain('dịch vụ xác thực');
    expect(body2.message).not.toContain('Keycloak');
    expect(body2.message).not.toContain('TENANT_011');
  });

  it('maps TENANT_018 and TENANT_021 on activate to specific Vietnamese recovery copy', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            errorCode: 'TENANT_018',
            message: 'Already active',
          }),
          { status: 400 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            errorCode: 'TENANT_021',
            message: 'Not suspended',
          }),
          { status: 400 }
        )
      );

    const request1 = new Request('http://localhost:3000/api/admin/tenants/t-1/activate', {
      method: 'POST',
      headers: { origin: 'http://localhost:3000' },
    });
    const response1 = await activatePost(request1, {
      params: Promise.resolve({ tenantId: 't-1' }),
    });
    expect(response1.status).toBe(400);
    const body1 = (await response1.json()) as { errorCode: string; message: string };
    expect(body1.errorCode).toBe('TENANT_018');
    expect(body1.message).toContain('đang hoạt động');
    expect(body1.message).not.toContain('TENANT_018');

    const request2 = new Request('http://localhost:3000/api/admin/tenants/t-1/activate', {
      method: 'POST',
      headers: { origin: 'http://localhost:3000' },
    });
    const response2 = await activatePost(request2, {
      params: Promise.resolve({ tenantId: 't-1' }),
    });
    expect(response2.status).toBe(400);
    const body2 = (await response2.json()) as { errorCode: string; message: string };
    expect(body2.errorCode).toBe('TENANT_021');
    expect(body2.message).toContain('không ở trạng thái tạm ngưng');
    expect(body2.message).not.toContain('TENANT_021');
  });
});
