import {
  buildWidgetFrameAncestorsCsp,
  isWidgetOriginAllowed,
  normalizeWidgetOrigin,
  resolveWidgetAllowedOriginsForCsp,
} from './widget-origin';

describe('widget-origin', () => {
  it('normalizes valid HTTPS origins and strips default ports and trailing slashes', () => {
    expect(normalizeWidgetOrigin('https://Portal.Business.VN:443/')).toBe(
      'https://portal.business.vn'
    );
    expect(normalizeWidgetOrigin('  https://app.example.vn:8443  ')).toBe(
      'https://app.example.vn:8443'
    );
  });

  it('rejects wildcards, paths, queries, hashes, credentials, and non-HTTP schemes', () => {
    expect(normalizeWidgetOrigin('*')).toBeNull();
    expect(normalizeWidgetOrigin('https://*.business.vn')).toBeNull();
    expect(normalizeWidgetOrigin('https://portal.business.vn/widget')).toBeNull();
    expect(normalizeWidgetOrigin('https://portal.business.vn?a=1')).toBeNull();
    expect(normalizeWidgetOrigin('https://portal.business.vn#top')).toBeNull();
    expect(normalizeWidgetOrigin('https://user:pass@portal.business.vn')).toBeNull();
    expect(normalizeWidgetOrigin('javascript:alert(1)')).toBeNull();
    expect(normalizeWidgetOrigin('null')).toBeNull();
    expect(normalizeWidgetOrigin('')).toBeNull();
  });

  it('permits http localhost and 127.0.0.1 only in non-production environments', () => {
    expect(normalizeWidgetOrigin('http://localhost:4000/', { allowLocalhostHttp: true })).toBe(
      'http://localhost:4000'
    );
    expect(normalizeWidgetOrigin('http://127.0.0.1:80/', { allowLocalhostHttp: true })).toBe(
      'http://127.0.0.1'
    );
    expect(
      normalizeWidgetOrigin('http://portal.business.vn', { allowLocalhostHttp: true })
    ).toBeNull();

    expect(
      normalizeWidgetOrigin('http://localhost:4000', { allowLocalhostHttp: false })
    ).toBeNull();
    expect(
      normalizeWidgetOrigin('http://127.0.0.1:4000', { allowLocalhostHttp: false })
    ).toBeNull();
  });

  it('checks exact normalized membership and builds frame-ancestors CSP', () => {
    const allowed = ['https://portal.business.vn', 'https://app.business.vn:8443'];

    expect(isWidgetOriginAllowed('https://PORTAL.business.vn/', allowed)).toBe(true);
    expect(isWidgetOriginAllowed('https://portal.business.vn:8443', allowed)).toBe(false);
    expect(isWidgetOriginAllowed('https://evil.example', allowed)).toBe(false);

    expect(buildWidgetFrameAncestorsCsp(allowed)).toBe(
      "frame-ancestors 'self' https://portal.business.vn https://app.business.vn:8443"
    );
    expect(buildWidgetFrameAncestorsCsp([])).toBe("frame-ancestors 'self'");
  });

  it('extracts normalized allowedOrigins for CSP and fails closed on invalid entries', () => {
    const raw = JSON.stringify({
      'pk-alpha': {
        widgetApiKey: 'nt_pub_alpha',
        widgetSecretKey: 'nt_sec_super_secret',
        allowedOrigins: ['https://Portal.Business.VN/', 'https://shop.business.vn:8443'],
      },
      'pk-wildcard': {
        widgetApiKey: 'nt_pub_wild',
        widgetSecretKey: 'nt_sec_wild',
        allowedOrigins: ['https://*.business.vn'],
      },
    });

    expect(resolveWidgetAllowedOriginsForCsp('pk-alpha', raw)).toEqual([
      'https://portal.business.vn',
      'https://shop.business.vn:8443',
    ]);
    expect(resolveWidgetAllowedOriginsForCsp('pk-wildcard', raw)).toEqual([]);
    expect(resolveWidgetAllowedOriginsForCsp('pk-missing', raw)).toEqual([]);
    expect(resolveWidgetAllowedOriginsForCsp('pk-alpha', '{broken')).toEqual([]);
  });
});
