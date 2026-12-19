/**
 * @jest-environment node
 */

import { GET, POST } from './route';

const mockCookieGet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

function stubTenantAdmin(tenantCode = 'pk-alpha') {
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
          tenantCode,
        }),
      };
    }
    return undefined;
  });
}

describe('/api/tenant/services BFF route', () => {
  const originalBackendUrl = process.env.NEXTTURN_BACKEND_URL;

  beforeEach(() => {
    process.env.NEXTTURN_BACKEND_URL = 'http://backend.local:8080';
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

  it('rejects unauthenticated requests with 401', async () => {
    mockCookieGet.mockReturnValue(undefined);
    const response = await GET(new Request('http://localhost:3000/api/tenant/services'));
    expect(response.status).toBe(401);
  });

  it('rejects non-TENANT_ADMIN roles with 403', async () => {
    mockCookieGet.mockImplementation((name: string) => {
      if (name === 'nt_access_token') {
        return { name, value: 'counter-jwt' };
      }
      if (name === 'nt_session_meta') {
        return {
          name,
          value: JSON.stringify({
            userId: 'cs-1',
            email: 'counter@pk-alpha.vn',
            fullName: 'Lê Minh',
            primaryRole: 'COUNTER_STAFF',
            roles: ['COUNTER_STAFF'],
            tenantCode: 'pk-alpha',
          }),
        };
      }
      return undefined;
    });

    const response = await GET(new Request('http://localhost:3000/api/tenant/services'));
    expect(response.status).toBe(403);
  });

  it('translates 1-based page to 0-based, clamps size, sanitizes invalid sort, injects X-Tenant-Code, and normalizes pagination', async () => {
    stubTenantAdmin('pk-alpha');

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: [
            {
              id: 'svc-1',
              serviceCode: 'SVC-001',
              serviceName: 'Khám tổng quát',
              standardDuration: 20,
              price: 150000,
              status: 'ACTIVE',
            },
          ],
          pagination: {
            page: 1,
            size: 100,
            totalElements: 120,
            totalPages: 2,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await GET(
      new Request(
        'http://localhost:3000/api/tenant/services?page=2&size=500&sort=badField&dir=invalid&keyword=Khám&status=ACTIVE'
      )
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.data).toEqual({
      items: [
        {
          id: 'svc-1',
          serviceCode: 'SVC-001',
          serviceName: 'Khám tổng quát',
          standardDuration: 20,
          price: 150000,
          status: 'ACTIVE',
        },
      ],
      page: 2,
      size: 100,
      totalElements: 120,
      totalPages: 2,
      clamped: false,
    });

    const [calledUrl, calledInit] = fetchSpy.mock.calls[0];
    const parsedUrl = new URL(String(calledUrl));
    expect(parsedUrl.pathname).toBe('/api/v1/services');
    expect(parsedUrl.searchParams.get('page')).toBe('1');
    expect(parsedUrl.searchParams.get('size')).toBe('100');
    expect(parsedUrl.searchParams.get('sort')).toBe('serviceCode,asc');
    expect(parsedUrl.searchParams.get('keyword')).toBe('Khám');
    expect(parsedUrl.searchParams.get('status')).toBe('ACTIVE');
    expect((calledInit?.headers as Record<string, string>)['X-Tenant-Code']).toBe('pk-alpha');
  });

  it('validates POST payload and maps 409 SVC_001 into plain Vietnamese copy', async () => {
    stubTenantAdmin('pk-alpha');

    const badResponse = await POST(
      new Request('http://localhost:3000/api/tenant/services', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ serviceName: 'A<B>', standardDuration: 0, price: -1 }),
      })
    );
    expect(badResponse.status).toBe(400);
    const badJson = await badResponse.json();
    expect(badJson.data.serviceName).toBeDefined();
    expect(badJson.data.standardDuration).toBeDefined();
    expect(badJson.data.price).toBeDefined();

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'SVC_001',
          message: 'Duplicate service name',
        }),
        { status: 409, headers: { 'content-type': 'application/json' } }
      )
    );

    const dupResponse = await POST(
      new Request('http://localhost:3000/api/tenant/services', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          serviceName: 'Khám tổng quát',
          standardDuration: 20,
          price: 150000,
        }),
      })
    );
    expect(dupResponse.status).toBe(409);
    const dupJson = await dupResponse.json();
    expect(dupJson.message).toContain('Tên dịch vụ đã tồn tại');
    expect(dupJson.message).not.toContain('SVC_001');
  });
});
