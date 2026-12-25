import { isSafeHttpUrl, isSafePublicHttpsUrl } from './safe-url';

describe('isSafeHttpUrl', () => {
  it.each(['https://cdn.example.com/logo.png', 'http://localhost:3000/logo.png'])(
    'accepts http and https URL %s',
    (candidate) => {
      expect(isSafeHttpUrl(candidate)).toBe(true);
    }
  );

  it.each([
    'javascript:alert(1)',
    'data:image/png;base64,AAAA',
    'ftp://example.com/logo.png',
    'not a url',
    '',
    '//example.com/logo.png',
  ])('rejects unsafe or malformed URL %s', (candidate) => {
    expect(isSafeHttpUrl(candidate)).toBe(false);
  });
});

describe('isSafePublicHttpsUrl', () => {
  it.each([
    'https://accounts.google.com/.well-known/openid-configuration',
    'https://login.microsoftonline.com:443/common/v2.0/.well-known/openid-configuration',
    'https://login.clinic.vn/.well-known/openid-configuration',
  ])('accepts public HTTPS URL %s', (candidate) => {
    expect(isSafePublicHttpsUrl(candidate)).toBe(true);
  });

  it.each([
    'http://nextturn-backend:8080/api/v1/health',
    'http://accounts.google.com/.well-known/openid-configuration',
    'https://accounts.google.com:8443/.well-known/openid-configuration',
    'https://user:pass@accounts.google.com/.well-known/openid-configuration',
    'https://127.0.0.1/.well-known/openid-configuration',
    'https://169.254.169.254/latest/meta-data/',
    'https://10.0.0.5/.well-known/openid-configuration',
    'https://[::1]/.well-known/openid-configuration',
    'https://nextturn-backend/.well-known/openid-configuration',
    'https://localhost/.well-known/openid-configuration',
    'https://keycloak.internal/.well-known/openid-configuration',
    'https://api.svc.cluster.local/.well-known/openid-configuration',
    'https://host.docker.internal/.well-known/openid-configuration',
    'https://example-target-domain.invalid/.well-known/openid-configuration',
    'not a url',
  ])('rejects non-HTTPS, IP literal, or internal URL %s', (candidate) => {
    expect(isSafePublicHttpsUrl(candidate)).toBe(false);
  });
});
