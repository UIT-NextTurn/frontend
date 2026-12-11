import { formatBackendTimestamp, parseBackendTimestamp } from './timestamp';

describe('parseBackendTimestamp', () => {
  it('parses all three offset-naive backend shapes as UTC wall-clock', () => {
    expect(parseBackendTimestamp('2026-12-05T07:33:16.224845962')?.toISOString()).toBe(
      '2026-12-05T07:33:16.224Z'
    );
    expect(parseBackendTimestamp('2026-12-05T04:56:46')?.toISOString()).toBe(
      '2026-12-05T04:56:46.000Z'
    );
    expect(parseBackendTimestamp('2026-12-05 11:57:10')?.toISOString()).toBe(
      '2026-12-05T11:57:10.000Z'
    );
  });

  it('parses Z instants to the same instant as the naive UTC wall-clock', () => {
    const naive = parseBackendTimestamp('2026-12-05T07:33:16.224845962');
    const zulu = parseBackendTimestamp('2026-12-05T07:33:16.224845962Z');

    expect(zulu?.toISOString()).toBe(naive?.toISOString());
    expect(parseBackendTimestamp('2026-12-05T07:33:16Z')?.toISOString()).toBe(
      '2026-12-05T07:33:16.000Z'
    );
  });

  it.each([
    '',
    '2026-12-05',
    '05/12/2026 07:33:16',
    '2026-13-05T07:33:16',
    '2026-02-31T07:33:16',
    '2026-12-05T24:00:00',
    'not-a-timestamp',
    '2026-12-05T07:33:16.1234567890',
    '2026-12-05T07:33:16+07:00',
  ])('returns null for invalid timestamp %p', (value) => {
    expect(parseBackendTimestamp(value)).toBeNull();
  });
});

describe('formatBackendTimestamp', () => {
  it('renders the parsed instant in the requested browser timezone', () => {
    expect(
      formatBackendTimestamp('2026-12-05T07:33:16.224845962', {
        locale: 'en-GB',
        timeZone: 'Asia/Ho_Chi_Minh',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      })
    ).toBe('14:33:16');

    expect(
      formatBackendTimestamp('2026-12-05T07:33:16.224845962', {
        locale: 'en-GB',
        timeZone: 'UTC',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      })
    ).toBe('07:33:16');
  });

  it('crosses the local date boundary when a UTC instant is late in the day', () => {
    expect(
      formatBackendTimestamp('2026-12-31T20:00:00', {
        locale: 'en-CA',
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      })
    ).toBe('2027-01-01');
  });

  it('returns null for an unparseable timestamp', () => {
    expect(formatBackendTimestamp('not-a-timestamp')).toBeNull();
  });
});
