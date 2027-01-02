/** @jest-environment node */

import { headers } from 'next/headers';

import { resetWidgetConfigCache } from '@/lib/widget/widget-config';

import { buildWidgetIframeSnippet, loadTenantWidgetSetup } from './widget-setup';

jest.mock('next/headers', () => ({
  headers: jest.fn(),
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
    jest.restoreAllMocks();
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
