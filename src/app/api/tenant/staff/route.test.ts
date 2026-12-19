/**
 * @jest-environment node
 */

import { DELETE, PUT as PUT_STAFF } from './[staffId]/route';
import { PUT as PUT_SERVICES } from './[staffId]/services/route';
import { GET, POST } from './route';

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

describe('/api/tenant/staff BFF routes', () => {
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

  it('caps size to 100 and sanitizes sort whitelist on GET /api/tenant/staff', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: [
            {
              id: 'stf-1',
              staffCode: 'STF-001',
              fullName: 'Bác sĩ Lan',
              email: 'lan@pk-alpha.vn',
              phoneNumber: '0901234567',
              role: 'SPECIALIST',
              status: 'ACTIVE',
              assignedServices: [],
            },
          ],
          pagination: { page: 0, size: 100, totalElements: 1, totalPages: 1 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await GET(
      new Request('http://localhost:3000/api/tenant/staff?page=1&size=999&sort=unknown&dir=wrong')
    );

    expect(response.status).toBe(200);
    const [calledUrl] = fetchSpy.mock.calls[0];
    const parsedUrl = new URL(String(calledUrl));
    expect(parsedUrl.searchParams.get('size')).toBe('100');
    expect(parsedUrl.searchParams.get('sort')).toBe('staffCode,asc');
  });

  it('hardcodes hardDelete=false on DELETE /api/tenant/staff/[staffId]', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const response = await DELETE(
      new Request('http://localhost:3000/api/tenant/staff/stf-1?hardDelete=true', {
        method: 'DELETE',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
        },
      }),
      { params: Promise.resolve({ staffId: 'stf-1' }) }
    );

    expect(response.status).toBe(200);
    const [calledUrl] = fetchSpy.mock.calls[0];
    const parsedUrl = new URL(String(calledUrl));
    expect(parsedUrl.searchParams.get('hardDelete')).toBe('false');
  });

  it('validates Vietnamese phone on POST and surfaces STF_006 warning on PUT deactivation', async () => {
    const badPhoneResp = await POST(
      new Request('http://localhost:3000/api/tenant/staff', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          fullName: 'Nguyễn Văn B',
          email: 'b@pk-alpha.vn',
          phoneNumber: '0123456789',
          role: 'COUNTER',
        }),
      })
    );
    expect(badPhoneResp.status).toBe(400);

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'STF_006',
          message: 'Staff has scheduled shifts',
        }),
        { status: 409, headers: { 'content-type': 'application/json' } }
      )
    );

    const stf006Resp = await PUT_STAFF(
      new Request('http://localhost:3000/api/tenant/staff/stf-1', {
        method: 'PUT',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          fullName: 'Bác sĩ Lan',
          phoneNumber: '0901234567',
          role: 'SPECIALIST',
          status: 'INACTIVE',
        }),
      }),
      { params: Promise.resolve({ staffId: 'stf-1' }) }
    );

    expect(stf006Resp.status).toBe(409);
    const json = await stf006Resp.json();
    expect(json.message).toContain('ca làm việc đã lên lịch');
    expect(json.message).not.toContain('STF_006');
  });

  it('deduplicates serviceIds and rejects empty assignment on PUT /services', async () => {
    const emptyResp = await PUT_SERVICES(
      new Request('http://localhost:3000/api/tenant/staff/stf-1/services', {
        method: 'PUT',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ serviceIds: [] }),
      }),
      { params: Promise.resolve({ staffId: 'stf-1' }) }
    );
    expect(emptyResp.status).toBe(400);

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            id: 'stf-1',
            staffCode: 'STF-001',
            fullName: 'Bác sĩ Lan',
            role: 'SPECIALIST',
            status: 'ACTIVE',
            assignedServices: [],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const okResp = await PUT_SERVICES(
      new Request('http://localhost:3000/api/tenant/staff/stf-1/services', {
        method: 'PUT',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ serviceIds: ['svc-1', 'svc-1', 'svc-2'] }),
      }),
      { params: Promise.resolve({ staffId: 'stf-1' }) }
    );

    expect(okResp.status).toBe(200);
    const [, init] = fetchSpy.mock.calls[0];
    expect(JSON.parse(String(init?.body))).toEqual({ serviceIds: ['svc-1', 'svc-2'] });
  });
});
