/** @jest-environment node */

import {
  DEFAULT_TENANT_TIMEZONE,
  computeServerClockOffsetMs,
  normalizeServerTimeFromDateHeader,
  parseServerTimeUtc,
  resolveServerAdjustedNowMs,
  resolveValidTimeZone,
  toTenantWorkDate,
} from './server-clock';

describe('server clock utilities', () => {
  it('parses RFC 1123 Date headers and all backend UTC shapes', () => {
    expect(parseServerTimeUtc('Sun, 20 Dec 2026 10:00:00 GMT')?.toISOString()).toBe(
      '2026-12-20T10:00:00.000Z'
    );
    expect(parseServerTimeUtc('2026-12-05T07:33:16.224845962')?.toISOString()).toBe(
      '2026-12-05T07:33:16.224Z'
    );
    expect(parseServerTimeUtc('2026-12-05T04:56:46')?.toISOString()).toBe(
      '2026-12-05T04:56:46.000Z'
    );
    expect(parseServerTimeUtc('2026-12-05 11:57:10')?.toISOString()).toBe(
      '2026-12-05T11:57:10.000Z'
    );
    expect(parseServerTimeUtc('2026-12-05T07:33:16.224Z')?.toISOString()).toBe(
      '2026-12-05T07:33:16.224Z'
    );
  });

  it('returns null for missing, blank, or unparseable server time values', () => {
    expect(parseServerTimeUtc(null)).toBeNull();
    expect(parseServerTimeUtc(undefined)).toBeNull();
    expect(parseServerTimeUtc('   ')).toBeNull();
    expect(parseServerTimeUtc('not-a-time')).toBeNull();
  });

  it('normalizes the upstream Date header into an ISO serverTimeUtc string', () => {
    expect(normalizeServerTimeFromDateHeader('Sun, 20 Dec 2026 10:00:00 GMT')).toBe(
      '2026-12-20T10:00:00.000Z'
    );
    expect(normalizeServerTimeFromDateHeader(null)).toBeNull();
    expect(normalizeServerTimeFromDateHeader('bogus')).toBeNull();
  });

  it('computes serverClockOffsetMs as serverNow minus clientNow', () => {
    const clientNow = Date.parse('2026-12-20T09:59:55.000Z');
    expect(computeServerClockOffsetMs('2026-12-20T10:00:00Z', clientNow)).toBe(5_000);
    expect(computeServerClockOffsetMs('2026-12-20T09:59:50Z', clientNow)).toBe(-5_000);
    expect(computeServerClockOffsetMs(null, clientNow)).toBeNull();
  });

  it('applies the offset to the client clock and falls back to the raw client clock', () => {
    const clientNow = 1_000_000;
    expect(resolveServerAdjustedNowMs(5_000, clientNow)).toBe(1_005_000);
    expect(resolveServerAdjustedNowMs(-2_500, clientNow)).toBe(997_500);
    expect(resolveServerAdjustedNowMs(null, clientNow)).toBe(clientNow);
  });

  it('defaults to UTC and formats workDate across UTC, America/Los_Angeles, and Asia/Ho_Chi_Minh', () => {
    expect(DEFAULT_TENANT_TIMEZONE).toBe('UTC');
    expect(toTenantWorkDate(Date.parse('2026-12-24T18:36:00Z'))).toBe('2026-12-24');
    expect(toTenantWorkDate(Date.parse('2026-12-24T23:59:59Z'))).toBe('2026-12-24');
    expect(toTenantWorkDate(Date.parse('2026-12-25T00:00:00Z'))).toBe('2026-12-25');

    // Positive-offset Tenant (Asia/Ho_Chi_Minh, UTC+7)
    expect(toTenantWorkDate(Date.parse('2026-12-24T16:59:59Z'), 'Asia/Ho_Chi_Minh')).toBe(
      '2026-12-24'
    );
    expect(toTenantWorkDate(Date.parse('2026-12-24T17:00:00Z'), 'Asia/Ho_Chi_Minh')).toBe(
      '2026-12-25'
    );
    expect(toTenantWorkDate(Date.parse('2026-11-30T17:00:00Z'), 'Asia/Ho_Chi_Minh')).toBe(
      '2026-12-01'
    );
    expect(toTenantWorkDate(Date.parse('2026-12-31T23:59:59Z'), 'Asia/Ho_Chi_Minh')).toBe(
      '2027-01-01'
    );

    // Negative-offset Tenant (America/Los_Angeles, UTC-8 in December)
    expect(toTenantWorkDate(Date.parse('2026-12-25T07:59:59Z'), 'America/Los_Angeles')).toBe(
      '2026-12-24'
    );
    expect(toTenantWorkDate(Date.parse('2026-12-25T08:00:00Z'), 'America/Los_Angeles')).toBe(
      '2026-12-25'
    );
  });

  it('falls back to UTC when Intl.DateTimeFormat rejects an invalid timezone string', () => {
    const sampleMs = Date.parse('2026-12-24T18:36:00Z');
    expect(resolveValidTimeZone('Asia/Ho_Chi_Minh')).toBe('Asia/Ho_Chi_Minh');
    expect(resolveValidTimeZone('America/Los_Angeles')).toBe('America/Los_Angeles');
    expect(resolveValidTimeZone('')).toBe('UTC');
    expect(resolveValidTimeZone(null)).toBe('UTC');
    expect(resolveValidTimeZone('Invalid/Timezone')).toBe('UTC');
    expect(toTenantWorkDate(sampleMs, 'Invalid/Timezone')).toBe('2026-12-24');
  });
});
