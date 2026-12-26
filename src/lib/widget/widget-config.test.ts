import { getWidgetTenantPublicConfig, resolveWidgetTenantConfig } from './widget-config';

describe('widget-config', () => {
  const validConfigJson = JSON.stringify({
    'pk-alpha': {
      widgetApiKey: 'nt_pub_alpha_001',
      widgetSecretKey: 'nt_sec_alpha_secret_value_1234567890',
      allowedOrigins: ['https://Portal.Business.VN/', 'https://app.business.vn:8443'],
    },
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

  it('projects only public fields without ever exposing widgetSecretKey', () => {
    const publicConfig = getWidgetTenantPublicConfig('pk-alpha', validConfigJson);

    expect(publicConfig).toEqual({
      configured: true,
      widgetApiKey: 'nt_pub_alpha_001',
      allowedOrigins: ['https://portal.business.vn', 'https://app.business.vn:8443'],
      hasSecret: true,
    });
    expect('widgetSecretKey' in publicConfig).toBe(false);

    expect(getWidgetTenantPublicConfig('pk-missing', validConfigJson)).toEqual({
      configured: false,
      widgetApiKey: null,
      allowedOrigins: [],
      hasSecret: false,
    });
  });
});
