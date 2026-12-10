const BACKEND_TIMESTAMP_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?Z?$/;

export interface FormatBackendTimestampOptions extends Intl.DateTimeFormatOptions {
  locale?: string;
}

/**
 * Parses a backend timestamp as UTC wall-clock time.
 *
 * The backend emits offset-naive `LocalDateTime` values in three wire shapes plus `Instant`
 * values ending in `Z`. All of them represent UTC wall-clock time for display purposes.
 */
export function parseBackendTimestamp(value: string): Date | null {
  const match = BACKEND_TIMESTAMP_PATTERN.exec(value);
  if (!match) {
    return null;
  }

  const [, rawYear, rawMonth, rawDay, rawHour, rawMinute, rawSecond, rawFraction] = match;
  const year = Number(rawYear);
  const month = Number(rawMonth);
  const day = Number(rawDay);
  const hour = Number(rawHour);
  const minute = Number(rawMinute);
  const second = Number(rawSecond);

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return null;
  }

  const milliseconds = rawFraction ? Number(rawFraction.padEnd(3, '0').slice(0, 3)) : 0;
  const parsed = new Date(0);
  parsed.setUTCFullYear(year, month - 1, day);
  parsed.setUTCHours(hour, minute, second, milliseconds);

  const isSameWallClock =
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day &&
    parsed.getUTCHours() === hour &&
    parsed.getUTCMinutes() === minute &&
    parsed.getUTCSeconds() === second;

  return isSameWallClock ? parsed : null;
}

/**
 * Formats a backend timestamp in the runtime browser timezone by default.
 *
 * Callers may override the locale and pass any `Intl.DateTimeFormat` options, including
 * `timeZone`. Without explicit formatting options the value renders as a short date with
 * medium time.
 */
export function formatBackendTimestamp(
  value: string,
  options: FormatBackendTimestampOptions = {}
): string | null {
  const parsed = parseBackendTimestamp(value);
  if (!parsed) {
    return null;
  }

  const { locale = 'vi-VN', ...formatOptions } = options;
  const resolvedOptions =
    Object.keys(formatOptions).length > 0
      ? formatOptions
      : ({ dateStyle: 'short', timeStyle: 'medium' } satisfies Intl.DateTimeFormatOptions);

  return new Intl.DateTimeFormat(locale, resolvedOptions).format(parsed);
}
