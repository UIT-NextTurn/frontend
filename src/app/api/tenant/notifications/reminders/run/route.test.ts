/**
 * @jest-environment node
 */

import { POST } from './route';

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

function buildPostRequest() {
  return new Request('http://localhost:3000/api/tenant/notifications/reminders/run', {
    method: 'POST',
    headers: {
      origin: 'http://localhost:3000',
      'sec-fetch-site': 'same-origin',
    },
  });
}

describe('POST /api/tenant/notifications/reminders/run BFF route', () => {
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
    const response = await POST(buildPostRequest());
    expect(response.status).toBe(401);
  });

  it('rejects cross-origin requests with 403', async () => {
    const response = await POST(
      new Request('http://localhost:3000/api/tenant/notifications/reminders/run', {
        method: 'POST',
        headers: { origin: 'http://evil.example', 'sec-fetch-site': 'cross-site' },
      })
    );
    expect(response.status).toBe(403);
  });

  it('proxies POST /api/v1/notifications/reminders/run and returns the summary counters', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: { reminders24hSent: 3, reminders1hSent: 2, failedCount: 1 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await POST(buildPostRequest());
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({
      success: true,
      data: { reminders24hSent: 3, reminders1hSent: 2, failedCount: 1 },
    });

    const [calledUrl, calledInit] = fetchSpy.mock.calls[0];
    expect(String(calledUrl)).toBe('http://backend.local:8080/api/v1/notifications/reminders/run');
    expect(calledInit?.method).toBe('POST');
    expect((calledInit?.headers as Record<string, string>)['X-Tenant-Code']).toBe('pk-alpha');
  });

  it('returns 502 when the summary payload is malformed', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { reminders24hSent: 'nope' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const response = await POST(buildPostRequest());
    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body.message).toContain('Không thể đọc kết quả quét nhắc lịch hẹn');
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

    const response = await POST(buildPostRequest());
    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body.message).not.toMatch(/SYS_\d+/);
    expect(body.message.length).toBeGreaterThan(0);
  });
});
