import {
  addWidgetAllowedDomainSchema,
  parseRotateWidgetSecretPayload,
  tenantWidgetConfigSchema,
} from './widget-management.schema';

describe('widget-management.schema', () => {
  it('validates and normalizes full-origin Allowed Origin inputs', () => {
    expect(addWidgetAllowedDomainSchema.parse({ domainName: ' https://Clinic.VN/ ' })).toEqual({
      domainName: 'https://clinic.vn',
    });
    expect(addWidgetAllowedDomainSchema.parse({ domainName: 'http://localhost:3000/' })).toEqual({
      domainName: 'http://localhost:3000',
    });
    expect(
      addWidgetAllowedDomainSchema.parse({ domainName: 'https://app.clinic.vn:8443' })
    ).toEqual({ domainName: 'https://app.clinic.vn:8443' });

    for (const invalid of [
      '',
      'clinic.vn',
      'http://clinic.vn',
      'https://clinic.vn/book',
      'https://*.clinic.vn',
      'https://user:pass@clinic.vn',
    ]) {
      expect(addWidgetAllowedDomainSchema.safeParse({ domainName: invalid }).success).toBe(false);
    }
  });

  it('parses tenant widget config and strips unknown secret fields', () => {
    const parsed = tenantWidgetConfigSchema.parse({
      tenantId: 't-1',
      tenantCode: 'pk-alpha',
      tenantName: 'Phòng khám Alpha',
      configured: true,
      widgetApiKey: 'nt_pub_alpha_001',
      hasSecret: true,
      allowedOrigins: ['https://clinic.vn'],
      domains: [
        {
          id: 'dom-1',
          domainName: 'https://clinic.vn',
          normalizedOrigin: 'https://clinic.vn',
          createdAt: '2026-12-20T09:00:00',
        },
      ],
      widgetSecretKey: 'nt_sec_must_not_leak',
    });

    expect(parsed).not.toHaveProperty('widgetSecretKey');
    expect(parsed.domains).toHaveLength(1);
  });

  it('maps one-time rotate response to an internal secretKey field', () => {
    expect(
      parseRotateWidgetSecretPayload({
        tenantId: 't-1',
        tenantCode: 'pk-alpha',
        widgetApiKey: 'nt_pub_alpha_001',
        widgetSecretKey: 'nt_sec_once_0123456789',
      })
    ).toEqual({
      tenantId: 't-1',
      tenantCode: 'pk-alpha',
      widgetApiKey: 'nt_pub_alpha_001',
      secretKey: 'nt_sec_once_0123456789',
    });
    expect(parseRotateWidgetSecretPayload({ widgetApiKey: 'missing' })).toBeNull();
  });
});
