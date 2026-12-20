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

const sampleFeedback = {
  id: 'fb-1',
  ticketId: 'tk-1',
  ticketCode: 'A-001',
  customerName: 'Nguyễn Văn Bình',
  customerPhone: '0901234567',
  serviceId: 'svc-1',
  serviceName: 'Khám tổng quát',
  providerId: 'staff-1',
  providerName: 'Bác sĩ Lan',
  ratingScore: 2,
  criteriaRatings: { 'Thời gian chờ': 2 },
  comment: 'Chờ lâu',
  negativeFlag: true,
  createdAt: '2026-12-05T07:33:16.224845962',
};

describe('GET /api/tenant/feedbacks BFF route', () => {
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
    const response = await GET(new Request('http://localhost:3000/api/tenant/feedbacks'));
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

    const response = await GET(new Request('http://localhost:3000/api/tenant/feedbacks'));
    expect(response.status).toBe(403);
  });

  it('normalizes a nested Spring Page, translates 1-based page, caps size, sanitizes filters, and never forwards sort', async () => {
    stubTenantAdmin('pk-alpha');

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            content: [sampleFeedback],
            number: 1,
            size: 100,
            totalElements: 120,
            totalPages: 2,
            first: false,
            last: true,
          },
          pagination: null,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await GET(
      new Request(
        'http://localhost:3000/api/tenant/feedbacks?page=2&size=500&ratingScore=6&negativeOnly=false&serviceId=svc-1&providerId=staff-1&fromDate=2026-12-01&toDate=2026-12-31&sort=createdAt,desc&dir=asc'
      )
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.json();
    expect(body).toEqual({
      success: true,
      data: {
        items: [sampleFeedback],
        page: 2,
        size: 100,
        totalElements: 120,
        totalPages: 2,
        clamped: false,
      },
    });

    const [calledUrl, calledInit] = fetchSpy.mock.calls[0];
    const parsedUrl = new URL(String(calledUrl));
    expect(parsedUrl.pathname).toBe('/api/v1/feedbacks');
    expect(parsedUrl.searchParams.get('page')).toBe('1');
    expect(parsedUrl.searchParams.get('size')).toBe('100');
    expect(parsedUrl.searchParams.get('ratingScore')).toBeNull();
    expect(parsedUrl.searchParams.get('negativeOnly')).toBeNull();
    expect(parsedUrl.searchParams.get('serviceId')).toBe('svc-1');
    expect(parsedUrl.searchParams.get('providerId')).toBe('staff-1');
    expect(parsedUrl.searchParams.get('fromDate')).toBe('2026-12-01');
    expect(parsedUrl.searchParams.get('toDate')).toBe('2026-12-31');
    expect(parsedUrl.searchParams.has('sort')).toBe(false);
    expect(parsedUrl.searchParams.has('dir')).toBe(false);
    expect((calledInit?.headers as Record<string, string>)['X-Tenant-Code']).toBe('pk-alpha');
  });

  it('forwards valid ratingScore and negativeOnly=true and clamps out-of-range pages', async () => {
    stubTenantAdmin('pk-alpha');

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            content: [sampleFeedback],
            number: 4,
            size: 20,
            totalElements: 1,
            totalPages: 1,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await GET(
      new Request(
        'http://localhost:3000/api/tenant/feedbacks?page=5&ratingScore=4&negativeOnly=true'
      )
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.data).toEqual({
      items: [sampleFeedback],
      page: 1,
      size: 20,
      totalElements: 1,
      totalPages: 1,
      clamped: true,
    });

    const parsedUrl = new URL(String(fetchSpy.mock.calls[0][0]));
    expect(parsedUrl.searchParams.get('page')).toBe('4');
    expect(parsedUrl.searchParams.get('size')).toBe('20');
    expect(parsedUrl.searchParams.get('ratingScore')).toBe('4');
    expect(parsedUrl.searchParams.get('negativeOnly')).toBe('true');
  });

  it('rejects one-sided or inverted date ranges with a Vietnamese message and no upstream call', async () => {
    stubTenantAdmin('pk-alpha');
    const fetchSpy = jest.spyOn(global, 'fetch');

    for (const search of [
      'fromDate=2026-12-01',
      'toDate=2026-12-31',
      'fromDate=2026-12-31&toDate=2026-12-01',
      'fromDate=2026-12-01&toDate=bad',
    ]) {
      const response = await GET(
        new Request(`http://localhost:3000/api/tenant/feedbacks?${search}`)
      );
      expect(response.status).toBe(400);
      const body = await response.json();
      expect(body.success).toBe(false);
      expect(body.errorCode).toBe('SYS_006');
      expect(body.message).toContain('Khoảng ngày không hợp lệ');
      expect(body.message).not.toMatch(/SYS_\d+/);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns 502 when the nested Spring Page payload is malformed', async () => {
    stubTenantAdmin('pk-alpha');
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { content: 'nope' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const response = await GET(new Request('http://localhost:3000/api/tenant/feedbacks'));
    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body.message).toContain('Dữ liệu đánh giá trải nghiệm trả về không hợp lệ');
    expect(body.message).not.toMatch(/SYS_\d+/);
  });

  it('maps upstream failures to Vietnamese copy without exposing raw error codes', async () => {
    stubTenantAdmin('pk-alpha');
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: false, errorCode: 'SYS_005', message: 'Internal error' }),
          { status: 500, headers: { 'content-type': 'application/json' } }
        )
      );

    const response = await GET(new Request('http://localhost:3000/api/tenant/feedbacks'));
    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body.message).not.toMatch(/SYS_\d+/);
    expect(body.message.length).toBeGreaterThan(0);
  });
});
