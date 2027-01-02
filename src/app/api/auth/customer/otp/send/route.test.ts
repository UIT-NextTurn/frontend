/** @jest-environment node */

import { resetDefaultRateLimitStore } from '@/lib/bff/rate-limit';

import { POST } from './route';

const INTERNAL_CODE_PATTERN =
  /\b(?:SYS|AUTH|TENANT|STF|SVC|CAL|APPT|TICKET|QUEUE|COUNTER|CHECKIN|FEEDBACK|NOTIF|DASH|ADMIN)_\d{3}\b/;

function makeSendRequest(body: unknown, headers: Readonly<Record<string, string>> = {}): Request {
  return new Request('http://localhost:3000/api/auth/customer/otp/send', {
    method: 'POST',
    headers: {
      origin: 'http://localhost:3000',
      'sec-fetch-site': 'same-origin',
      'content-type': 'application/json',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('POST /api/auth/customer/otp/send', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: 'http://backend.internal:8080' };
    resetDefaultRateLimitStore();
  });

  afterEach(() => {
    process.env = originalEnv;
    resetDefaultRateLimitStore();
    jest.restoreAllMocks();
  });

  it('rejects mismatched Origin before calling backend and allows matching Origin with cross-site Sec-Fetch-Site', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: { expiresInSeconds: 300, resendCooldownSeconds: 60 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const badOriginRes = await POST(
      makeSendRequest(
        { tenantCode: 'pk-alpha', email: 'guest@example.vn' },
        { origin: 'https://evil.example' }
      )
    );
    expect(badOriginRes.status).toBe(403);

    const badCrossSiteRes = await POST(
      makeSendRequest(
        { tenantCode: 'pk-alpha', email: 'guest@example.vn' },
        { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }
      )
    );
    expect(badCrossSiteRes.status).toBe(403);
    expect(fetchSpy).not.toHaveBeenCalled();

    const embeddedCrossSiteRes = await POST(
      makeSendRequest(
        { tenantCode: 'pk-alpha', email: 'guest@example.vn' },
        { 'sec-fetch-site': 'cross-site' }
      )
    );
    expect(embeddedCrossSiteRes.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('rejects phoneNumber and invalid payloads with 400 SYS_002 (strict Email OTP only)', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const phoneRes = await POST(
      makeSendRequest({
        tenantCode: 'pk-alpha',
        email: 'guest@example.vn',
        phoneNumber: '+84912345678',
      })
    );
    expect(phoneRes.status).toBe(400);
    const phoneBody = await phoneRes.json();
    expect(phoneBody.errorCode).toBe('SYS_002');
    expect(phoneBody.message).not.toMatch(INTERNAL_CODE_PATTERN);

    const badJsonRes = await POST(makeSendRequest('{broken'));
    expect(badJsonRes.status).toBe(400);

    const invalidEmailRes = await POST(
      makeSendRequest({ tenantCode: 'pk-alpha', email: 'not-an-email' })
    );
    expect(invalidEmailRes.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('forwards normalized email with X-Tenant-Code and strips existingUser from response', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            email: 'guest@example.vn',
            contact: 'guest@example.vn',
            expiresInSeconds: 300,
            resendCooldownSeconds: 60,
            existingUser: true,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await POST(
      makeSendRequest({
        tenantCode: 'pk-alpha',
        email: '  Guest@Example.VN ',
      })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe('http://backend.internal:8080/api/v1/auth/customer/otp/send');
    expect(init?.body).toBe(JSON.stringify({ email: 'guest@example.vn' }));
    const headers = new Headers(init?.headers);
    expect(headers.get('X-Tenant-Code')).toBe('pk-alpha');

    const body = await response.json();
    expect(body).toEqual({
      success: true,
      data: {
        email: 'guest@example.vn',
        expiresInSeconds: 300,
        resendCooldownSeconds: 60,
      },
    });
    expect(body.data.existingUser).toBeUndefined();
  });

  it('enforces BFF rate limits with 429, Retry-After header, and dynamic Vietnamese seconds', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: { expiresInSeconds: 300, resendCooldownSeconds: 60 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
    );

    for (let i = 0; i < 5; i += 1) {
      const okRes = await POST(
        makeSendRequest(
          { tenantCode: 'pk-alpha', email: 'limited@example.vn' },
          { 'x-forwarded-for': '203.0.113.10' }
        )
      );
      expect(okRes.status).toBe(200);
    }

    const blockedRes = await POST(
      makeSendRequest(
        { tenantCode: 'pk-alpha', email: 'limited@example.vn' },
        { 'x-forwarded-for': '203.0.113.10' }
      )
    );

    expect(blockedRes.status).toBe(429);
    const retryAfter = Number(blockedRes.headers.get('Retry-After'));
    expect(retryAfter).toBeGreaterThanOrEqual(1);

    const body = await blockedRes.json();
    expect(body.message).toContain(`${retryAfter} giây`);
    expect(body.message).not.toMatch(INTERNAL_CODE_PATTERN);
    expect(fetchSpy).toHaveBeenCalledTimes(5);
  });

  it('maps upstream AUTH_017 cooldown seconds from message when Retry-After header is absent', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'AUTH_017',
          message: 'Please wait 42 seconds before requesting a new verification code.',
        }),
        { status: 429, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await POST(
      makeSendRequest({ tenantCode: 'pk-alpha', email: 'cooldown@example.vn' })
    );

    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('42');
    const body = await response.json();
    expect(body.errorCode).toBe('AUTH_017');
    expect(body.retryAfterSeconds).toBe(42);
    expect(body.message).toContain('42 giây');
    expect(body.message).not.toMatch(INTERNAL_CODE_PATTERN);
  });

  it('extracts structured retryAfterSeconds/cooldownSeconds and Vietnamese cooldown durations on AUTH_017', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'AUTH_017',
          message: 'Cooldown active',
          retryAfterSeconds: 75,
        }),
        { status: 429, headers: { 'content-type': 'application/json' } }
      )
    );

    const structuredRes = await POST(
      makeSendRequest({ tenantCode: 'pk-alpha', email: 'structured@example.vn' })
    );
    expect(structuredRes.status).toBe(429);
    expect(structuredRes.headers.get('Retry-After')).toBe('75');
    const structuredBody = await structuredRes.json();
    expect(structuredBody.retryAfterSeconds).toBe(75);
    expect(structuredBody.message).toContain('75 giây');

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'AUTH_017',
          message: 'Cooldown active',
          data: { cooldownSeconds: '53' },
        }),
        { status: 429, headers: { 'content-type': 'application/json' } }
      )
    );

    const nestedRes = await POST(
      makeSendRequest({ tenantCode: 'pk-alpha', email: 'nested@example.vn' })
    );
    expect(nestedRes.status).toBe(429);
    expect(nestedRes.headers.get('Retry-After')).toBe('53');
    const nestedBody = await nestedRes.json();
    expect(nestedBody.retryAfterSeconds).toBe(53);
    expect(nestedBody.message).toContain('53 giây');

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'AUTH_017',
          message: 'Vui lòng chờ 28 giây trước khi yêu cầu mã mới.',
        }),
        { status: 429, headers: { 'content-type': 'application/json' } }
      )
    );

    const vnRes = await POST(
      makeSendRequest({ tenantCode: 'pk-alpha', email: 'vietnamese@example.vn' })
    );
    expect(vnRes.status).toBe(429);
    expect(vnRes.headers.get('Retry-After')).toBe('28');
    const vnBody = await vnRes.json();
    expect(vnBody.retryAfterSeconds).toBe(28);
    expect(vnBody.message).toContain('28 giây');
  });

  it('maps upstream AUTH_018 5-sends-per-24h cap and 503 network failures safely', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'AUTH_018',
          message: 'Daily limit of 5 verification codes reached.',
        }),
        { status: 429, headers: { 'content-type': 'application/json' } }
      )
    );

    const capRes = await POST(
      makeSendRequest({ tenantCode: 'pk-alpha', email: 'capped@example.vn' })
    );
    expect(capRes.status).toBe(429);
    expect(capRes.headers.get('Retry-After')).toBe('86400');
    const capBody = await capRes.json();
    expect(capBody.errorCode).toBe('AUTH_018');
    expect(capBody.message).toContain('24 giờ');
    expect(capBody.message).not.toMatch(INTERNAL_CODE_PATTERN);

    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('Backend down'));
    const netRes = await POST(
      makeSendRequest({ tenantCode: 'pk-alpha', email: 'other@example.vn' })
    );
    expect(netRes.status).toBe(503);
  });

  it('does not let upstream Retry-After: 5 override AUTH_017 cooldown or AUTH_018 86400 lockout', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'AUTH_017',
          message: 'Please wait 42 seconds before requesting a new verification code.',
        }),
        { status: 429, headers: { 'content-type': 'application/json', 'retry-after': '5' } }
      )
    );

    const cooldownRes = await POST(
      makeSendRequest({ tenantCode: 'pk-alpha', email: 'cooldown-header@example.vn' })
    );
    expect(cooldownRes.status).toBe(429);
    expect(cooldownRes.headers.get('Retry-After')).toBe('42');
    const cooldownBody = await cooldownRes.json();
    expect(cooldownBody.errorCode).toBe('AUTH_017');
    expect(cooldownBody.retryAfterSeconds).toBe(42);
    expect(cooldownBody.message).toContain('42 giây');

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'AUTH_018',
          message: 'Daily limit of 5 verification codes reached.',
        }),
        { status: 429, headers: { 'content-type': 'application/json', 'retry-after': '5' } }
      )
    );

    const lockoutRes = await POST(
      makeSendRequest({ tenantCode: 'pk-alpha', email: 'lockout-header@example.vn' })
    );
    expect(lockoutRes.status).toBe(429);
    expect(lockoutRes.headers.get('Retry-After')).toBe('86400');
    const lockoutBody = await lockoutRes.json();
    expect(lockoutBody.errorCode).toBe('AUTH_018');
    expect(lockoutBody.retryAfterSeconds).toBe(86400);
    expect(lockoutBody.message).toContain('24 giờ');
  });

  it('handles missing NEXTTURN_BACKEND_URL, non-JSON upstream errors, invalid 200 envelopes, and generic AUTH_017 cooldown', async () => {
    delete process.env.NEXTTURN_BACKEND_URL;
    const noEnvRes = await POST(
      makeSendRequest({ tenantCode: 'pk-alpha', email: 'noenv@example.vn' })
    );
    expect(noEnvRes.status).toBe(503);

    process.env.NEXTTURN_BACKEND_URL = 'http://backend.internal:8080';

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response('<html>503</html>', { status: 503 }));
    const badJson503 = await POST(
      makeSendRequest({ tenantCode: 'pk-alpha', email: 'bad503@example.vn' })
    );
    expect(badJson503.status).toBe(503);

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response('<html>500</html>', { status: 500 }));
    const badJson500 = await POST(
      makeSendRequest({ tenantCode: 'pk-alpha', email: 'bad500@example.vn' })
    );
    expect(badJson500.status).toBe(502);

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: false, errorCode: 'AUTH_017', message: 'Cooldown' }), {
        status: 429,
        headers: { 'content-type': 'application/json' },
      })
    );
    const genericCooldown = await POST(
      makeSendRequest({ tenantCode: 'pk-alpha', email: 'cd@example.vn' })
    );
    expect(genericCooldown.status).toBe(429);
    expect(genericCooldown.headers.get('Retry-After')).toBe('60');
    const genericCooldownBody = await genericCooldown.json();
    expect(genericCooldownBody.retryAfterSeconds).toBe(60);

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { expiresInSeconds: -5 } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );
    const invalidSuccess = await POST(
      makeSendRequest({ tenantCode: 'pk-alpha', email: 'badshape@example.vn' })
    );
    expect(invalidSuccess.status).toBe(502);
  });
});
