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

const samplePerformance = {
  fromDate: '2026-12-05',
  toDate: '2026-12-05',
  serviceId: null,
  staffId: null,
  totalCompletedServed: 30,
  overallAvgServeMinutes: 18,
  hourlyServeTrend: [{ hourSlot: 9, completedCount: 12, avgServeMinutes: 17, avgWaitMinutes: 6.5 }],
  serviceVariances: [
    {
      serviceId: 'svc-1',
      serviceCode: 'SVC-001',
      serviceName: 'Khám tổng quát',
      standardDurationMinutes: 15,
      actualAvgServeMinutes: 18,
      varianceMinutes: 3,
      servedCount: 30,
      overtimeCount: 4,
      overtimeRate: 13.3,
    },
  ],
  staffLeaderboard: [
    {
      staffId: 'staff-1',
      staffCode: 'STAFF-0001',
      staffName: 'Bác sĩ Lan',
      servedCount: 30,
      avgServeMinutes: 18,
      overtimeCount: 4,
      totalFeedbackCount: 9,
      positiveFeedbackCount: 8,
      positiveFeedbackRate: 88.9,
    },
  ],
  counterOvertimeAlerts: [
    {
      counterKey: 'counter:Quầy 02',
      counterLabel: 'Quầy 02',
      providerId: 'staff-1',
      providerName: 'Bác sĩ Lan',
      serviceName: 'Khám tổng quát',
      consecutiveOvertimeCount: 3,
      standardDurationMinutes: 15,
      thresholdMinutes: 30,
      lastTicketCode: 'A-015',
      lastActualMinutes: 25,
      severity: 'YELLOW',
    },
  ],
};

function successResponse(data: unknown = samplePerformance): Response {
  return new Response(JSON.stringify({ success: true, data }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

describe('GET /api/tenant/analytics/service-performance BFF route', () => {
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
      new Request('http://localhost:3000/api/tenant/analytics/service-performance')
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
      new Request('http://localhost:3000/api/tenant/analytics/service-performance')
    );
    expect(response.status).toBe(403);
  });

  it('defaults preset to TODAY, forwards trimmed filters, and returns counter overtime alerts', async () => {
    stubTenantAdmin('pk-alpha');

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(successResponse());

    const response = await GET(
      new Request(
        'http://localhost:3000/api/tenant/analytics/service-performance?serviceId=%20svc-1%20&staffId=%20staff-1%20&fromDate=2026-12-01&toDate=2026-12-07&tenantCode=spoofed'
      )
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.json();
    expect(body).toEqual({ success: true, data: samplePerformance });
    expect(body.data.counterOvertimeAlerts).toHaveLength(1);

    const [calledUrl, calledInit] = fetchSpy.mock.calls[0] ?? [];
    const parsedUrl = new URL(String(calledUrl));
    expect(`${parsedUrl.origin}${parsedUrl.pathname}`).toBe(
      'http://backend.local:8080/api/v1/dashboard/analytics/service-performance'
    );
    expect(parsedUrl.searchParams.get('preset')).toBe('TODAY');
    expect(parsedUrl.searchParams.get('serviceId')).toBe('svc-1');
    expect(parsedUrl.searchParams.get('staffId')).toBe('staff-1');
    expect(parsedUrl.searchParams.has('fromDate')).toBe(false);
    expect(parsedUrl.searchParams.has('toDate')).toBe(false);
    expect(parsedUrl.searchParams.has('tenantCode')).toBe(false);
    expect(calledInit?.method).toBe('GET');
    const headers = new Headers(calledInit?.headers);
    expect(headers.get('authorization')).toBe('Bearer tenant-admin-jwt');
    expect(headers.get('x-tenant-code')).toBe('pk-alpha');
  });

  it('sanitizes an invalid preset enum to TODAY', async () => {
    stubTenantAdmin('pk-alpha');
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(successResponse());

    const response = await GET(
      new Request(
        'http://localhost:3000/api/tenant/analytics/service-performance?preset=YESTERDAY&fromDate=2026-12-01&toDate=2026-12-07'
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
        'http://localhost:3000/api/tenant/analytics/service-performance?preset=CUSTOM&fromDate=2026-12-01&toDate=2026-12-31&serviceId=svc-1&staffId=staff-2'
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
        new Request(`http://localhost:3000/api/tenant/analytics/service-performance?${queryString}`)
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
      new Request('http://localhost:3000/api/tenant/analytics/service-performance?preset=TODAY')
    );

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.errorCode).toBe('DASH_001');
    expect(body.message).toBe(
      'Khoảng ngày không hợp lệ. Vui lòng chọn đủ ngày bắt đầu và ngày kết thúc hợp lệ.'
    );
    expect(body.message).not.toContain('DASH_001');
    expect(body.message).not.toContain('fromDate');
  });

  it('rejects malformed upstream payloads with 502 and plain Vietnamese copy', async () => {
    stubTenantAdmin('pk-alpha');

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      successResponse({
        totalCompletedServed: 'wrong',
        overallAvgServeMinutes: 18,
        counterOvertimeAlerts: [],
      })
    );

    const response = await GET(
      new Request('http://localhost:3000/api/tenant/analytics/service-performance?preset=TODAY')
    );

    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body.success).toBe(false);
    expect(body.message).toBe('Dữ liệu hiệu suất dịch vụ trả về không hợp lệ. Vui lòng thử lại.');
    expect(body.message).not.toContain('SYS_005');
  });
});
