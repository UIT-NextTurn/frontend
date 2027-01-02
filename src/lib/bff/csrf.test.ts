/** @jest-environment node */

import { enforceCsrfProtection, validateCsrfHeaders } from './csrf';

const INTERNAL_CODE_PATTERN =
  /\b(?:SYS|AUTH|TENANT|STF|SVC|CAL|APPT|TICKET|QUEUE|COUNTER|CHECKIN|FEEDBACK|NOTIF|DASH|ADMIN)_\d{3}\b/;

function makeRequest(url: string, headers: Readonly<Record<string, string>> = {}): Request {
  return new Request(url, {
    method: 'POST',
    headers,
  });
}

describe('validateCsrfHeaders', () => {
  it('accepts a matching Origin with Sec-Fetch-Site set to same-origin', () => {
    const result = validateCsrfHeaders(
      makeRequest('http://127.0.0.1:8090/api/auth/customer/otp/send', {
        origin: 'http://127.0.0.1:8090',
        'sec-fetch-site': 'Same-Origin',
      })
    );

    expect(result).toEqual({
      ok: true,
      origin: 'http://127.0.0.1:8090',
    });
  });

  it('honours forwarded host and proto headers when validating Origin', () => {
    const result = validateCsrfHeaders(
      makeRequest('http://frontend:3000/api/auth/customer/otp/send', {
        origin: 'https://app.nextturn.vn',
        'x-forwarded-host': 'app.nextturn.vn',
        'x-forwarded-proto': 'https',
        'sec-fetch-site': 'same-origin',
      })
    );

    expect(result).toEqual({
      ok: true,
      origin: 'https://app.nextturn.vn',
    });
  });

  it('accepts HTTPS same-origin requests with Host and X-Forwarded-Proto when X-Forwarded-Host is omitted', () => {
    const request = makeRequest('http://127.0.0.1:3000/api/auth/customer/otp/send', {
      origin: 'https://app.example.com',
      host: 'app.example.com',
      'x-forwarded-proto': 'https',
      'sec-fetch-site': 'same-origin',
    });

    expect(validateCsrfHeaders(request)).toEqual({
      ok: true,
      origin: 'https://app.example.com',
    });
    expect(enforceCsrfProtection(request)).toBeNull();
  });

  it('accepts a matching Origin when Sec-Fetch-Site header is absent', () => {
    const result = validateCsrfHeaders(
      makeRequest('http://localhost:3000/api/auth/customer/logout', {
        origin: 'http://localhost:3000',
      })
    );

    expect(result).toEqual({
      ok: true,
      origin: 'http://localhost:3000',
    });
  });

  it('rejects missing Origin header', () => {
    const result = validateCsrfHeaders(
      makeRequest('http://localhost:3000/api/auth/customer/otp/send', {
        'sec-fetch-site': 'same-origin',
      })
    );

    expect(result).toEqual({
      ok: false,
      reason: 'missing_origin',
    });
  });

  it.each(['null', 'not-a-url', 'javascript:alert(1)'])(
    'rejects malformed or opaque Origin header: %s',
    (origin) => {
      const result = validateCsrfHeaders(
        makeRequest('http://localhost:3000/api/auth/customer/otp/send', {
          origin,
          'sec-fetch-site': 'same-origin',
        })
      );

      expect(result).toEqual({
        ok: false,
        reason: 'invalid_origin',
      });
    }
  );

  it('rejects a cross-origin Origin header', () => {
    const result = validateCsrfHeaders(
      makeRequest('http://localhost:3000/api/auth/customer/otp/send', {
        origin: 'https://attacker.example',
        'sec-fetch-site': 'same-origin',
      })
    );

    expect(result).toEqual({
      ok: false,
      reason: 'origin_mismatch',
    });
  });

  it.each(['cross-site', 'same-site', 'none', ''])(
    'rejects Sec-Fetch-Site when present and not same-origin: %s',
    (secFetchSite) => {
      const result = validateCsrfHeaders(
        makeRequest('http://localhost:3000/api/auth/customer/otp/send', {
          origin: 'http://localhost:3000',
          'sec-fetch-site': secFetchSite,
        })
      );

      expect(result).toEqual({
        ok: false,
        reason: 'invalid_sec_fetch_site',
      });
    }
  );

  it.each(['same-origin', 'same-site', 'cross-site'])(
    'accepts Sec-Fetch-Site %s when allowEmbeddedCrossSiteIframe is true and Origin matches',
    (secFetchSite) => {
      const result = validateCsrfHeaders(
        makeRequest('https://app.nextturn.vn/api/widget/pk-alpha/sso', {
          origin: 'https://app.nextturn.vn',
          'sec-fetch-site': secFetchSite,
        }),
        { allowEmbeddedCrossSiteIframe: true }
      );

      expect(result).toEqual({
        ok: true,
        origin: 'https://app.nextturn.vn',
      });
    }
  );

  it('rejects missing or mismatched Origin even when allowEmbeddedCrossSiteIframe is true', () => {
    expect(
      validateCsrfHeaders(
        makeRequest('https://app.nextturn.vn/api/widget/pk-alpha/sso', {
          'sec-fetch-site': 'cross-site',
        }),
        { allowEmbeddedCrossSiteIframe: true }
      )
    ).toEqual({ ok: false, reason: 'missing_origin' });

    expect(
      validateCsrfHeaders(
        makeRequest('https://app.nextturn.vn/api/widget/pk-alpha/sso', {
          origin: 'https://evil.example',
          'sec-fetch-site': 'cross-site',
        }),
        { allowEmbeddedCrossSiteIframe: true }
      )
    ).toEqual({ ok: false, reason: 'origin_mismatch' });
  });

  it.each(['none', ''])(
    'rejects invalid Sec-Fetch-Site %s even when allowEmbeddedCrossSiteIframe is true',
    (secFetchSite) => {
      expect(
        validateCsrfHeaders(
          makeRequest('https://app.nextturn.vn/api/widget/pk-alpha/sso', {
            origin: 'https://app.nextturn.vn',
            'sec-fetch-site': secFetchSite,
          }),
          { allowEmbeddedCrossSiteIframe: true }
        )
      ).toEqual({ ok: false, reason: 'invalid_sec_fetch_site' });
    }
  );
});

describe('enforceCsrfProtection', () => {
  it('returns null when Origin and Sec-Fetch-Site pass validation', () => {
    const blocked = enforceCsrfProtection(
      makeRequest('http://localhost:3000/api/auth/customer/otp/send', {
        origin: 'http://localhost:3000',
        'sec-fetch-site': 'same-origin',
      })
    );

    expect(blocked).toBeNull();
  });

  it('allows matching Origin with Sec-Fetch-Site cross-site when allowEmbeddedCrossSiteIframe is true', () => {
    const blocked = enforceCsrfProtection(
      makeRequest('https://app.nextturn.vn/api/widget/pk-alpha/sso', {
        origin: 'https://app.nextturn.vn',
        'sec-fetch-site': 'cross-site',
      }),
      { allowEmbeddedCrossSiteIframe: true }
    );

    expect(blocked).toBeNull();
  });

  it('returns 403 SYS_009 with plain Vietnamese copy on CSRF failure', async () => {
    const response = enforceCsrfProtection(
      makeRequest('http://localhost:3000/api/auth/customer/otp/send', {
        origin: 'https://evil.example',
        'sec-fetch-site': 'cross-site',
      })
    );

    expect(response).not.toBeNull();
    expect(response?.status).toBe(403);
    const body = await response?.json();
    expect(body).toEqual({
      success: false,
      errorCode: 'SYS_009',
      message: 'Bạn không có quyền thực hiện thao tác này.',
    });
    expect(body.message).not.toMatch(INTERNAL_CODE_PATTERN);
  });
});
