/** @jest-environment node */

import {
  fetchWidgetAllowedOriginsForCsp,
  fetchWidgetTenantPublicConfig,
  getWidgetTenantPublicConfig,
  invalidateWidgetTenantConfigCache,
  resetWidgetConfigCache,
  resolveWidgetTenantConfig,
  WIDGET_CONFIG_CACHE_TTL_MS,
} from './widget-config';

describe('widget-config', () => {
  const originalEnv = process.env;
  const validConfigJson = JSON.stringify({
    'pk-alpha': {
      widgetApiKey: 'nt_pub_alpha_001',
      widgetSecretKey: 'nt_sec_alpha_secret_value_1234567890',
      allowedOrigins: ['https://Portal.Business.VN/', 'https://app.business.vn:8443'],
    },
  });

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      NEXTTURN_BACKEND_URL: 'https://backend.internal:8080',
    };
    delete process.env.WIDGET_TENANTS_CONFIG;
    resetWidgetConfigCache();
  });

  afterEach(() => {
    process.env = originalEnv;
    resetWidgetConfigCache();
    jest.restoreAllMocks();
  });

  it('parses a valid tenant widget config and normalizes allowedOrigins', () => {
    const result = resolveWidgetTenantConfig('pk-alpha', validConfigJson);

    expect(result).toEqual({
      ok: true,
      config: {
        tenantCode: 'pk-alpha',
        widgetApiKey: 'nt_pub_alpha_001',
        widgetSecretKey: 'nt_sec_alpha_secret_value_1234567890',
        allowedOrigins: ['https://portal.business.vn', 'https://app.business.vn:8443'],
      },
    });
  });

  it('fails closed on missing env, malformed JSON, unconfigured tenant, or invalid entry', () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    expect(resolveWidgetTenantConfig('pk-alpha', undefined)).toEqual({
      ok: false,
      reason: 'missing_env',
    });

    expect(resolveWidgetTenantConfig('pk-alpha', '{not-json')).toEqual({
      ok: false,
      reason: 'malformed_json',
    });

    expect(resolveWidgetTenantConfig('pk-beta', validConfigJson)).toEqual({
      ok: false,
      reason: 'not_configured',
    });

    const invalidOriginJson = JSON.stringify({
      'pk-alpha': {
        widgetApiKey: 'nt_pub_alpha_001',
        widgetSecretKey: 'nt_sec_secret_never_log_me',
        allowedOrigins: ['https://*.business.vn'],
      },
    });
    expect(resolveWidgetTenantConfig('pk-alpha', invalidOriginJson)).toEqual({
      ok: false,
      reason: 'invalid_entry',
    });

    const delimiterKeyJson = JSON.stringify({
      'pk-alpha': {
        widgetApiKey: 'nt_pub|bad',
        widgetSecretKey: 'nt_sec_secret_never_log_me',
        allowedOrigins: ['https://portal.business.vn'],
      },
    });
    expect(resolveWidgetTenantConfig('pk-alpha', delimiterKeyJson)).toEqual({
      ok: false,
      reason: 'invalid_entry',
    });

    expect(resolveWidgetTenantConfig('pk-alpha', '[]')).toEqual({
      ok: false,
      reason: 'malformed_json',
    });
    expect(resolveWidgetTenantConfig('pk-alpha', 'null')).toEqual({
      ok: false,
      reason: 'malformed_json',
    });
    expect(resolveWidgetTenantConfig('INVALID SLUG!', validConfigJson)).toEqual({
      ok: false,
      reason: 'invalid_entry',
    });
    expect(
      resolveWidgetTenantConfig('pk-alpha', JSON.stringify({ 'pk-alpha': 'not-an-object' }))
    ).toEqual({
      ok: false,
      reason: 'invalid_entry',
    });
    expect(
      resolveWidgetTenantConfig(
        'pk-alpha',
        JSON.stringify({
          'pk-alpha': {
            widgetApiKey: 'nt_pub_alpha_001',
            widgetSecretKey: '   ',
            allowedOrigins: ['https://portal.business.vn'],
          },
        })
      )
    ).toEqual({
      ok: false,
      reason: 'invalid_entry',
    });

    const logged = JSON.stringify(warnSpy.mock.calls);
    expect(logged).not.toContain('nt_sec_secret_never_log_me');
    expect(logged).not.toContain('{not-json');

    warnSpy.mockRestore();
  });

  it('allows omitting widgetSecretKey in offline fallback entries while keeping hasSecret accurate', () => {
    const fallbackWithoutSecret = JSON.stringify({
      'pk-alpha': {
        widgetApiKey: 'nt_pub_alpha_001',
        allowedOrigins: ['https://portal.business.vn'],
      },
    });

    expect(resolveWidgetTenantConfig('pk-alpha', fallbackWithoutSecret)).toEqual({
      ok: true,
      config: {
        tenantCode: 'pk-alpha',
        widgetApiKey: 'nt_pub_alpha_001',
        allowedOrigins: ['https://portal.business.vn'],
      },
    });
  });

  it('fetches public widget config from backend with 15-30s TTL caching and never requires WIDGET_TENANTS_CONFIG', async () => {
    expect(WIDGET_CONFIG_CACHE_TTL_MS).toBeGreaterThanOrEqual(15_000);
    expect(WIDGET_CONFIG_CACHE_TTL_MS).toBeLessThanOrEqual(30_000);

    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            statusCode: 200,
            message: 'OK',
            data: {
              tenantCode: 'pk-alpha',
              tenantName: 'Phòng khám Alpha',
              configured: true,
              widgetApiKey: 'nt_pub_alpha_db',
              hasSecret: true,
              allowedOrigins: ['https://Portal.Business.VN/', 'http://localhost:4000/'],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            statusCode: 200,
            message: 'OK',
            data: {
              tenantCode: 'pk-alpha',
              tenantName: 'Phòng khám Alpha',
              configured: true,
              widgetApiKey: 'nt_pub_alpha_refreshed',
              hasSecret: true,
              allowedOrigins: ['https://refreshed.business.vn'],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );

    const t0 = 1_000_000;
    const first = await fetchWidgetTenantPublicConfig('pk-alpha', { nowMs: t0 });
    expect(first).toEqual({
      ok: true,
      config: {
        tenantCode: 'pk-alpha',
        tenantName: 'Phòng khám Alpha',
        configured: true,
        widgetApiKey: 'nt_pub_alpha_db',
        hasSecret: true,
        allowedOrigins: ['https://portal.business.vn', 'http://localhost:4000'],
      },
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://backend.internal:8080/api/v1/public/tenants/pk-alpha/widget-config',
      expect.objectContaining({
        method: 'GET',
        cache: 'no-store',
        credentials: 'omit',
      })
    );

    // Within TTL -> cache hit, no extra fetch
    const cached = await fetchWidgetTenantPublicConfig('pk-alpha', {
      nowMs: t0 + WIDGET_CONFIG_CACHE_TTL_MS - 1,
    });
    expect(cached).toEqual(first);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // At TTL expiry -> refetches fresh config
    const refreshed = await fetchWidgetTenantPublicConfig('pk-alpha', {
      nowMs: t0 + WIDGET_CONFIG_CACHE_TTL_MS,
    });
    expect(refreshed).toEqual({
      ok: true,
      config: {
        tenantCode: 'pk-alpha',
        tenantName: 'Phòng khám Alpha',
        configured: true,
        widgetApiKey: 'nt_pub_alpha_refreshed',
        hasSecret: true,
        allowedOrigins: ['https://refreshed.business.vn'],
      },
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('returns cached public config from getWidgetTenantPublicConfig and allowedOrigins from fetchWidgetAllowedOriginsForCsp', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            tenantCode: 'pk-alpha',
            tenantName: 'Phòng khám Alpha',
            configured: true,
            widgetApiKey: 'nt_pub_alpha_001',
            hasSecret: true,
            allowedOrigins: ['https://portal.business.vn', 'https://app.business.vn:8443'],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const publicConfig = await getWidgetTenantPublicConfig('pk-alpha');
    expect(publicConfig).toEqual({
      configured: true,
      widgetApiKey: 'nt_pub_alpha_001',
      allowedOrigins: ['https://portal.business.vn', 'https://app.business.vn:8443'],
      hasSecret: true,
    });
    expect('widgetSecretKey' in publicConfig).toBe(false);

    const origins = await fetchWidgetAllowedOriginsForCsp('pk-alpha');
    expect(origins).toEqual(['https://portal.business.vn', 'https://app.business.vn:8443']);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('caches 404 as not_configured, maps 403 to tenant_inactive, and does not cache 5xx failures', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: false }), { status: 404 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: false }), { status: 403 }))
      .mockResolvedValueOnce(new Response('oops', { status: 503 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              tenantCode: 'pk-flaky',
              configured: true,
              widgetApiKey: 'nt_pub_flaky',
              hasSecret: true,
              allowedOrigins: ['https://flaky.business.vn'],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );

    const t0 = 2_000_000;
    expect(await fetchWidgetTenantPublicConfig('pk-missing', { nowMs: t0 })).toEqual({
      ok: false,
      reason: 'not_configured',
    });
    // Cached 404
    expect(await fetchWidgetTenantPublicConfig('pk-missing', { nowMs: t0 + 1_000 })).toEqual({
      ok: false,
      reason: 'not_configured',
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    expect(await fetchWidgetTenantPublicConfig('pk-suspended', { nowMs: t0 })).toEqual({
      ok: false,
      reason: 'tenant_inactive',
    });

    // Transient 503 is not cached
    expect(await fetchWidgetTenantPublicConfig('pk-flaky', { nowMs: t0 })).toEqual({
      ok: false,
      reason: 'backend_unavailable',
    });
    expect(await fetchWidgetTenantPublicConfig('pk-flaky', { nowMs: t0 + 1_000 })).toEqual({
      ok: true,
      config: {
        tenantCode: 'pk-flaky',
        tenantName: undefined,
        configured: true,
        widgetApiKey: 'nt_pub_flaky',
        hasSecret: true,
        allowedOrigins: ['https://flaky.business.vn'],
      },
    });
    expect(fetchSpy).toHaveBeenCalledTimes(4);
  });

  it('falls back to optional WIDGET_TENANTS_CONFIG when backend URL is unset or fetch throws', async () => {
    delete process.env.NEXTTURN_BACKEND_URL;
    process.env.WIDGET_TENANTS_CONFIG = validConfigJson;

    const offlineResult = await fetchWidgetTenantPublicConfig('pk-alpha');
    expect(offlineResult).toEqual({
      ok: true,
      config: {
        tenantCode: 'pk-alpha',
        configured: true,
        widgetApiKey: 'nt_pub_alpha_001',
        hasSecret: true,
        allowedOrigins: ['https://portal.business.vn', 'https://app.business.vn:8443'],
      },
    });

    expect(await getWidgetTenantPublicConfig('pk-missing')).toEqual({
      configured: false,
      widgetApiKey: null,
      allowedOrigins: [],
      hasSecret: false,
    });

    process.env.NEXTTURN_BACKEND_URL = 'https://backend.internal:8080';
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('offline'));
    const networkFallback = await fetchWidgetTenantPublicConfig('pk-alpha');
    expect(networkFallback).toEqual({
      ok: true,
      config: {
        tenantCode: 'pk-alpha',
        configured: true,
        widgetApiKey: 'nt_pub_alpha_001',
        hasSecret: true,
        allowedOrigins: ['https://portal.business.vn', 'https://app.business.vn:8443'],
      },
    });

    delete process.env.WIDGET_TENANTS_CONFIG;
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('offline'));
    expect(await fetchWidgetTenantPublicConfig('pk-alpha')).toEqual({
      ok: false,
      reason: 'backend_unavailable',
    });
  });

  it('fails closed in production instead of falling back to WIDGET_TENANTS_CONFIG when backend URL is missing or unreachable', async () => {
    const env = process.env as Record<string, string | undefined>;
    const originalNodeEnv = env.NODE_ENV;
    env.NODE_ENV = 'production';
    try {
      delete process.env.NEXTTURN_BACKEND_URL;
      process.env.WIDGET_TENANTS_CONFIG = validConfigJson;

      expect(await fetchWidgetTenantPublicConfig('pk-alpha')).toEqual({
        ok: false,
        reason: 'backend_unavailable',
      });
      expect(await getWidgetTenantPublicConfig('pk-alpha')).toEqual({
        configured: false,
        widgetApiKey: null,
        allowedOrigins: [],
        hasSecret: false,
      });

      process.env.NEXTTURN_BACKEND_URL = 'https://backend.internal:8080';
      jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('offline'));
      expect(await fetchWidgetTenantPublicConfig('pk-alpha')).toEqual({
        ok: false,
        reason: 'backend_unavailable',
      });
      expect(await getWidgetTenantPublicConfig('pk-alpha')).toEqual({
        configured: false,
        widgetApiKey: null,
        allowedOrigins: [],
        hasSecret: false,
      });
    } finally {
      env.NODE_ENV = originalNodeEnv;
    }
  });

  it('marks DB responses with invalid origins or missing key/secret as unconfigured', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            tenantCode: 'pk-alpha',
            configured: true,
            widgetApiKey: 'nt_pub_alpha',
            hasSecret: true,
            allowedOrigins: ['https://*.wildcard.vn'],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const res = await getWidgetTenantPublicConfig('pk-alpha');
    expect(res).toEqual({
      configured: false,
      widgetApiKey: 'nt_pub_alpha',
      allowedOrigins: [],
      hasSecret: true,
    });
  });

  it('invalidates only the cached entry for a mutated Tenant so Allowed Origin changes refresh immediately', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              tenantCode: 'pk-alpha',
              configured: true,
              widgetApiKey: 'nt_pub_alpha',
              hasSecret: true,
              allowedOrigins: ['https://portal.business.vn'],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              tenantCode: 'pk-beta',
              configured: true,
              widgetApiKey: 'nt_pub_beta',
              hasSecret: true,
              allowedOrigins: ['https://clinic.vn'],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              tenantCode: 'pk-alpha',
              configured: true,
              widgetApiKey: 'nt_pub_alpha',
              hasSecret: true,
              allowedOrigins: ['https://portal.business.vn', 'https://clinic.vn'],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );

    await fetchWidgetTenantPublicConfig('pk-alpha');
    await fetchWidgetTenantPublicConfig('pk-beta');
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    invalidateWidgetTenantConfigCache('pk-alpha');

    const betaCached = await fetchWidgetTenantPublicConfig('pk-beta');
    expect(betaCached.ok && betaCached.config.allowedOrigins).toEqual(['https://clinic.vn']);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    const alphaRefreshed = await fetchWidgetTenantPublicConfig('pk-alpha');
    expect(alphaRefreshed.ok && alphaRefreshed.config.allowedOrigins).toEqual([
      'https://portal.business.vn',
      'https://clinic.vn',
    ]);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });
});
