/**
 * @jest-environment node
 */

import { DELETE, GET, PUT } from './route';

const mockCookieGet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

function stubTenantAdmin() {
  mockCookieGet.mockImplementation((name: string) => {
    if (name === 'nt_access_token') {
      return { name, value: 'tenant-admin-jwt' };
    }
    if (name === 'nt_session_meta') {
      return {
        name,
        value: JSON.stringify({
          userId: 'ta-1',
          email: 'admin@pk-alpha.vn',
          fullName: 'Nguyễn Văn An',
          primaryRole: 'TENANT_ADMIN',
          roles: ['TENANT_ADMIN'],
          tenantCode: 'pk-alpha',
        }),
      };
    }
    return undefined;
  });
}

describe('/api/tenant/services/[serviceId] BFF route', () => {
  const originalBackendUrl = process.env.NEXTTURN_BACKEND_URL;

  beforeEach(() => {
    process.env.NEXTTURN_BACKEND_URL = 'http://backend.local:8080';
    stubTenantAdmin();
  });

  afterEach(() => {
    if (originalBackendUrl === undefined) {
      delete process.env.NEXTTURN_BACKEND_URL;
    } else {
      process.env.NEXTTURN_BACKEND_URL = originalBackendUrl;
    }
    mockCookieGet.mockReset();
    jest.restoreAllMocks();
  });

  it('proxies GET and PUT for a service', async () => {
    const sample = {
      id: 'svc-1',
      serviceCode: 'SVC-001',
      serviceName: 'Khám tổng quát',
      standardDuration: 30,
      price: 200000,
      status: 'ACTIVE',
    };

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: sample }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const getResp = await GET(new Request('http://localhost:3000/api/tenant/services/svc-1'), {
      params: Promise.resolve({ serviceId: 'svc-1' }),
    });
    expect(getResp.status).toBe(200);
    expect((await getResp.json()).data).toEqual(sample);

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: sample }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const putResp = await PUT(
      new Request('http://localhost:3000/api/tenant/services/svc-1', {
        method: 'PUT',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          serviceName: 'Khám tổng quát',
          standardDuration: 30,
          price: 200000,
          status: 'ACTIVE',
        }),
      }),
      { params: Promise.resolve({ serviceId: 'svc-1' }) }
    );
    expect(putResp.status).toBe(200);
  });

  it('maps 409 SVC_004 on soft DELETE into plain Vietnamese with the active count and zero raw codes', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'SVC_004',
          message: 'Cannot deactivate service: 5 active appointments exist',
        }),
        { status: 409, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await DELETE(
      new Request('http://localhost:3000/api/tenant/services/svc-1', {
        method: 'DELETE',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
        },
      }),
      { params: Promise.resolve({ serviceId: 'svc-1' }) }
    );

    expect(response.status).toBe(409);
    const json = await response.json();
    expect(json.message).toContain('5');
    expect(json.message).toContain('lịch hẹn hoặc phiếu chờ đang hoạt động');
    expect(json.message).not.toContain('SVC_004');
  });
});
