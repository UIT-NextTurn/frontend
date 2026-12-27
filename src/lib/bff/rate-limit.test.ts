/** @jest-environment node */

import {
  buildRateLimitResponse,
  checkRateLimits,
  CUSTOMER_RATE_LIMIT_POLICIES,
  enforceCustomerRateLimits,
  extractClientIp,
  getDefaultRateLimitStore,
  InMemoryRateLimitStore,
  normalizeRateLimitIdentifier,
  resetDefaultRateLimitStore,
  type RateLimitRule,
} from './rate-limit';

const INTERNAL_CODE_PATTERN =
  /\b(?:SYS|AUTH|TENANT|STF|SVC|CAL|APPT|TICKET|QUEUE|COUNTER|CHECKIN|FEEDBACK|NOTIF|DASH|ADMIN)_\d{3}\b/;

describe('InMemoryRateLimitStore', () => {
  it('allows up to limit requests inside windowMs and blocks the next with Retry-After seconds', () => {
    const store = new InMemoryRateLimitStore();
    const start = 1_000_000;

    expect(store.consume('ip:1.2.3.4', 2, 60_000, start)).toEqual({
      allowed: true,
      retryAfterSeconds: 0,
      remaining: 1,
    });
    expect(store.consume('ip:1.2.3.4', 2, 60_000, start + 5_000)).toEqual({
      allowed: true,
      retryAfterSeconds: 0,
      remaining: 0,
    });

    const blocked = store.consume('ip:1.2.3.4', 2, 60_000, start + 10_000);
    expect(blocked).toEqual({
      allowed: false,
      retryAfterSeconds: 50,
      remaining: 0,
    });

    const afterFirstExpired = store.consume('ip:1.2.3.4', 2, 60_000, start + 60_000);
    expect(afterFirstExpired).toEqual({
      allowed: true,
      retryAfterSeconds: 0,
      remaining: 0,
    });

    const afterAllExpired = store.consume('ip:1.2.3.4', 2, 60_000, start + 125_000);
    expect(afterAllExpired).toEqual({
      allowed: true,
      retryAfterSeconds: 0,
      remaining: 1,
    });
  });

  it('bounds memory usage by pruning expired or oldest keys at maxKeys', () => {
    const store = new InMemoryRateLimitStore({ maxKeys: 3 });
    const start = 1_000_000;

    store.consume('k1', 5, 10_000, start);
    store.consume('k2', 5, 60_000, start + 1_000);
    store.consume('k3', 5, 60_000, start + 2_000);
    // k1 is expired by start + 15_000, so inserting k4 prunes k1 without evicting k2/k3.
    store.consume('k4', 5, 60_000, start + 15_000);

    expect(store.size).toBe(3);
    expect(store.check('k2', 5, 60_000, start + 15_000).remaining).toBe(4);
    expect(store.check('k3', 5, 60_000, start + 15_000).remaining).toBe(4);

    // When none are expired, inserting k5 evicts the oldest key (k2).
    store.consume('k5', 5, 60_000, start + 16_000);
    expect(store.size).toBe(3);
    expect(store.check('k2', 5, 60_000, start + 16_000).remaining).toBe(5);
  });

  it('clears all tracked buckets on reset()', () => {
    const store = new InMemoryRateLimitStore();
    store.consume('k1', 1, 60_000, 10_000);
    expect(store.check('k1', 1, 60_000, 10_500).allowed).toBe(false);

    store.reset();
    expect(store.size).toBe(0);
    expect(store.check('k1', 1, 60_000, 10_500).allowed).toBe(true);
  });
});

describe('extractClientIp and normalizeRateLimitIdentifier', () => {
  it('prefers the first forwarded IP, then x-real-ip, cf-connecting-ip, and unknown fallback', () => {
    expect(
      extractClientIp(
        new Request('http://localhost/api/test', {
          headers: { 'x-forwarded-for': ' 203.0.113.10, 10.0.0.1 ', 'x-real-ip': '198.51.100.2' },
        })
      )
    ).toBe('203.0.113.10');

    expect(
      extractClientIp(
        new Request('http://localhost/api/test', {
          headers: { 'x-real-ip': '198.51.100.2', 'cf-connecting-ip': '192.0.2.5' },
        })
      )
    ).toBe('198.51.100.2');

    expect(
      extractClientIp(
        new Request('http://localhost/api/test', {
          headers: { 'cf-connecting-ip': '192.0.2.5' },
        })
      )
    ).toBe('192.0.2.5');

    expect(extractClientIp(new Request('http://localhost/api/test'))).toBe('unknown');
  });

  it('normalizes ip, email, phone, and code identifiers', () => {
    expect(normalizeRateLimitIdentifier('ip', ' 2001:DB8::1 ')).toBe('2001:db8::1');
    expect(normalizeRateLimitIdentifier('email', '  User@Example.VN ')).toBe('user@example.vn');
    expect(normalizeRateLimitIdentifier('phone', ' 0912-345 678 ')).toBe('0912345678');
    expect(normalizeRateLimitIdentifier('code', ' nt-2026-001 ')).toBe('NT-2026-001');
  });
});

describe('checkRateLimits and enforceCustomerRateLimits', () => {
  afterEach(() => {
    resetDefaultRateLimitStore();
  });

  it('enforces per-IP, per-phone, and per-code limits without incrementing other buckets when blocked', () => {
    const store = new InMemoryRateLimitStore();
    const now = 5_000_000;

    const rulesIpOne: RateLimitRule[] = [
      { dimension: 'ip', identifier: '198.51.100.1', limit: 2, windowMs: 60_000 },
      { dimension: 'phone', identifier: '0901234567', limit: 5, windowMs: 300_000 },
      { dimension: 'code', identifier: 'APT-001', limit: 5, windowMs: 300_000 },
    ];

    expect(checkRateLimits(rulesIpOne, { store, nowMs: now }).allowed).toBe(true);
    expect(checkRateLimits(rulesIpOne, { store, nowMs: now + 1000 }).allowed).toBe(true);

    // 3rd request from same IP with a brand-new phone/code is blocked on IP,
    // and must NOT consume quota for the new phone or code.
    const blockedOnIp = checkRateLimits(
      [
        { dimension: 'ip', identifier: '198.51.100.1', limit: 2, windowMs: 60_000 },
        { dimension: 'phone', identifier: '0987654321', limit: 1, windowMs: 300_000 },
        { dimension: 'code', identifier: 'APT-999', limit: 1, windowMs: 300_000 },
      ],
      { store, nowMs: now + 2000 }
    );

    expect(blockedOnIp).toEqual({
      allowed: false,
      retryAfterSeconds: 58,
      blockedDimension: 'ip',
      remaining: 0,
    });

    // Another IP using phone 0987654321 and code APT-999 still has full quota of 1.
    const cleanIpResult = checkRateLimits(
      [
        { dimension: 'ip', identifier: '198.51.100.2', limit: 2, windowMs: 60_000 },
        { dimension: 'phone', identifier: '0987654321', limit: 1, windowMs: 300_000 },
        { dimension: 'code', identifier: 'APT-999', limit: 1, windowMs: 300_000 },
      ],
      { store, nowMs: now + 2000 }
    );

    expect(cleanIpResult.allowed).toBe(true);
  });

  it('returns 429 with Retry-After header and dynamic seconds in plain Vietnamese copy', async () => {
    const response = buildRateLimitResponse(27);
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('27');

    const body = await response.json();
    expect(body).toEqual({
      success: false,
      errorCode: 'SYS_001',
      message: 'Bạn đã thực hiện quá nhiều yêu cầu. Vui lòng thử lại sau 27 giây.',
      retryAfterSeconds: 27,
    });
    expect(body.message).not.toMatch(INTERNAL_CODE_PATTERN);
  });

  it('enforces default store rate limits through enforceCustomerRateLimits', async () => {
    const request = new Request('http://localhost/api/auth/customer/otp/send', {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.55' },
    });

    const rules = CUSTOMER_RATE_LIMIT_POLICIES.otpSend(request, 'guest@example.vn', {
      phone: '0901234567',
      code: 'APT-1',
    });
    expect(rules.map((rule) => rule.dimension)).toEqual(['ip', 'email', 'phone', 'code']);

    for (let i = 0; i < 5; i += 1) {
      expect(enforceCustomerRateLimits(rules, { store: getDefaultRateLimitStore() })).toBeNull();
    }

    const blockedResponse = enforceCustomerRateLimits(rules);
    expect(blockedResponse).not.toBeNull();
    expect(blockedResponse?.status).toBe(429);
    const retryAfter = Number(blockedResponse?.headers.get('Retry-After'));
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    const body = await blockedResponse?.json();
    expect(body.retryAfterSeconds).toBe(retryAfter);
    expect(body.message).toContain(`${retryAfter} giây`);
    expect(body.message).not.toMatch(INTERNAL_CODE_PATTERN);
  });

  it('provides consistent policy builders for lookup, mutation, recover, otpVerify, and logout', () => {
    const request = new Request('http://localhost/api/public/lookup', {
      headers: { 'x-real-ip': '203.0.113.9' },
    });

    expect(
      CUSTOMER_RATE_LIMIT_POLICIES.otpVerify(request, 'a@b.vn', 'pk-alpha:a@b.vn:123456').map(
        (r) => r.dimension
      )
    ).toEqual(['ip', 'email', 'code']);
    expect(CUSTOMER_RATE_LIMIT_POLICIES.logout(request).map((r) => r.dimension)).toEqual(['ip']);
    expect(
      CUSTOMER_RATE_LIMIT_POLICIES.appointmentLookup(request, '0901234567', 'APT-12').map(
        (r) => r.dimension
      )
    ).toEqual(['ip', 'phone', 'code']);
    expect(
      CUSTOMER_RATE_LIMIT_POLICIES.appointmentMutation(request, '0901234567', 'APT-12').map(
        (r) => r.dimension
      )
    ).toEqual(['ip', 'phone', 'code']);
    expect(
      CUSTOMER_RATE_LIMIT_POLICIES.ticketRecover(request, '0901234567').map((r) => r.dimension)
    ).toEqual(['ip', 'phone']);
    expect(
      CUSTOMER_RATE_LIMIT_POLICIES.bookingContactOtpSend(request, 'recipient@example.vn')
    ).toEqual([
      {
        scope: 'customer:booking-contact:otp:send',
        dimension: 'ip',
        identifier: '203.0.113.9',
        limit: 20,
        windowMs: 60_000,
      },
      {
        scope: 'customer:booking-contact:otp:send',
        dimension: 'email',
        identifier: 'recipient@example.vn',
        limit: 5,
        windowMs: 300_000,
      },
    ]);
    expect(
      CUSTOMER_RATE_LIMIT_POLICIES.bookingContactOtpVerify(
        request,
        'recipient@example.vn',
        'pk-alpha:recipient@example.vn:123456'
      )
    ).toEqual([
      {
        scope: 'customer:booking-contact:otp:verify',
        dimension: 'ip',
        identifier: '203.0.113.9',
        limit: 30,
        windowMs: 60_000,
      },
      {
        scope: 'customer:booking-contact:otp:verify',
        dimension: 'email',
        identifier: 'recipient@example.vn',
        limit: 10,
        windowMs: 300_000,
      },
      {
        scope: 'customer:booking-contact:otp:verify',
        dimension: 'code',
        identifier: 'pk-alpha:recipient@example.vn:123456',
        limit: 5,
        windowMs: 300_000,
      },
    ]);
  });

  it('isolates booking-contact OTP scopes from standard Customer OTP scopes', () => {
    const store = new InMemoryRateLimitStore();
    const request = new Request('http://localhost/api/auth/customer/booking-contact/otp/send', {
      headers: { 'x-forwarded-for': '203.0.113.89' },
    });

    const standardSend = CUSTOMER_RATE_LIMIT_POLICIES.otpSend(request, 'shared@example.vn');
    const bookingContactSend = CUSTOMER_RATE_LIMIT_POLICIES.bookingContactOtpSend(
      request,
      'shared@example.vn'
    );

    for (let i = 0; i < 5; i += 1) {
      expect(checkRateLimits(standardSend, { store, nowMs: 2_000_000 + i }).allowed).toBe(true);
    }
    expect(checkRateLimits(standardSend, { store, nowMs: 2_000_010 }).allowed).toBe(false);

    for (let i = 0; i < 5; i += 1) {
      expect(checkRateLimits(bookingContactSend, { store, nowMs: 2_000_020 + i }).allowed).toBe(
        true
      );
    }
    expect(checkRateLimits(bookingContactSend, { store, nowMs: 2_000_030 }).allowed).toBe(false);
  });

  it('isolates rate-limit buckets by operation scope so otpSend and otpVerify do not collide', () => {
    const store = new InMemoryRateLimitStore();
    const request = new Request('http://localhost/api/auth/customer/otp/send', {
      headers: { 'x-forwarded-for': '203.0.113.88' },
    });

    const sendRules = CUSTOMER_RATE_LIMIT_POLICIES.otpSend(request, 'scoped@example.vn');
    const verifyRules = CUSTOMER_RATE_LIMIT_POLICIES.otpVerify(
      request,
      'scoped@example.vn',
      'pk-alpha:scoped@example.vn:123456'
    );

    for (let i = 0; i < 5; i += 1) {
      expect(checkRateLimits(sendRules, { store, nowMs: 1_000_000 + i }).allowed).toBe(true);
    }
    expect(checkRateLimits(sendRules, { store, nowMs: 1_000_010 }).allowed).toBe(false);

    // Exhausting otpSend must not reduce otpVerify's full 10-request budget for the same IP and email.
    for (let i = 0; i < 10; i += 1) {
      expect(checkRateLimits(verifyRules, { store, nowMs: 1_000_020 + i }).allowed).toBe(true);
    }
  });
});
