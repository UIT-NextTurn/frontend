/** @jest-environment node */

import { NextResponse } from 'next/server';

import { parseCustomerSessionSecret } from '@/lib/env';

import {
  BOOKING_CONTACT_HEADER_NAME,
  BOOKING_CONTACT_TTL_SECONDS,
  clearBookingContactAssertion,
  getBookingContactCookieName,
  getServerBookingContactAssertion,
  isCrossSiteBookingContactRequest,
  issueBookingContactAssertion,
  markBookingContactAssertionConsumed,
  resetConsumedBookingContactStore,
  signBookingContactAssertion,
  toPublicBookingContactSession,
  verifyBookingContactAssertion,
} from './booking-contact-assertion';
import { computeLedgerScope } from './customer-session';

const mockCookieGet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

const SECRET_V1 = 'v1:11111111111111111111111111111111';
const SECRET_V2_WITH_V1 = 'v2:22222222222222222222222222222222,v1:11111111111111111111111111111111';

function extractCookieValue(setCookieHeader: string): string {
  const firstSemi = setCookieHeader.indexOf(';');
  const eqIndex = setCookieHeader.indexOf('=');
  const rawValue =
    firstSemi >= 0
      ? setCookieHeader.slice(eqIndex + 1, firstSemi)
      : setCookieHeader.slice(eqIndex + 1);
  return decodeURIComponent(rawValue);
}

describe('booking-contact-assertion', () => {
  beforeEach(() => {
    mockCookieGet.mockReset();
    resetConsumedBookingContactStore();
  });

  afterEach(() => {
    mockCookieGet.mockReset();
    resetConsumedBookingContactStore();
  });

  it('issues a 15-minute httpOnly Lax cookie and verifies it with versioned secret rotation', async () => {
    const configV1 = parseCustomerSessionSecret(SECRET_V1);
    const configV2 = parseCustomerSessionSecret(SECRET_V2_WITH_V1);
    const issuedAt = new Date('2026-12-12T08:00:00.000Z');
    const issuedAtSec = Math.floor(issuedAt.getTime() / 1000);

    const response = NextResponse.json({ ok: true });
    const assertion = await issueBookingContactAssertion(response, {
      tenantCode: 'pk-alpha',
      userId: 'recipient-user-1',
      verifiedEmail: 'Recipient@Example.VN ',
      now: issuedAt,
      secretConfig: configV1,
    });

    expect(assertion.tenantCode).toBe('pk-alpha');
    expect(assertion.verifiedEmail).toBe('recipient@example.vn');
    expect(assertion.ledgerScope).toBe(
      computeLedgerScope('recipient-user-1', 'pk-alpha', configV1.activeSecret)
    );
    expect(assertion.issuedAt).toBe(issuedAtSec);
    expect(assertion.expiresAt).toBe(issuedAtSec + BOOKING_CONTACT_TTL_SECONDS);

    const alphaCookieName = getBookingContactCookieName('pk-alpha');
    const cookieHeader = response.headers
      .getSetCookie()
      .find((item) => item.startsWith(`${alphaCookieName}=`));
    expect(cookieHeader).toBeDefined();
    expect(cookieHeader).toContain('HttpOnly');
    expect(cookieHeader).toContain('SameSite=lax');
    expect(cookieHeader).toContain('Path=/');
    expect(cookieHeader).toContain(`Max-Age=${BOOKING_CONTACT_TTL_SECONDS}`);

    const rawCookie = extractCookieValue(cookieHeader ?? '');
    mockCookieGet.mockImplementation((name: string) =>
      name === alphaCookieName ? { name, value: rawCookie } : undefined
    );

    const verified = await getServerBookingContactAssertion({
      tenantCode: 'pk-alpha',
      expectedEmail: 'RECIPIENT@example.vn',
      now: new Date('2026-12-12T08:10:00.000Z'),
      secretConfig: configV2,
    });

    expect(verified.ok).toBe(true);

    // Tenant B does not read Tenant A's cookie
    const otherTenant = await getServerBookingContactAssertion({
      tenantCode: 'pk-beta',
      now: new Date('2026-12-12T08:10:00.000Z'),
      secretConfig: configV2,
    });
    expect(otherTenant).toEqual({ ok: false, reason: 'missing' });
    if (verified.ok) {
      expect(verified.assertion.jti).toBe(assertion.jti);
      expect(verified.assertion.verifiedEmail).toBe('recipient@example.vn');

      const publicSession = toPublicBookingContactSession(verified.assertion);
      expect(publicSession).toEqual({
        tenantCode: 'pk-alpha',
        ledgerScope: assertion.ledgerScope,
        verifiedEmail: 'recipient@example.vn',
        source: 'otp',
        issuedAt: issuedAt.toISOString(),
        expiresAt: new Date((issuedAtSec + BOOKING_CONTACT_TTL_SECONDS) * 1000).toISOString(),
      });
      expect(publicSession).not.toHaveProperty('userId');
      expect(publicSession).not.toHaveProperty('claimedPhone');
    }
  });

  it('rejects missing, malformed, tampered, expired, cross-tenant, and email-mismatched assertions', async () => {
    const configV1 = parseCustomerSessionSecret(SECRET_V1);
    const issuedAt = new Date('2026-12-12T08:00:00.000Z');
    const signed = await signBookingContactAssertion(
      {
        tenantCode: 'pk-alpha',
        userId: 'recipient-user-1',
        verifiedEmail: 'recipient@example.vn',
        now: issuedAt,
        secretConfig: configV1,
      },
      configV1
    );

    expect(
      await verifyBookingContactAssertion(undefined, {
        tenantCode: 'pk-alpha',
        secretConfig: configV1,
      })
    ).toEqual({ ok: false, reason: 'missing' });

    expect(
      await verifyBookingContactAssertion('malformed.cookie', {
        tenantCode: 'pk-alpha',
        secretConfig: configV1,
      })
    ).toEqual({ ok: false, reason: 'invalid' });

    const parts = signed.split('.');
    const tampered = `${parts[0]}.${parts[1]}.tampered-signature`;
    expect(
      await verifyBookingContactAssertion(tampered, {
        tenantCode: 'pk-alpha',
        secretConfig: configV1,
      })
    ).toEqual({ ok: false, reason: 'invalid' });

    expect(
      await verifyBookingContactAssertion(signed, {
        tenantCode: 'pk-beta',
        now: new Date('2026-12-12T08:05:00.000Z'),
        secretConfig: configV1,
      })
    ).toEqual({ ok: false, reason: 'tenant_mismatch' });

    expect(
      await verifyBookingContactAssertion(signed, {
        tenantCode: 'pk-alpha',
        expectedEmail: 'other@example.vn',
        now: new Date('2026-12-12T08:05:00.000Z'),
        secretConfig: configV1,
      })
    ).toEqual({ ok: false, reason: 'email_mismatch' });

    expect(
      await verifyBookingContactAssertion(signed, {
        tenantCode: 'pk-alpha',
        now: new Date('2026-12-12T08:15:01.000Z'),
        secretConfig: configV1,
      })
    ).toEqual({ ok: false, reason: 'expired' });
  });

  it('supports markBookingContactAssertionConsumed and clearBookingContactAssertion independently', async () => {
    const configV1 = parseCustomerSessionSecret(SECRET_V1);
    const now = new Date('2026-12-12T08:00:00.000Z');
    const signed = await signBookingContactAssertion(
      {
        tenantCode: 'pk-alpha',
        userId: 'recipient-user-1',
        verifiedEmail: 'recipient@example.vn',
        now,
        secretConfig: configV1,
      },
      configV1
    );

    const verified = await verifyBookingContactAssertion(signed, {
      tenantCode: 'pk-alpha',
      now,
      secretConfig: configV1,
    });
    expect(verified.ok).toBe(true);
    if (!verified.ok) {
      return;
    }

    markBookingContactAssertionConsumed(verified.assertion, now);
    const response = NextResponse.json({ ok: true });
    clearBookingContactAssertion(response, 'pk-alpha');
    expect(
      response.headers
        .getSetCookie()
        .find((item) => item.startsWith(`${getBookingContactCookieName('pk-alpha')}=`))
    ).toContain('Max-Age=0');

    expect(
      await verifyBookingContactAssertion(signed, {
        tenantCode: 'pk-alpha',
        now,
        secretConfig: configV1,
      })
    ).toEqual({ ok: false, reason: 'replayed' });
  });

  it('evicts the oldest consumed assertion once the 10,000-entry bound is exceeded and skips already-expired assertions', async () => {
    const configV1 = parseCustomerSessionSecret(SECRET_V1);
    const now = new Date('2026-12-12T08:00:00.000Z');
    const signedFirst = await signBookingContactAssertion(
      {
        tenantCode: 'pk-alpha',
        userId: 'recipient-user-first',
        verifiedEmail: 'first@example.vn',
        now,
        secretConfig: configV1,
      },
      configV1
    );
    const firstVerified = await verifyBookingContactAssertion(signedFirst, {
      tenantCode: 'pk-alpha',
      now,
      secretConfig: configV1,
    });
    expect(firstVerified.ok).toBe(true);
    if (!firstVerified.ok) {
      return;
    }

    // Already-expired assertions are not cached with ttl: 0.
    markBookingContactAssertionConsumed(
      {
        ...firstVerified.assertion,
        expiresAt: Math.floor(now.getTime() / 1000) - 1,
      },
      now
    );
    expect(
      (
        await verifyBookingContactAssertion(signedFirst, {
          tenantCode: 'pk-alpha',
          now,
          secretConfig: configV1,
        })
      ).ok
    ).toBe(true);

    // Fill the 10,000-entry cache starting with firstVerified.assertion.
    markBookingContactAssertionConsumed(firstVerified.assertion, now);
    for (let i = 1; i < 10_000; i += 1) {
      markBookingContactAssertionConsumed(
        {
          ...firstVerified.assertion,
          jti: `jti-fill-${i}`,
        },
        now
      );
    }

    // Still replayed while within the 10,000-entry bound.
    expect(
      await verifyBookingContactAssertion(signedFirst, {
        tenantCode: 'pk-alpha',
        now: new Date(now.getTime() + 1_000),
        secretConfig: configV1,
      })
    ).toEqual({ ok: false, reason: 'replayed' });

    // Re-insert cleanly without touching signedFirst, then overflow by 1 to verify LRU eviction.
    resetConsumedBookingContactStore();
    markBookingContactAssertionConsumed(firstVerified.assertion, now);
    for (let i = 1; i <= 10_000; i += 1) {
      markBookingContactAssertionConsumed(
        {
          ...firstVerified.assertion,
          jti: `jti-overflow-${i}`,
        },
        now
      );
    }

    expect(
      (
        await verifyBookingContactAssertion(signedFirst, {
          tenantCode: 'pk-alpha',
          now: new Date(now.getTime() + 1_000),
          secretConfig: configV1,
        })
      ).ok
    ).toBe(true);
  });

  it('issues and clears partitioned SameSite=None Secure cookies for cross-site iframe contexts and falls back to header token', async () => {
    const configV1 = parseCustomerSessionSecret(SECRET_V1);
    const issuedAt = new Date('2026-12-12T08:00:00.000Z');
    const response = NextResponse.json({ ok: true });

    const assertion = await issueBookingContactAssertion(
      response,
      {
        tenantCode: 'pk-alpha',
        userId: 'recipient-iframe-1',
        verifiedEmail: 'recipient@example.vn',
        now: issuedAt,
        secretConfig: configV1,
      },
      { crossSite: true }
    );

    const alphaCookieName = getBookingContactCookieName('pk-alpha');
    const cookieHeader = response.headers
      .getSetCookie()
      .find((item) => item.startsWith(`${alphaCookieName}=`));
    expect(cookieHeader).toBeDefined();
    expect(cookieHeader).toContain('HttpOnly');
    expect(cookieHeader).toContain('SameSite=none');
    expect(cookieHeader).toContain('Secure');
    expect(cookieHeader).toContain('Partitioned');
    expect(cookieHeader).toContain('Path=/');
    expect(cookieHeader).toContain(`Max-Age=${BOOKING_CONTACT_TTL_SECONDS}`);

    // Header fallback when third-party cookie is absent/blocked
    mockCookieGet.mockReturnValue(undefined);
    const rawToken = extractCookieValue(cookieHeader ?? '');
    const fallbackRequest = new Request(
      'https://app.nextturn.vn/api/public/pk-alpha/appointments',
      {
        method: 'POST',
        headers: {
          'sec-fetch-site': 'cross-site',
          [BOOKING_CONTACT_HEADER_NAME]: rawToken,
        },
      }
    );
    expect(isCrossSiteBookingContactRequest(fallbackRequest)).toBe(true);
    expect(
      isCrossSiteBookingContactRequest(
        new Request('https://app.nextturn.vn/api/public/pk-alpha/appointments', {
          method: 'POST',
          headers: { 'sec-fetch-site': 'same-origin' },
        })
      )
    ).toBe(false);

    const verified = await getServerBookingContactAssertion({
      tenantCode: 'pk-alpha',
      expectedEmail: 'recipient@example.vn',
      now: new Date('2026-12-12T08:05:00.000Z'),
      secretConfig: configV1,
      request: fallbackRequest,
    });
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(verified.assertion.jti).toBe(assertion.jti);
    }

    // Clear uses matching Partitioned SameSite=None Secure attributes
    const clearResponse = NextResponse.json({ ok: true });
    clearBookingContactAssertion(clearResponse, 'pk-alpha', { crossSite: true });
    const clearedHeader = clearResponse.headers
      .getSetCookie()
      .find((item) => item.startsWith(`${alphaCookieName}=`));
    expect(clearedHeader).toContain('Max-Age=0');
    expect(clearedHeader).toContain('SameSite=none');
    expect(clearedHeader).toContain('Secure');
    expect(clearedHeader).toContain('Partitioned');
  });
});
