/**
 * @jest-environment node
 */

import { DELETE, GET, POST } from './route';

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

describe('/api/tenant/idp BFF route', () => {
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

  it('translates 404 ADMIN_008 into an explicit unconfigured response without error', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'ADMIN_008',
          message: 'No IdP configured',
        }),
        { status: 404, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await GET(new Request('http://localhost:3000/api/tenant/idp'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      data: {
        configured: false,
        config: null,
      },
    });
  });

  it('validates provider-specific discoveryUrl and emailDomain on POST and never echoes clientSecret', async () => {
    const invalidResp = await POST(
      new Request('http://localhost:3000/api/tenant/idp', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          providerType: 'OIDC',
          displayName: 'Corporate OIDC',
          clientId: 'client-1',
          clientSecret: 'super-secret-value',
          discoveryUrl: '',
          emailDomain: '@clinic.vn',
        }),
      })
    );
    expect(invalidResp.status).toBe(400);
    const invalidJson = await invalidResp.json();
    expect(invalidJson.data.discoveryUrl).toBeDefined();
    expect(invalidJson.data.emailDomain).toBeDefined();

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            alias: 'idp-pk-alpha',
            providerId: 'oidc',
            displayName: 'Corporate OIDC',
            clientId: 'client-1',
            emailDomains: ['clinic.vn'],
            enabled: true,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const okResp = await POST(
      new Request('http://localhost:3000/api/tenant/idp', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          providerType: 'OIDC',
          displayName: 'Corporate OIDC',
          clientId: 'client-1',
          clientSecret: 'super-secret-value',
          discoveryUrl: 'https://login.clinic.vn/.well-known/openid-configuration',
          emailDomain: 'clinic.vn',
        }),
      })
    );

    expect(okResp.status).toBe(200);
    const okText = await okResp.text();
    expect(okText).not.toContain('super-secret-value');
    expect(okText).not.toContain('clientSecret');
  });

  it('maps 500 ADMIN_007 on DELETE into plain Vietnamese copy without raw codes', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'ADMIN_007',
          message: 'Keycloak sync error',
        }),
        { status: 500, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await DELETE(
      new Request('http://localhost:3000/api/tenant/idp', {
        method: 'DELETE',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
        },
      })
    );

    expect(response.status).toBe(500);
    const json = await response.json();
    expect(json.message).toContain('nhà cung cấp danh tính');
    expect(json.message).not.toContain('ADMIN_007');
    expect(json.message).not.toContain('Keycloak');
  });

  it('rejects internal Docker and non-HTTPS discoveryUrl with HTTP 400 without calling backend', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const response = await POST(
      new Request('http://localhost:3000/api/tenant/idp', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          providerType: 'OIDC',
          displayName: 'Internal Probe',
          clientId: 'client-1',
          clientSecret: 'super-secret-value',
          discoveryUrl: 'http://nextturn-backend:8080/api/v1/health',
          emailDomain: 'clinic.vn',
        }),
      })
    );

    expect(response.status).toBe(400);
    const json = await response.json();
    expect(json.data.discoveryUrl).toBeDefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
