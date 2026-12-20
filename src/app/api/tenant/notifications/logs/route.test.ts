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

const sampleLog = {
  id: 'log-1',
  appointmentId: null,
  appointmentCode: 'APT-001',
  ticketId: 'tk-1',
  ticketCode: 'A-001',
  recipientContact: '0901234567',
  channel: 'PUSH',
  templateCode: 'TICKET_CALLED_ALERT',
  messagePayload: 'Mời khách A-001',
  status: 'SUCCESS',
  errorMessage: null,
  sentAt: '2026-12-05T04:56:46',
};

describe('GET /api/tenant/notifications/logs BFF route', () => {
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

  it('rejects unauthenticated requests with 401', async () => {
    mockCookieGet.mockReturnValue(undefined);
    const response = await GET(new Request('http://localhost:3000/api/tenant/notifications/logs'));
    expect(response.status).toBe(401);
  });

  it('normalizes a nested Spring Page, translates 1-based page, caps size, forwards filters, and never forwards sort, dir, or dates', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            content: [sampleLog],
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
        'http://localhost:3000/api/tenant/notifications/logs?recipient=an%40example.com&ticketCode=A-001&channel=PUSH&status=SUCCESS&templateCode=TICKET_CALLED_ALERT&page=2&size=500&sort=sentAt,asc&dir=asc&fromDate=2026-12-01&toDate=2026-12-31'
      )
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.json();
    expect(body).toEqual({
      success: true,
      data: {
        items: [sampleLog],
        page: 2,
        size: 100,
        totalElements: 120,
        totalPages: 2,
        clamped: false,
      },
    });

    const [calledUrl, calledInit] = fetchSpy.mock.calls[0];
    const parsedUrl = new URL(String(calledUrl));
    expect(parsedUrl.pathname).toBe('/api/v1/notifications/logs');
    expect(parsedUrl.searchParams.get('page')).toBe('1');
    expect(parsedUrl.searchParams.get('size')).toBe('100');
    expect(parsedUrl.searchParams.get('recipient')).toBe('an@example.com');
    expect(parsedUrl.searchParams.get('ticketCode')).toBe('A-001');
    expect(parsedUrl.searchParams.get('channel')).toBe('PUSH');
    expect(parsedUrl.searchParams.get('status')).toBe('SUCCESS');
    expect(parsedUrl.searchParams.get('templateCode')).toBe('TICKET_CALLED_ALERT');
    expect(parsedUrl.searchParams.has('sort')).toBe(false);
    expect(parsedUrl.searchParams.has('dir')).toBe(false);
    expect(parsedUrl.searchParams.has('fromDate')).toBe(false);
    expect(parsedUrl.searchParams.has('toDate')).toBe(false);
    expect((calledInit?.headers as Record<string, string>)['X-Tenant-Code']).toBe('pk-alpha');
  });

  it('drops invalid enums and defaults page/size, and clamps out-of-range pages', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            content: [sampleLog],
            number: 4,
            size: 50,
            totalElements: 1,
            totalPages: 1,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await GET(
      new Request(
        'http://localhost:3000/api/tenant/notifications/logs?page=5&size=50&channel=FAX&status=PENDING&recipient=%20%20'
      )
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.data).toEqual({
      items: [sampleLog],
      page: 1,
      size: 50,
      totalElements: 1,
      totalPages: 1,
      clamped: true,
    });

    const parsedUrl = new URL(String(fetchSpy.mock.calls[0][0]));
    expect(parsedUrl.searchParams.get('page')).toBe('4');
    expect(parsedUrl.searchParams.get('size')).toBe('50');
    expect(parsedUrl.searchParams.has('channel')).toBe(false);
    expect(parsedUrl.searchParams.has('status')).toBe(false);
    expect(parsedUrl.searchParams.has('recipient')).toBe(false);

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: { content: [], number: 0, size: 20, totalElements: 0, totalPages: 0 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );
    const defaultResponse = await GET(
      new Request('http://localhost:3000/api/tenant/notifications/logs')
    );
    expect(defaultResponse.status).toBe(200);
    const defaultUrl = new URL(String((global.fetch as jest.Mock).mock.calls.at(-1)?.[0]));
    expect(defaultUrl.searchParams.get('page')).toBe('0');
    expect(defaultUrl.searchParams.get('size')).toBe('20');
  });

  it('returns 502 when the nested Spring Page payload is malformed', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { content: 'nope' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const response = await GET(new Request('http://localhost:3000/api/tenant/notifications/logs'));
    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body.message).toContain('Dữ liệu nhật ký gửi thông báo trả về không hợp lệ');
    expect(body.message).not.toMatch(/SYS_\d+/);
  });

  it('maps upstream failures to Vietnamese copy without exposing raw codes', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: false, errorCode: 'SYS_005', message: 'Internal error' }),
          { status: 500, headers: { 'content-type': 'application/json' } }
        )
      );

    const response = await GET(new Request('http://localhost:3000/api/tenant/notifications/logs'));
    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body.message).not.toMatch(/SYS_\d+/);
    expect(body.message.length).toBeGreaterThan(0);
  });
});
