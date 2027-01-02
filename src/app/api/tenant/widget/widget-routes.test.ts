/** @jest-environment node */

import { DELETE } from './domains/[domainId]/route';
import { POST as addDomainPost } from './domains/route';
import { POST as rotateSecretPost } from './rotate-secret/route';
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

function buildWidgetConfigPayload(overrides: Record<string, unknown> = {}) {
  return {
    success: true,
    statusCode: 200,
    message: 'OK',
    data: {
      tenantId: 't-1',
      tenantCode: 'pk-alpha',
      tenantName: 'Phòng khám Alpha',
      configured: true,
      widgetApiKey: 'nt_pub_alpha_001',
      hasSecret: true,
      allowedOrigins: ['https://portal.business.vn'],
      domains: [
        {
          id: 'dom-1',
          domainName: 'https://portal.business.vn',
          normalizedOrigin: 'https://portal.business.vn',
          createdAt: '2026-12-20T09:00:00',
        },
      ],
      ...overrides,
    },
  };
}

describe('/api/tenant/widget BFF routes', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      NEXTTURN_BACKEND_URL: 'http://backend.internal:8080',
    };
    mockCookieGet.mockReset();
    stubTenantAdmin();
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('rejects unauthenticated GET with 401', async () => {
    mockCookieGet.mockReturnValue(undefined);
    const response = await GET(new Request('http://localhost:3000/api/tenant/widget'));
    expect(response.status).toBe(401);
  });

  it('proxies GET /api/v1/tenant/admin/widget with tenant header and strips any secret fields', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify(
          buildWidgetConfigPayload({
            widgetSecretKey: 'nt_sec_must_not_leak',
          })
        ),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await GET(new Request('http://localhost:3000/api/tenant/widget'));

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const text = await response.text();
    expect(text).not.toContain('nt_sec_must_not_leak');
    expect(JSON.parse(text)).toEqual({
      success: true,
      data: buildWidgetConfigPayload().data,
    });

    const [calledUrl, calledInit] = fetchSpy.mock.calls[0];
    expect(String(calledUrl)).toBe('http://backend.internal:8080/api/v1/tenant/admin/widget');
    expect(calledInit?.method).toBe('GET');
    expect((calledInit?.headers as Record<string, string>)['X-Tenant-Code']).toBe('pk-alpha');
  });

  it('enforces same-origin CSRF protection on state-changing routes', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const response = await addDomainPost(
      new Request('http://localhost:3000/api/tenant/widget/domains', {
        method: 'POST',
        headers: {
          origin: 'https://evil.example',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ domainName: 'https://clinic.vn' }),
      })
    );

    expect(response.status).toBe(403);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each(['clinic.vn', 'https://clinic.vn/dashboard', 'https://*.clinic.vn', 'http://clinic.vn'])(
    'rejects invalid origin %s before calling backend',
    async (domainName) => {
      const fetchSpy = jest.spyOn(global, 'fetch');

      const response = await addDomainPost(
        new Request('http://localhost:3000/api/tenant/widget/domains', {
          method: 'POST',
          headers: {
            origin: 'http://localhost:3000',
            'sec-fetch-site': 'same-origin',
            'content-type': 'application/json',
          },
          body: JSON.stringify({ domainName }),
        })
      );

      expect(response.status).toBe(400);
      expect(fetchSpy).not.toHaveBeenCalled();
      const json = (await response.json()) as {
        success: boolean;
        errorCode: string;
        data: Record<string, string>;
      };
      expect(json.success).toBe(false);
      expect(json.errorCode).toBe('SYS_002');
      expect(json.data.domainName).toBeTruthy();
    }
  );

  it('adds a normalized full-origin domain and returns the updated DB config with 201', async () => {
    const updated = buildWidgetConfigPayload({
      allowedOrigins: ['https://portal.business.vn', 'https://clinic.vn'],
      domains: [
        {
          id: 'dom-1',
          domainName: 'https://portal.business.vn',
          normalizedOrigin: 'https://portal.business.vn',
          createdAt: '2026-12-20T09:00:00',
        },
        {
          id: 'dom-2',
          domainName: 'https://clinic.vn',
          normalizedOrigin: 'https://clinic.vn',
          createdAt: '2026-12-21T09:00:00',
        },
      ],
    });
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(updated), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      })
    );

    const response = await addDomainPost(
      new Request('http://localhost:3000/api/tenant/widget/domains', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ domainName: 'https://Clinic.VN/' }),
      })
    );

    expect(response.status).toBe(201);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({ success: true, data: updated.data });

    const [calledUrl, calledInit] = fetchSpy.mock.calls[0];
    expect(String(calledUrl)).toBe(
      'http://backend.internal:8080/api/v1/tenant/admin/widget/domains'
    );
    expect(calledInit?.method).toBe('POST');
    expect(JSON.parse(String(calledInit?.body))).toEqual({ domainName: 'https://clinic.vn' });
  });

  it('maps 409 TENANT_022 duplicate origin into plain Vietnamese copy', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'TENANT_022',
          message: 'Duplicate origin',
        }),
        { status: 409, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await addDomainPost(
      new Request('http://localhost:3000/api/tenant/widget/domains', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ domainName: 'https://portal.business.vn' }),
      })
    );

    expect(response.status).toBe(409);
    const json = (await response.json()) as { errorCode: string; message: string };
    expect(json.errorCode).toBe('TENANT_022');
    expect(json.message).not.toContain('TENANT_022');
    expect(json.message).not.toContain('Duplicate origin');
  });

  it('deletes a domain by id and maps 404 TENANT_024', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify(buildWidgetConfigPayload({ allowedOrigins: [], domains: [] })),
          {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            errorCode: 'TENANT_024',
            message: 'Domain not found',
          }),
          { status: 404, headers: { 'content-type': 'application/json' } }
        )
      );

    const okResponse = await DELETE(
      new Request('http://localhost:3000/api/tenant/widget/domains/dom-1', {
        method: 'DELETE',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
        },
      }),
      { params: Promise.resolve({ domainId: 'dom-1' }) }
    );

    expect(okResponse.status).toBe(200);
    expect((await okResponse.json()).data.domains).toEqual([]);
    const [okUrl, okInit] = fetchSpy.mock.calls[0];
    expect(String(okUrl)).toBe(
      'http://backend.internal:8080/api/v1/tenant/admin/widget/domains/dom-1'
    );
    expect(okInit?.method).toBe('DELETE');

    const missingResponse = await DELETE(
      new Request('http://localhost:3000/api/tenant/widget/domains/dom-missing', {
        method: 'DELETE',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
        },
      }),
      { params: Promise.resolve({ domainId: 'dom-missing' }) }
    );

    expect(missingResponse.status).toBe(404);
    const missingJson = (await missingResponse.json()) as { errorCode: string; message: string };
    expect(missingJson.errorCode).toBe('TENANT_024');
    expect(missingJson.message).not.toContain('TENANT_024');
  });

  it('rotates the widget secret once through the backend and returns the new secret', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            tenantId: 't-1',
            tenantCode: 'pk-alpha',
            widgetApiKey: 'nt_pub_alpha_001',
            widgetSecretKey: 'nt_sec_new_once_0123456789',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await rotateSecretPost(
      new Request('http://localhost:3000/api/tenant/widget/rotate-secret', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
        },
      })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({
      success: true,
      data: {
        tenantId: 't-1',
        tenantCode: 'pk-alpha',
        widgetApiKey: 'nt_pub_alpha_001',
        widgetSecretKey: 'nt_sec_new_once_0123456789',
      },
    });
    const [calledUrl, calledInit] = fetchSpy.mock.calls[0];
    expect(String(calledUrl)).toBe(
      'http://backend.internal:8080/api/v1/tenant/admin/widget/rotate-secret'
    );
    expect(calledInit?.method).toBe('POST');
  });
});
