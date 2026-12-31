/**
 * @jest-environment node
 */

import { resetTenantTimeZoneCache } from '@/lib/bff/tenant-timezone';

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

function exportResponse(
  body: string | ArrayBuffer = 'ticketCode,status\nA-001,COMPLETED\n',
  headers: Record<string, string> = {
    'content-type': 'text/csv; charset=UTF-8',
    'content-disposition':
      'attachment; filename="nextturn-report-pk-alpha-2026-12-20_to_2026-12-20.csv"',
  }
): Response {
  return new Response(body, { status: 200, headers });
}

function jsonError(status: number, errorCode: string, message: string): Response {
  return new Response(JSON.stringify({ success: false, errorCode, message }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('GET /api/tenant/analytics/export BFF route', () => {
  const originalBackendUrl = process.env.NEXTTURN_BACKEND_URL;

  beforeEach(() => {
    process.env.NEXTTURN_BACKEND_URL = 'http://backend.local:8080';
    resetTenantTimeZoneCache();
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
      new Request('http://localhost:3000/api/tenant/analytics/export?format=CSV')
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
      new Request('http://localhost:3000/api/tenant/analytics/export?format=CSV')
    );
    expect(response.status).toBe(403);
  });

  it('forwards CSV export, sanitizes the upstream filename, forwards Content-Type, and sets no-store', async () => {
    stubTenantAdmin('pk-alpha');
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      exportResponse('ticket bytes', {
        'content-type': 'text/csv; charset=UTF-8',
        'content-disposition': 'attachment; filename="../../Báo cáo tháng 12.csv"',
      })
    );

    const response = await GET(
      new Request(
        'http://localhost:3000/api/tenant/analytics/export?format=PDF&preset=LAST_7_DAYS&fromDate=2026-12-01&toDate=2026-12-07&serviceId=%20svc-1%20&staffId=staff-2&tenantCode=spoofed'
      )
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/csv; charset=UTF-8');
    expect(response.headers.get('content-disposition')).toBe(
      'attachment; filename="B_o_c_o_th_ng_12.csv"'
    );
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.text()).toBe('ticket bytes');

    const [calledUrl, calledInit] = fetchSpy.mock.calls[0] ?? [];
    const parsedUrl = new URL(String(calledUrl));
    expect(`${parsedUrl.origin}${parsedUrl.pathname}`).toBe(
      'http://backend.local:8080/api/v1/dashboard/export'
    );
    expect(parsedUrl.searchParams.get('format')).toBe('CSV');
    expect(parsedUrl.searchParams.get('preset')).toBe('LAST_7_DAYS');
    expect(parsedUrl.searchParams.has('fromDate')).toBe(false);
    expect(parsedUrl.searchParams.has('toDate')).toBe(false);
    expect(parsedUrl.searchParams.get('serviceId')).toBe('svc-1');
    expect(parsedUrl.searchParams.get('staffId')).toBe('staff-2');
    expect(parsedUrl.searchParams.has('tenantCode')).toBe(false);
    expect(calledInit?.method).toBe('GET');
    const headers = new Headers(calledInit?.headers);
    expect(headers.get('authorization')).toBe('Bearer tenant-admin-jwt');
    expect(headers.get('x-tenant-code')).toBe('pk-alpha');
  });

  it('forwards XLSX and a complete CUSTOM date range', async () => {
    stubTenantAdmin('pk-beta');
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      exportResponse(new Uint8Array([1, 2, 3]).buffer, {
        'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'content-disposition':
          'attachment; filename="nextturn-report-pk-beta-2026-12-01_to_2026-12-31.xlsx"',
      })
    );

    const response = await GET(
      new Request(
        'http://localhost:3000/api/tenant/analytics/export?format=xlsx&preset=CUSTOM&fromDate=2026-12-01&toDate=2026-12-31&serviceId=svc-1&staffId=staff-2'
      )
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    expect(response.headers.get('content-disposition')).toBe(
      'attachment; filename="nextturn-report-pk-beta-2026-12-01_to_2026-12-31.xlsx"'
    );
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));

    const [calledUrl] = fetchSpy.mock.calls[0] ?? [];
    const parsedUrl = new URL(String(calledUrl));
    expect(parsedUrl.searchParams.get('format')).toBe('XLSX');
    expect(parsedUrl.searchParams.get('preset')).toBe('CUSTOM');
    expect(parsedUrl.searchParams.get('fromDate')).toBe('2026-12-01');
    expect(parsedUrl.searchParams.get('toDate')).toBe('2026-12-31');
  });

  it('sanitizes invalid HTML enum query parameters silently before calling the backend', async () => {
    stubTenantAdmin('pk-alpha');
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(exportResponse());

    const response = await GET(
      new Request(
        'http://localhost:3000/api/tenant/analytics/export?format=CSV&preset=YESTERDAY&fromDate=2026-12-01&toDate=2026-12-07'
      )
    );

    expect(response.status).toBe(200);
    const [calledUrl] = fetchSpy.mock.calls[0] ?? [];
    const parsedUrl = new URL(String(calledUrl));
    expect(parsedUrl.searchParams.get('preset')).toBe('TODAY');
    expect(parsedUrl.searchParams.has('fromDate')).toBe(false);
    expect(parsedUrl.searchParams.has('toDate')).toBe(false);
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
  ])('blocks CUSTOM export with $scenario before calling the backend', async ({ queryString }) => {
    stubTenantAdmin('pk-alpha');
    const fetchSpy = jest.spyOn(global, 'fetch');

    const response = await GET(
      new Request(`http://localhost:3000/api/tenant/analytics/export?${queryString}`)
    );

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.success).toBe(false);
    expect(body.errorCode).toBe('DASH_001');
    expect(body.message).toBe(
      'Khoảng ngày không hợp lệ. Vui lòng chọn đủ ngày bắt đầu và ngày kết thúc hợp lệ.'
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('falls back to the deterministic tenant report filename when upstream omits Content-Disposition', async () => {
    stubTenantAdmin('pk-alpha');
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(exportResponse('csv', { 'content-type': 'text/csv; charset=UTF-8' }));

    const response = await GET(
      new Request(
        'http://localhost:3000/api/tenant/analytics/export?format=CSV&preset=CUSTOM&fromDate=2026-12-01&toDate=2026-12-31'
      )
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-disposition')).toBe(
      'attachment; filename="nextturn-report-pk-alpha-2026-12-01_to_2026-12-31.csv"'
    );
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('caps long upstream filenames at 120 characters', async () => {
    stubTenantAdmin('pk-alpha');
    const longName = `${'r'.repeat(150)}.xlsx`;
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      exportResponse(new Uint8Array([1]).buffer, {
        'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'content-disposition': `attachment; filename="${longName}"`,
      })
    );

    const response = await GET(
      new Request('http://localhost:3000/api/tenant/analytics/export?format=XLSX&preset=TODAY')
    );

    expect(response.status).toBe(200);
    const disposition = response.headers.get('content-disposition') ?? '';
    const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? '';
    expect(filename).toHaveLength(120);
    expect(filename).toMatch(/^[A-Za-z0-9._-]+$/);
    expect(filename.endsWith('.xlsx')).toBe(true);
  });

  it('maps upstream DASH_003 into a plain Vietnamese Excel fallback error', async () => {
    stubTenantAdmin('pk-alpha');
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonError(500, 'DASH_003', 'Failed to generate XLSX workbook'));

    const response = await GET(
      new Request('http://localhost:3000/api/tenant/analytics/export?format=XLSX&preset=TODAY')
    );

    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body.errorCode).toBe('DASH_003');
    expect(body.message).toBe('Không thể tạo báo cáo định dạng Excel. Vui lòng thử xuất CSV.');
    expect(body.message).not.toContain('DASH_003');
  });

  it('maps upstream DASH_001 into a plain Vietnamese date-range error', async () => {
    stubTenantAdmin('pk-alpha');
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonError(400, 'DASH_001', 'fromDate must be before toDate'));

    const response = await GET(
      new Request(
        'http://localhost:3000/api/tenant/analytics/export?format=CSV&preset=CUSTOM&fromDate=2026-12-01&toDate=2026-12-31'
      )
    );

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.errorCode).toBe('DASH_001');
    expect(body.message).toBe(
      'Khoảng ngày không hợp lệ. Vui lòng chọn đủ ngày bắt đầu và ngày kết thúc hợp lệ.'
    );
    expect(body.message).not.toContain('DASH_001');
  });

  it('maps network failures to a plain Vietnamese 502 response', async () => {
    stubTenantAdmin('pk-alpha');
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('ECONNREFUSED'));

    const response = await GET(
      new Request('http://localhost:3000/api/tenant/analytics/export?format=CSV&preset=TODAY')
    );

    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body.success).toBe(false);
    expect(body.message).toBe('Không thể kết nối tới máy chủ. Vui lòng thử lại sau.');
    expect(body.message).not.toContain('SYS_001');
  });

  it.each([
    { tenantCode: 'pk-utc', timeZone: 'UTC', expectedDate: '2026-12-20' },
    { tenantCode: 'pk-ict', timeZone: 'Asia/Ho_Chi_Minh', expectedDate: '2026-12-21' },
  ])(
    'builds TODAY fallback export filename using $expectedDate at 2026-12-20T18:00:00Z for $timeZone Tenant',
    async ({ tenantCode, timeZone, expectedDate }) => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date('2026-12-20T18:00:00Z'));

      try {
        stubTenantAdmin(tenantCode);
        jest
          .spyOn(global, 'fetch')
          .mockResolvedValueOnce(
            exportResponse('csv', { 'content-type': 'text/csv; charset=UTF-8' })
          )
          .mockResolvedValueOnce(
            new Response(JSON.stringify({ success: true, data: { timeZone } }), {
              status: 200,
              headers: { 'content-type': 'application/json' },
            })
          );

        const response = await GET(
          new Request('http://localhost:3000/api/tenant/analytics/export?format=CSV&preset=TODAY')
        );

        expect(response.status).toBe(200);
        expect(response.headers.get('content-disposition')).toBe(
          `attachment; filename="nextturn-report-${tenantCode}-${expectedDate}_to_${expectedDate}.csv"`
        );
      } finally {
        jest.useRealTimers();
      }
    }
  );
});
