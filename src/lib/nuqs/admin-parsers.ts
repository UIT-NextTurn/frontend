'use client';

import {
  createParser,
  debounce,
  parseAsStringLiteral,
  type SetValues,
  type UseQueryStatesKeysMap,
  type Values,
} from 'nuqs';
import { useEffect } from 'react';

import { NUQS_OPTIONS } from '@/features/tenant-admin/shared/tenant-admin-helpers';
import { DEFAULT_PAGE_SIZE, normalizePageSize, type PageSize } from '@/lib/bff/pagination';
import type { SortDirection } from '@/lib/bff/sort';

export { NUQS_OPTIONS };

export const SEARCH_DEBOUNCE_MS = 300;
export const SEARCH_DEBOUNCE_LIMIT = debounce(SEARCH_DEBOUNCE_MS);

export const SORT_DIRECTIONS = ['asc', 'desc'] as const satisfies readonly SortDirection[];

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Parses a positive 1-based page number, truncating decimals and clamping
 * non-positive values to `1` while rejecting non-numeric strings.
 */
export const parseAsPage = createParser<number>({
  parse: (value) => {
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }
    const numeric = Number(trimmed);
    if (!Number.isFinite(numeric)) {
      return null;
    }
    return Math.max(1, Math.trunc(numeric));
  },
  serialize: (value) => String(Math.max(1, Math.trunc(value))),
}).withDefault(1);

/**
 * Parses an allowlisted admin table page size (`20 | 50 | 100`), clamping
 * values above `100` to `100` and falling back to `20` for invalid values.
 */
export const parseAsPageSize = createParser<PageSize>({
  parse: (value) => normalizePageSize(value),
  serialize: (value) => String(value),
}).withDefault(DEFAULT_PAGE_SIZE);

/**
 * Parses an optional text query parameter, trimming leading/trailing whitespace
 * and treating blank values as absent (`null`).
 */
export const parseAsTrimmedString = createParser<string>({
  parse: (value) => {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  },
  serialize: (value) => value.trim(),
  eq: (left, right) => left.trim() === right.trim(),
});

/**
 * Parses a valid calendar `YYYY-MM-DD` ISO date string, rejecting malformed or
 * impossible calendar dates such as `2026-02-30`.
 */
export const parseAsIsoDateString = createParser<string>({
  parse: (value) => {
    const trimmed = value.trim();
    if (!ISO_DATE_PATTERN.test(trimmed)) {
      return null;
    }
    const [year, month, day] = trimmed.split('-').map(Number);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    return parsed.getUTCFullYear() === year &&
      parsed.getUTCMonth() === month - 1 &&
      parsed.getUTCDate() === day
      ? trimmed
      : null;
  },
  serialize: (value) => value,
});

/**
 * Parses a table sort direction (`'asc' | 'desc'`).
 */
export const parseAsSortDirection = parseAsStringLiteral(SORT_DIRECTIONS);

/**
 * Scrubs malformed, untrimmed, or explicit-default query parameters from the
 * address bar without emitting a URL update when the URL is already canonical.
 *
 * Uses `setState({})` to read the active `nuqs` adapter's `URLSearchParams`
 * snapshot (working identically under Next.js and `NuqsTestingAdapter`) without
 * triggering `updateUrl`.
 */
export function useCanonicalizeQueryState<TParsers extends UseQueryStatesKeysMap>(
  parsers: TParsers,
  canonicalState: Values<TParsers>,
  setState: SetValues<TParsers>
): void {
  useEffect(() => {
    let cancelled = false;
    void setState({}).then((currentSearchParams) => {
      if (cancelled) {
        return;
      }
      const patch: Partial<Values<TParsers>> = {};
      let hasDiff = false;
      for (const key of Object.keys(parsers) as Array<keyof TParsers & string>) {
        const parser = parsers[key];
        const raw = currentSearchParams.get(key);
        const value = canonicalState[key];
        const defaultValue = 'defaultValue' in parser ? parser.defaultValue : undefined;
        const isDefault =
          value === null ||
          (defaultValue !== undefined &&
            (parser.eq
              ? parser.eq(value as never, defaultValue as never)
              : value === defaultValue));
        const serialized =
          isDefault || value === null
            ? null
            : parser.serialize
              ? parser.serialize(value as never)
              : String(value);
        const canonical = Array.isArray(serialized) ? (serialized[0] ?? null) : serialized;
        if (raw !== canonical) {
          patch[key] = value;
          hasDiff = true;
        }
      }
      if (hasDiff) {
        void setState(patch);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [parsers, canonicalState, setState]);
}
