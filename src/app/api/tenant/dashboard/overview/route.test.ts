/**
 * @jest-environment node
 */

import { GET } from './route';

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

const sampleOverview = {
  workDate: '2026-12-05',
  generatedAt: '2026-12-05T07:33:16.224845962',
  totalTickets: 42,
  appointmentTickets: 17,
  walkInTickets: 25,
  completedTickets: 30,
  waitingTickets: 4,
  servingTickets: 2,
  noShowTickets: 3,
  totalAppointments: 20,
  cancelledAppointments: 1,
  noShowRate: 12.5,
  cancellationRate: 5,
  noShowSeverity: 'YELLOW',
  avgServeMinutes: 18,
  avgCsatRating: 4.6,
  totalFeedbacksToday: 9,
};

describe('GET /api/tenant/dashboard/overview BFF route', () => {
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
    const response = await GET(new Request('http://localhost:3000/api/tenant/dashboard/overview'));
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

    const response = await GET(new Request('http://localhost:3000/api/tenant/dashboard/overview'));
    expect(response.status).toBe(403);
  });

  it('proxies GET /api/v1/dashboard/overview with server-derived X-Tenant-Code and returns validated data', async () => {
    stubTenantAdmin('pk-alpha');

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: sampleOverview,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await GET(
      new Request('http://localhost:3000/api/tenant/dashboard/overview?tenantCode=spoofed')
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.json();
    expect(body).toEqual({ success: true, data: sampleOverview });

    const [calledUrl, calledInit] = fetchSpy.mock.calls[0] ?? [];
    expect(String(calledUrl)).toBe('http://backend.local:8080/api/v1/dashboard/overview');
    expect(calledInit?.method).toBe('GET');
    expect(calledInit?.cache).toBe('no-store');
    const headers = new Headers(calledInit?.headers);
    expect(headers.get('authorization')).toBe('Bearer tenant-admin-jwt');
    expect(headers.get('x-tenant-code')).toBe('pk-alpha');
    expect(headers.get('accept')).toBe('application/json');
  });

  it('translates upstream errors into Vietnamese copy without raw backend error codes', async () => {
    stubTenantAdmin('pk-alpha');

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'SYS_005',
          message: 'Database unavailable',
        }),
        { status: 500, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await GET(new Request('http://localhost:3000/api/tenant/dashboard/overview'));

    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body.success).toBe(false);
    expect(body.errorCode).toBe('SYS_005');
    expect(body.message).toBe(
      'Không thể hoàn tất thao tác do sự cố nền tảng. Vui lòng thử lại sau.'
    );
    expect(body.message).not.toContain('SYS_005');
    expect(body.message).not.toContain('Database unavailable');
  });

  it('rejects malformed upstream payloads with 502 and plain Vietnamese copy', async () => {
    stubTenantAdmin('pk-alpha');

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: { totalTickets: 'not-a-number' },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await GET(new Request('http://localhost:3000/api/tenant/dashboard/overview'));

    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body.success).toBe(false);
    expect(body.message).toBe('Dữ liệu tổng quan vận hành trả về không hợp lệ. Vui lòng thử lại.');
    expect(body.message).not.toContain('SYS_005');
  });
});
