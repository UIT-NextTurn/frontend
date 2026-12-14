/** @jest-environment node */

import { resolveExpectedOrigin, resolveExpectedOriginFromHeaders } from './expected-origin';

function forwardedRequest(url: string, headers: Readonly<Record<string, string>> = {}): Request {
  return new Request(url, { headers });
}

describe('resolveExpectedOrigin', () => {
  it('returns the request origin when no forwarded headers are present', () => {
    expect(resolveExpectedOrigin(forwardedRequest('http://localhost:3000/api/auth/token'))).toBe(
      'http://localhost:3000'
    );
  });

  it('honours the first forwarded host and protocol', () => {
    expect(
      resolveExpectedOrigin(
        forwardedRequest('http://frontend:3000/api/auth/token', {
          'x-forwarded-host': 'nextturn.example.vn, internal-proxy:3000',
          'x-forwarded-proto': 'HTTPS, http',
        })
      )
    ).toBe('https://nextturn.example.vn');
  });

  it('falls back to the request protocol for an unsupported forwarded protocol', () => {
    expect(
      resolveExpectedOrigin(
        forwardedRequest('http://frontend:3000/api/auth/token', {
          'x-forwarded-host': 'nextturn.example.vn',
          'x-forwarded-proto': 'ftp',
        })
      )
    ).toBe('http://nextturn.example.vn');
  });

  it('falls back to the request origin when the forwarded host is malformed', () => {
    expect(
      resolveExpectedOrigin(
        forwardedRequest('http://localhost:3000/api/auth/token', {
          'x-forwarded-host': 'bad host',
          'x-forwarded-proto': 'https',
        })
      )
    ).toBe('http://localhost:3000');
  });
});

describe('resolveExpectedOriginFromHeaders', () => {
  it('prefers the first x-forwarded-host and x-forwarded-proto', () => {
    expect(
      resolveExpectedOriginFromHeaders(
        new Headers({
          'x-forwarded-host': 'app.nextturn.vn, internal:3000',
          'x-forwarded-proto': 'HTTPS, http',
          host: 'localhost:3000',
        })
      )
    ).toBe('https://app.nextturn.vn');
  });

  it('falls back to the host header using http for localhost and https for remote hosts', () => {
    expect(
      resolveExpectedOriginFromHeaders(
        new Headers({
          host: 'localhost:3000',
        })
      )
    ).toBe('http://localhost:3000');

    expect(
      resolveExpectedOriginFromHeaders(
        new Headers({
          host: '127.0.0.1:8090',
        })
      )
    ).toBe('http://127.0.0.1:8090');

    expect(
      resolveExpectedOriginFromHeaders(
        new Headers({
          host: 'portal.nextturn.vn',
        })
      )
    ).toBe('https://portal.nextturn.vn');
  });

  it('returns null when both forwarded host and host headers are missing or invalid', () => {
    expect(resolveExpectedOriginFromHeaders(new Headers())).toBeNull();
    expect(
      resolveExpectedOriginFromHeaders(
        new Headers({
          host: 'bad host',
        })
      )
    ).toBeNull();
  });
});
