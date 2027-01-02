/** @jest-environment node */

import { headers } from 'next/headers';

import { resetWidgetConfigCache } from '@/lib/widget/widget-config';

import { buildWidgetIframeSnippet, loadTenantWidgetSetup } from './widget-setup';

const mockCookieGet = jest.fn();

jest.mock('next/headers', () => ({
  headers: jest.fn(),
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

const mockedHeaders = jest.mocked(headers);

describe('widget-setup server loader', () => {
  const originalEnv = process.env;
  const secretValue = 'nt_sec_super_secret_never_leak_0123456789';

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      NEXTTURN_BACKEND_URL: 'https://backend.internal:8080',
    };
    delete process.env.WIDGET_TENANTS_CONFIG;
    resetWidgetConfigCache();
    mockedHeaders.mockResolvedValue(
      new Headers({
        'x-forwarded-host': 'booking.nextturn.vn',
        'x-forwarded-proto': 'https',
      }) as unknown as Awaited<ReturnType<typeof headers>>
    );
  });

  afterEach(() => {
    process.env = originalEnv;
    resetWidgetConfigCache();
    mockedHeaders.mockReset();
    mockCookieGet.mockReset();
    jest.restoreAllMocks();
  });

  it('loads DB-backed admin widget config including domain IDs for the authenticated Tenant Admin', async () => {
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
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            tenantId: 't-1',
            tenantCode: 'pk-alpha',
            tenantName: 'Phòng khám Alpha',
            configured: true,
            widgetApiKey: 'nt_pub_alpha_db',
            widgetSecretKey: secretValue,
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
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const setup = await loadTenantWidgetSetup('pk-alpha');

    expect(fetchSpy).toHaveBeenCalledWith(
      'https://backend.internal:8080/api/v1/tenant/admin/widget',
      expect.objectContaining({
        method: 'GET',
        cache: 'no-store',
        headers: expect.objectContaining({
          Authorization: 'Bearer tenant-admin-jwt',
          'X-Tenant-Code': 'pk-alpha',
        }),
      })
    );
    expect(setup).toEqual({
      tenantSlug: 'pk-alpha',
      tenantName: 'Phòng khám Alpha',
      configured: true,
      widgetApiKey: 'nt_pub_alpha_db',
      allowedOrigins: ['https://portal.business.vn'],
      domains: [
        {
          id: 'dom-1',
          domainName: 'https://portal.business.vn',
          normalizedOrigin: 'https://portal.business.vn',
          createdAt: '2026-12-20T09:00:00',
        },
      ],
      hasSecret: true,
      platformOrigin: 'https://booking.nextturn.vn',
      iframeSnippet: buildWidgetIframeSnippet('https://booking.nextturn.vn', 'pk-alpha'),
    });
    expect(JSON.stringify(setup)).not.toContain(secretValue);
    expect(JSON.stringify(setup)).not.toContain('widgetSecretKey');
  });

  it('loads configured public widget metadata and pre-filled iframe markup without exposing widgetSecretKey', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            tenantCode: 'pk-alpha',
            configured: true,
            widgetApiKey: 'nt_pub_alpha_001',
            hasSecret: true,
            allowedOrigins: ['https://Portal.Business.VN/', 'https://app.business.vn:8443'],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );
    const setup = await loadTenantWidgetSetup('pk-alpha');

    expect(setup).toEqual({
      tenantSlug: 'pk-alpha',
      configured: true,
      widgetApiKey: 'nt_pub_alpha_001',
      allowedOrigins: ['https://portal.business.vn', 'https://app.business.vn:8443'],
      hasSecret: true,
      platformOrigin: 'https://booking.nextturn.vn',
      iframeSnippet: buildWidgetIframeSnippet('https://booking.nextturn.vn', 'pk-alpha'),
    });

    const serialized = JSON.stringify(setup);
    expect(serialized).not.toContain('widgetSecretKey');
    expect(serialized).not.toContain(secretValue);
    expect(setup.iframeSnippet).toContain('src="https://booking.nextturn.vn/pk-alpha/widget"');
    expect(setup.iframeSnippet).toContain('title="Đặt lịch hẹn trực tuyến"');
    expect(setup.iframeSnippet).not.toContain('allow-top-navigation');
  });

  it('returns unconfigured state cleanly when the tenant is absent or fallback JSON is malformed', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: false }), { status: 404 }));
    const unconfigured = await loadTenantWidgetSetup('pk-beta');

    expect(unconfigured).toEqual({
      tenantSlug: 'pk-beta',
      configured: false,
      widgetApiKey: null,
      allowedOrigins: [],
      hasSecret: false,
      platformOrigin: 'https://booking.nextturn.vn',
      iframeSnippet: buildWidgetIframeSnippet('https://booking.nextturn.vn', 'pk-beta'),
    });

    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    delete process.env.NEXTTURN_BACKEND_URL;
    process.env.WIDGET_TENANTS_CONFIG = '{malformed';
    const malformed = await loadTenantWidgetSetup('pk-alpha');
    expect(malformed.configured).toBe(false);
    expect(malformed.hasSecret).toBe(false);
    expect(malformed.widgetApiKey).toBeNull();
    warnSpy.mockRestore();
  });

  it('falls back to http://localhost:3000 when request headers contain no host', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            tenantCode: 'pk-alpha',
            configured: true,
            widgetApiKey: 'nt_pub_alpha_001',
            hasSecret: true,
            allowedOrigins: ['https://portal.business.vn'],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );
    mockedHeaders.mockResolvedValueOnce(
      new Headers() as unknown as Awaited<ReturnType<typeof headers>>
    );

    const setup = await loadTenantWidgetSetup('pk-alpha');

    expect(setup.platformOrigin).toBe('http://localhost:3000');
    expect(setup.iframeSnippet).toContain('src="http://localhost:3000/pk-alpha/widget"');
  });
});
