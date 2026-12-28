import { tz } from '@date-fns/tz';
import { isValid, parse } from 'date-fns';

const BACKEND_TIMESTAMP_PATTERN = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?Z?$/;
const UTC = tz('UTC');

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

  const [, datePart, timePart, rawFraction] = match;
  const milliseconds = rawFraction ? rawFraction.padEnd(3, '0').slice(0, 3) : '000';
  const parsed = parse(
    `${datePart} ${timePart}.${milliseconds}`,
    'yyyy-MM-dd HH:mm:ss.SSS',
    new Date(0),
    { in: UTC }
  );

  return isValid(parsed) ? new Date(parsed.getTime()) : null;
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
