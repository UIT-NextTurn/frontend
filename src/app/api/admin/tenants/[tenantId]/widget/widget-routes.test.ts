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

function stubSuperAdmin() {
  mockCookieGet.mockImplementation((name: string) => {
    if (name === 'nt_access_token') {
      return { name, value: 'sa-jwt' };
    }
    if (name === 'nt_session_meta') {
      return {
        name,
        value: JSON.stringify({
          userId: 'sa-1',
          email: 'super@nextturn.vn',
          fullName: 'Quản trị nền tảng',
          primaryRole: 'SUPERADMIN',
          roles: ['SUPERADMIN'],
          tenantCode: null,
        }),
      };
    }
    return undefined;
  });
}

function buildWidgetConfigPayload(overrides: Record<string, unknown> = {}) {
  return {
    success: true,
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

describe('/api/admin/tenants/[tenantId]/widget BFF routes', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      NEXTTURN_BACKEND_URL: 'http://backend.internal:8080',
    };
    mockCookieGet.mockReset();
    stubSuperAdmin();
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('proxies GET tenant widget config for a SUPERADMIN', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(buildWidgetConfigPayload()), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const response = await GET(new Request('http://localhost:3000/api/admin/tenants/t-1/widget'), {
      params: Promise.resolve({ tenantId: 't-1' }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({ success: true, data: buildWidgetConfigPayload().data });
    const [calledUrl, calledInit] = fetchSpy.mock.calls[0];
    expect(String(calledUrl)).toBe(
      'http://backend.internal:8080/api/v1/central/tenants/t-1/widget'
    );
    expect(calledInit?.method).toBe('GET');
  });

  it('rejects a TENANT_ADMIN session with 403', async () => {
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

    const response = await GET(new Request('http://localhost:3000/api/admin/tenants/t-1/widget'), {
      params: Promise.resolve({ tenantId: 't-1' }),
    });

    expect(response.status).toBe(403);
  });

  it('enforces same-origin CSRF and validates full origins before proxying', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const csrfResponse = await addDomainPost(
      new Request('http://localhost:3000/api/admin/tenants/t-1/widget/domains', {
        method: 'POST',
        headers: {
          origin: 'https://evil.example',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ domainName: 'https://clinic.vn' }),
      }),
      { params: Promise.resolve({ tenantId: 't-1' }) }
    );
    expect(csrfResponse.status).toBe(403);

    const invalidResponse = await addDomainPost(
      new Request('http://localhost:3000/api/admin/tenants/t-1/widget/domains', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ domainName: 'clinic.vn' }),
      }),
      { params: Promise.resolve({ tenantId: 't-1' }) }
    );
    expect(invalidResponse.status).toBe(400);
    expect((await invalidResponse.json()).data.domainName).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('proxies add, delete, and rotate-secret endpoints under /api/v1/central/tenants/{tenantId}/widget', async () => {
    const updated = buildWidgetConfigPayload({
      allowedOrigins: ['https://portal.business.vn', 'https://clinic.vn'],
      domains: [
        ...buildWidgetConfigPayload().data.domains,
        {
          id: 'dom-2',
          domainName: 'https://clinic.vn',
          normalizedOrigin: 'https://clinic.vn',
          createdAt: '2026-12-21T09:00:00',
        },
      ],
    });
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify(updated), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        })
      )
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
            success: true,
            data: {
              tenantId: 't-1',
              tenantCode: 'pk-alpha',
              widgetApiKey: 'nt_pub_alpha_001',
              widgetSecretKey: 'nt_sec_rotated_0123456789',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );

    const addResponse = await addDomainPost(
      new Request('http://localhost:3000/api/admin/tenants/t-1/widget/domains', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ domainName: 'https://clinic.vn/' }),
      }),
      { params: Promise.resolve({ tenantId: 't-1' }) }
    );
    expect(addResponse.status).toBe(201);

    const deleteResponse = await DELETE(
      new Request('http://localhost:3000/api/admin/tenants/t-1/widget/domains/dom-1', {
        method: 'DELETE',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
        },
      }),
      { params: Promise.resolve({ tenantId: 't-1', domainId: 'dom-1' }) }
    );
    expect(deleteResponse.status).toBe(200);

    const rotateResponse = await rotateSecretPost(
      new Request('http://localhost:3000/api/admin/tenants/t-1/widget/rotate-secret', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
        },
      }),
      { params: Promise.resolve({ tenantId: 't-1' }) }
    );
    expect(rotateResponse.status).toBe(200);
    expect((await rotateResponse.json()).data.widgetSecretKey).toBe('nt_sec_rotated_0123456789');

    expect(fetchSpy.mock.calls.map(([url, init]) => [String(url), init?.method])).toEqual([
      ['http://backend.internal:8080/api/v1/central/tenants/t-1/widget/domains', 'POST'],
      ['http://backend.internal:8080/api/v1/central/tenants/t-1/widget/domains/dom-1', 'DELETE'],
      ['http://backend.internal:8080/api/v1/central/tenants/t-1/widget/rotate-secret', 'POST'],
    ]);
    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body))).toEqual({
      domainName: 'https://clinic.vn',
    });
  });
});
