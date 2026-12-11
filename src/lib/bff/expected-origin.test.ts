/** @jest-environment node */

import { resolveExpectedOrigin } from './expected-origin';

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
