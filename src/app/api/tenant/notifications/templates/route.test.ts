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

const sampleTemplate = {
  id: null,
  templateCode: 'APT_CONFIRMATION',
  templateName: 'Xác nhận lịch hẹn',
  channel: 'EMAIL',
  subjectTemplate: 'Xác nhận lịch hẹn',
  bodyTemplate: 'Nội dung xác nhận',
  isActive: true,
  customized: false,
  updatedAt: null,
};

describe('GET /api/tenant/notifications/templates BFF route', () => {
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
    const response = await GET(
      new Request('http://localhost:3000/api/tenant/notifications/templates')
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
      new Request('http://localhost:3000/api/tenant/notifications/templates')
    );
    expect(response.status).toBe(403);
  });

  it('proxies GET /api/v1/notifications/templates with tenant context and no-store caching', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: [
            sampleTemplate,
            {
              id: 'tpl-24h',
              templateCode: 'APT_REMINDER_24H',
              templateName: 'Nhắc lịch hẹn 24 giờ',
              channel: 'EMAIL',
              subjectTemplate: 'Nhắc lịch hẹn',
              bodyTemplate: 'Xin chào {{customer_name}}',
              isActive: true,
              customized: true,
              updatedAt: '2026-12-05T04:56:46',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await GET(
      new Request('http://localhost:3000/api/tenant/notifications/templates')
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.data).toHaveLength(2);
    expect(body.data[1].templateCode).toBe('APT_REMINDER_24H');

    const [calledUrl, calledInit] = fetchSpy.mock.calls[0];
    expect(String(calledUrl)).toBe('http://backend.local:8080/api/v1/notifications/templates');
    expect(calledInit?.method).toBe('GET');
    expect((calledInit?.headers as Record<string, string>)['X-Tenant-Code']).toBe('pk-alpha');
    expect((calledInit?.headers as Record<string, string>).Authorization).toBe(
      'Bearer tenant-admin-jwt'
    );
  });

  it('returns 502 when the template list payload is malformed', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({ success: true, data: [{ templateCode: 'APT_REMINDER_24H' }] }),
        {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }
      )
    );

    const response = await GET(
      new Request('http://localhost:3000/api/tenant/notifications/templates')
    );
    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body.message).toContain('Dữ liệu mẫu thông báo trả về không hợp lệ');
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

    const response = await GET(
      new Request('http://localhost:3000/api/tenant/notifications/templates')
    );
    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body.message).not.toMatch(/SYS_\d+/);
    expect(body.message.length).toBeGreaterThan(0);
  });
});
