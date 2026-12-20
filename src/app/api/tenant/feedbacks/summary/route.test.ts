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

const sampleSummary = {
  totalFeedbacks: 9,
  averageRating: 4.4,
  csatPercentage: 77.8,
  negativeCount: 1,
  ratingDistribution: { '1': 1, '2': 0, '3': 1, '4': 2, '5': 5 },
};

describe('GET /api/tenant/feedbacks/summary BFF route', () => {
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
    const response = await GET(new Request('http://localhost:3000/api/tenant/feedbacks/summary'));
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

    const response = await GET(new Request('http://localhost:3000/api/tenant/feedbacks/summary'));
    expect(response.status).toBe(403);
  });

  it('forwards the active filters without paging or sort parameters and returns the summary', async () => {
    stubTenantAdmin('pk-alpha');

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: sampleSummary }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const response = await GET(
      new Request(
        'http://localhost:3000/api/tenant/feedbacks/summary?ratingScore=4&negativeOnly=true&serviceId=svc-1&providerId=staff-1&fromDate=2026-12-01&toDate=2026-12-31&page=3&size=50&sort=createdAt,desc&dir=asc'
      )
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.json();
    expect(body).toEqual({ success: true, data: sampleSummary });

    const [calledUrl, calledInit] = fetchSpy.mock.calls[0];
    const parsedUrl = new URL(String(calledUrl));
    expect(parsedUrl.pathname).toBe('/api/v1/feedbacks/summary');
    expect(parsedUrl.searchParams.get('ratingScore')).toBe('4');
    expect(parsedUrl.searchParams.get('negativeOnly')).toBe('true');
    expect(parsedUrl.searchParams.get('serviceId')).toBe('svc-1');
    expect(parsedUrl.searchParams.get('providerId')).toBe('staff-1');
    expect(parsedUrl.searchParams.get('fromDate')).toBe('2026-12-01');
    expect(parsedUrl.searchParams.get('toDate')).toBe('2026-12-31');
    expect(parsedUrl.searchParams.has('page')).toBe(false);
    expect(parsedUrl.searchParams.has('size')).toBe(false);
    expect(parsedUrl.searchParams.has('sort')).toBe(false);
    expect(parsedUrl.searchParams.has('dir')).toBe(false);
    expect((calledInit?.headers as Record<string, string>)['X-Tenant-Code']).toBe('pk-alpha');
  });

  it('drops invalid filter values while keeping valid ones', async () => {
    stubTenantAdmin('pk-alpha');
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: sampleSummary }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const response = await GET(
      new Request(
        'http://localhost:3000/api/tenant/feedbacks/summary?ratingScore=9&negativeOnly=TRUE&serviceId=%20%20'
      )
    );

    expect(response.status).toBe(200);
    const parsedUrl = new URL(String(fetchSpy.mock.calls[0][0]));
    expect(parsedUrl.searchParams.has('ratingScore')).toBe(false);
    expect(parsedUrl.searchParams.has('negativeOnly')).toBe(false);
    expect(parsedUrl.searchParams.has('serviceId')).toBe(false);
  });

  it('rejects one-sided or inverted date ranges with a Vietnamese message and no upstream call', async () => {
    stubTenantAdmin('pk-alpha');
    const fetchSpy = jest.spyOn(global, 'fetch');

    for (const search of [
      'fromDate=2026-12-01',
      'toDate=2026-12-31',
      'fromDate=2026-12-31&toDate=2026-12-01',
    ]) {
      const response = await GET(
        new Request(`http://localhost:3000/api/tenant/feedbacks/summary?${search}`)
      );
      expect(response.status).toBe(400);
      const body = await response.json();
      expect(body.errorCode).toBe('SYS_006');
      expect(body.message).toContain('Khoảng ngày không hợp lệ');
      expect(body.message).not.toMatch(/SYS_\d+/);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns 502 when the summary payload is malformed', async () => {
    stubTenantAdmin('pk-alpha');
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { totalFeedbacks: 'nope' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const response = await GET(new Request('http://localhost:3000/api/tenant/feedbacks/summary'));
    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body.message).toContain('Dữ liệu tổng hợp đánh giá trải nghiệm trả về không hợp lệ');
    expect(body.message).not.toMatch(/SYS_\d+/);
  });

  it('maps upstream failures to Vietnamese copy without exposing raw error codes', async () => {
    stubTenantAdmin('pk-alpha');
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: false, errorCode: 'SYS_005', message: 'Internal' }), {
        status: 500,
        headers: { 'content-type': 'application/json' },
      })
    );

    const response = await GET(new Request('http://localhost:3000/api/tenant/feedbacks/summary'));
    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body.message).not.toMatch(/SYS_\d+/);
    expect(body.message.length).toBeGreaterThan(0);
  });
});
