/** @jest-environment node */

import { POST as activatePost } from './activate/route';
import { POST as rejectPost } from './reject/route';
import { DELETE, GET } from './route';
import { POST as suspendPost } from './suspend/route';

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

describe('Tenant lifecycle BFF routes ([tenantId], reject, suspend, activate)', () => {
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

  it('GET /api/admin/tenants/[tenantId] returns tenant detail', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { id: 't-1', status: 'ACTIVE' } }), {
        status: 200,
      })
    );

    const res = await GET(new Request('http://localhost:3000/api/admin/tenants/t-1'), {
      params: Promise.resolve({ tenantId: 't-1' }),
    });
    expect(res.status).toBe(200);
  });

  it('DELETE on upstream 204 returns HTTP 200 with null data and Cache-Control: no-store', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(new Response(null, { status: 204 }));

    const res = await DELETE(
      new Request('http://localhost:3000/api/admin/tenants/t-1', {
        method: 'DELETE',
        headers: { origin: 'http://localhost:3000' },
      }),
      { params: Promise.resolve({ tenantId: 't-1' }) }
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ success: true, data: null });
  });

  it('DELETE maps 409 TENANT_016 without leaking raw code in message', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'TENANT_016' }), { status: 409 })
      );

    const res = await DELETE(
      new Request('http://localhost:3000/api/admin/tenants/t-1', {
        method: 'DELETE',
        headers: { origin: 'http://localhost:3000' },
      }),
      { params: Promise.resolve({ tenantId: 't-1' }) }
    );
    expect(res.status).toBe(409);
    const json = (await res.json()) as { errorCode: string; message: string };
    expect(json.errorCode).toBe('TENANT_016');
    expect(json.message).not.toContain('TENANT_016');
  });

  it('reject validates blank reason (TENANT_020) and maps TENANT_019', async () => {
    const blankRes = await rejectPost(
      new Request('http://localhost:3000/api/admin/tenants/t-1/reject', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ reason: '   ' }),
      }),
      { params: Promise.resolve({ tenantId: 't-1' }) }
    );
    expect(blankRes.status).toBe(400);

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'TENANT_019' }), { status: 409 })
      );
    const staleRes = await rejectPost(
      new Request('http://localhost:3000/api/admin/tenants/t-1/reject', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ reason: 'Hồ sơ thiếu giấy phép' }),
      }),
      { params: Promise.resolve({ tenantId: 't-1' }) }
    );
    expect(staleRes.status).toBe(409);
  });

  it('suspend and activate proxy POST requests cleanly', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: { status: 'SUSPENDED' } }), {
          status: 200,
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: { status: 'ACTIVE' } }), {
          status: 200,
        })
      );

    const suspendRes = await suspendPost(
      new Request('http://localhost:3000/api/admin/tenants/t-1/suspend', {
        method: 'POST',
        headers: { origin: 'http://localhost:3000' },
      }),
      { params: Promise.resolve({ tenantId: 't-1' }) }
    );
    expect(suspendRes.status).toBe(200);

    const activateRes = await activatePost(
      new Request('http://localhost:3000/api/admin/tenants/t-1/activate', {
        method: 'POST',
        headers: { origin: 'http://localhost:3000' },
      }),
      { params: Promise.resolve({ tenantId: 't-1' }) }
    );
    expect(activateRes.status).toBe(200);
  });
});
