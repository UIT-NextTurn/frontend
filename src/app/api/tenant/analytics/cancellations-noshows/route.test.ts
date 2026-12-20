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

const sampleAnalytics = {
  fromDate: '2026-12-20',
  toDate: '2026-12-20',
  serviceId: null,
  staffId: null,
  totalTickets: 42,
  completedTickets: 30,
  noShowTickets: 3,
  noShowRate: 7.1,
  totalAppointments: 20,
  cancelledAppointments: 1,
  cancellationRate: 5,
  appointmentTickets: 17,
  walkInTickets: 25,
  appointmentShareRate: 40.5,
  walkInShareRate: 59.5,
  hourlyBreakdown: [
    { hourSlot: 9, totalTickets: 12, completedTickets: 9, noShowTickets: 1, avgWaitMinutes: 6.5 },
  ],
  serviceBreakdown: [
    {
      serviceId: 'svc-1',
      serviceCode: 'SVC-001',
      serviceName: 'Khám tổng quát',
      totalTickets: 42,
      completedTickets: 30,
      noShowTickets: 3,
      noShowRate: 7.1,
      totalAppointments: 20,
      cancelledAppointments: 1,
      cancellationRate: 5,
    },
  ],
};

function successResponse(data: unknown = sampleAnalytics): Response {
  return new Response(JSON.stringify({ success: true, data }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

describe('GET /api/tenant/analytics/cancellations-noshows BFF route', () => {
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
    const response = await GET(
      new Request('http://localhost:3000/api/tenant/analytics/cancellations-noshows')
    );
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

    const response = await GET(
      new Request('http://localhost:3000/api/tenant/analytics/cancellations-noshows')
    );
    expect(response.status).toBe(403);
  });

  it('defaults preset to TODAY, forwards trimmed filters, and returns analytics with no-store', async () => {
    stubTenantAdmin('pk-alpha');
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(successResponse());

    const response = await GET(
      new Request(
        'http://localhost:3000/api/tenant/analytics/cancellations-noshows?serviceId=%20svc-1%20&staffId=%20staff-1%20&fromDate=2026-12-01&toDate=2026-12-07&tenantCode=spoofed'
      )
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ success: true, data: sampleAnalytics });

    const [calledUrl, calledInit] = fetchSpy.mock.calls[0] ?? [];
    const parsedUrl = new URL(String(calledUrl));
    expect(`${parsedUrl.origin}${parsedUrl.pathname}`).toBe(
      'http://backend.local:8080/api/v1/dashboard/analytics/cancellations-noshows'
    );
    expect(parsedUrl.searchParams.get('preset')).toBe('TODAY');
    expect(parsedUrl.searchParams.get('serviceId')).toBe('svc-1');
    expect(parsedUrl.searchParams.get('staffId')).toBe('staff-1');
    expect(parsedUrl.searchParams.has('fromDate')).toBe(false);
    expect(parsedUrl.searchParams.has('toDate')).toBe(false);
    expect(parsedUrl.searchParams.has('tenantCode')).toBe(false);
    const headers = new Headers(calledInit?.headers);
    expect(headers.get('authorization')).toBe('Bearer tenant-admin-jwt');
    expect(headers.get('x-tenant-code')).toBe('pk-alpha');
  });

  it('sanitizes invalid preset enums to TODAY and drops dates outside CUSTOM', async () => {
    stubTenantAdmin('pk-alpha');
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(successResponse());

    const response = await GET(
      new Request(
        'http://localhost:3000/api/tenant/analytics/cancellations-noshows?preset=YESTERDAY&fromDate=2026-12-01&toDate=2026-12-07'
      )
    );

    expect(response.status).toBe(200);
    const [calledUrl] = fetchSpy.mock.calls[0] ?? [];
    const parsedUrl = new URL(String(calledUrl));
    expect(parsedUrl.searchParams.get('preset')).toBe('TODAY');
    expect(parsedUrl.searchParams.has('fromDate')).toBe(false);
    expect(parsedUrl.searchParams.has('toDate')).toBe(false);
  });

  it('forwards a complete CUSTOM date range and filters', async () => {
    stubTenantAdmin('pk-alpha');
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(successResponse());

    const response = await GET(
      new Request(
        'http://localhost:3000/api/tenant/analytics/cancellations-noshows?preset=CUSTOM&fromDate=2026-12-01&toDate=2026-12-31&serviceId=svc-1&staffId=staff-2'
      )
    );

    expect(response.status).toBe(200);
    const [calledUrl] = fetchSpy.mock.calls[0] ?? [];
    const parsedUrl = new URL(String(calledUrl));
    expect(parsedUrl.searchParams.get('preset')).toBe('CUSTOM');
    expect(parsedUrl.searchParams.get('fromDate')).toBe('2026-12-01');
    expect(parsedUrl.searchParams.get('toDate')).toBe('2026-12-31');
    expect(parsedUrl.searchParams.get('serviceId')).toBe('svc-1');
    expect(parsedUrl.searchParams.get('staffId')).toBe('staff-2');
  });

  it.each([
    { scenario: 'missing toDate', queryString: 'preset=CUSTOM&fromDate=2026-12-01' },
    { scenario: 'missing fromDate', queryString: 'preset=CUSTOM&toDate=2026-12-07' },
    {
      scenario: 'inverted range',
      queryString: 'preset=CUSTOM&fromDate=2026-12-08&toDate=2026-12-07',
    },
    {
      scenario: 'impossible date',
      queryString: 'preset=CUSTOM&fromDate=2026-02-30&toDate=2026-03-01',
    },
  ])(
    'blocks CUSTOM requests with $scenario before calling the backend',
    async ({ queryString }) => {
      stubTenantAdmin('pk-alpha');
      const fetchSpy = jest.spyOn(global, 'fetch');

      const response = await GET(
        new Request(
          `http://localhost:3000/api/tenant/analytics/cancellations-noshows?${queryString}`
        )
      );

      expect(response.status).toBe(400);
      const body = await response.json();
      expect(body.success).toBe(false);
      expect(body.errorCode).toBe('DASH_001');
      expect(body.message).toBe(
        'Khoảng ngày không hợp lệ. Vui lòng chọn đủ ngày bắt đầu và ngày kết thúc hợp lệ.'
      );
      expect(body.message).not.toContain('DASH_001');
      expect(fetchSpy).not.toHaveBeenCalled();
    }
  );

  it('maps upstream DASH_001 errors to plain Vietnamese copy', async () => {
    stubTenantAdmin('pk-alpha');
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'DASH_001',
          message: 'fromDate must be before or equal to toDate',
        }),
        { status: 400, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await GET(
      new Request('http://localhost:3000/api/tenant/analytics/cancellations-noshows?preset=TODAY')
    );

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.errorCode).toBe('DASH_001');
    expect(body.message).toBe(
      'Khoảng ngày không hợp lệ. Vui lòng chọn đủ ngày bắt đầu và ngày kết thúc hợp lệ.'
    );
    expect(body.message).not.toContain('DASH_001');
  });

  it('rejects malformed upstream payloads with 502 and plain Vietnamese copy', async () => {
    stubTenantAdmin('pk-alpha');
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      successResponse({
        totalTickets: 'wrong',
        completedTickets: 30,
      })
    );

    const response = await GET(
      new Request('http://localhost:3000/api/tenant/analytics/cancellations-noshows?preset=TODAY')
    );

    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body.success).toBe(false);
    expect(body.message).toBe(
      'Dữ liệu hủy lịch và vắng mặt trả về không hợp lệ. Vui lòng thử lại.'
    );
    expect(body.message).not.toContain('SYS_005');
  });
});
