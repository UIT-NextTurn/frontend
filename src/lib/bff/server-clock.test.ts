/** @jest-environment node */

import {
  computeServerClockOffsetMs,
  normalizeServerTimeFromDateHeader,
  parseServerTimeUtc,
  resolveServerAdjustedNowMs,
  toUtcWorkDate,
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

  it('formats the shared UTC workDate', () => {
    expect(toUtcWorkDate(Date.parse('2026-12-20T23:59:59Z'))).toBe('2026-12-20');
    expect(toUtcWorkDate(Date.parse('2026-12-21T00:00:00Z'))).toBe('2026-12-21');
  });
});
