import { isSafeHttpUrl } from './safe-url';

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
