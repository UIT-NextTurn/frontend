import { render, waitFor } from '@testing-library/react';
import { useQueryStates } from 'nuqs';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';

import {
  NUQS_OPTIONS,
  SEARCH_DEBOUNCE_LIMIT,
  SEARCH_DEBOUNCE_MS,
  parseAsIsoDateString,
  parseAsPage,
  parseAsPageSize,
  parseAsSortDirection,
  parseAsTrimmedString,
  useCanonicalizeQueryState,
} from './admin-parsers';

const harnessParsers = {
  page: parseAsPage,
  size: parseAsPageSize,
  keyword: parseAsTrimmedString.withDefault(''),
  fromDate: parseAsIsoDateString,
  dir: parseAsSortDirection.withDefault('asc'),
};

function CanonicalizeHarness() {
  const [state, setState] = useQueryStates(harnessParsers, NUQS_OPTIONS);
  useCanonicalizeQueryState(harnessParsers, state, setState);
  return <output data-testid="state">{JSON.stringify(state)}</output>;
}

describe('admin nuqs parsers', () => {
  it('exports shared NUQS_OPTIONS and 300ms debounce limit', () => {
    expect(NUQS_OPTIONS).toEqual({
      history: 'replace',
      shallow: true,
      clearOnDefault: true,
    });
    expect(SEARCH_DEBOUNCE_MS).toBe(300);
    expect(SEARCH_DEBOUNCE_LIMIT).toEqual({ method: 'debounce', timeMs: 300 });
  });

  it('parses and serializes positive 1-based page numbers', () => {
    expect(parseAsPage.parse('1')).toBe(1);
    expect(parseAsPage.parse('3')).toBe(3);
    expect(parseAsPage.parse('2.9')).toBe(2);
    expect(parseAsPage.parse('0')).toBe(1);
    expect(parseAsPage.parse('-4')).toBe(1);
    expect(parseAsPage.parse('abc')).toBeNull();
    expect(parseAsPage.parse('   ')).toBeNull();
    expect(parseAsPage.serialize(3)).toBe('3');
    expect(parseAsPage.serialize(0)).toBe('1');
  });

  it('parses and clamps allowlisted page sizes', () => {
    expect(parseAsPageSize.parse('20')).toBe(20);
    expect(parseAsPageSize.parse('50')).toBe(50);
    expect(parseAsPageSize.parse('100')).toBe(100);
    expect(parseAsPageSize.parse('999')).toBe(100);
    expect(parseAsPageSize.parse('25')).toBe(20);
    expect(parseAsPageSize.parse('abc')).toBe(20);
    expect(parseAsPageSize.serialize(50)).toBe('50');
  });

  it('trims optional strings and treats whitespace-only strings as null', () => {
    expect(parseAsTrimmedString.parse('  svc-1  ')).toBe('svc-1');
    expect(parseAsTrimmedString.parse('   ')).toBeNull();
    expect(parseAsTrimmedString.parse('')).toBeNull();
    expect(parseAsTrimmedString.serialize('  svc-1  ')).toBe('svc-1');
    expect(parseAsTrimmedString.eq('  svc-1 ', 'svc-1')).toBe(true);
    expect(parseAsTrimmedString.eq('svc-1', 'svc-2')).toBe(false);
  });

  it('validates YYYY-MM-DD calendar ISO dates', () => {
    expect(parseAsIsoDateString.parse(' 2026-12-01 ')).toBe('2026-12-01');
    expect(parseAsIsoDateString.parse('2026-02-30')).toBeNull();
    expect(parseAsIsoDateString.parse('2026-13-01')).toBeNull();
    expect(parseAsIsoDateString.parse('not-a-date')).toBeNull();
    expect(parseAsIsoDateString.serialize('2026-12-01')).toBe('2026-12-01');
  });

  it('parses sort directions strictly', () => {
    expect(parseAsSortDirection.parse('asc')).toBe('asc');
    expect(parseAsSortDirection.parse('desc')).toBe('desc');
    expect(parseAsSortDirection.parse('up')).toBeNull();
  });

  it('scrubs malformed and explicit-default params without firing on clean URLs', async () => {
    const cleanOnUrlUpdate = jest.fn();
    render(
      <NuqsTestingAdapter
        hasMemory
        searchParams="?page=2&size=50&keyword=abc&fromDate=2026-12-01&dir=desc"
        onUrlUpdate={cleanOnUrlUpdate}
      >
        <CanonicalizeHarness />
      </NuqsTestingAdapter>
    );

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(cleanOnUrlUpdate).not.toHaveBeenCalled();

    const dirtyOnUrlUpdate = jest.fn();
    render(
      <NuqsTestingAdapter
        hasMemory
        searchParams="?page=0&size=999&keyword=%20hello%20&fromDate=2026-02-30&dir=up"
        onUrlUpdate={dirtyOnUrlUpdate}
      >
        <CanonicalizeHarness />
      </NuqsTestingAdapter>
    );

    await waitFor(() => {
      expect(dirtyOnUrlUpdate).toHaveBeenCalled();
    });
    const finalParams = dirtyOnUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
    expect(finalParams.get('page')).toBeNull();
    expect(finalParams.get('size')).toBe('100');
    expect(finalParams.get('keyword')).toBe('hello');
    expect(finalParams.get('fromDate')).toBeNull();
    expect(finalParams.get('dir')).toBeNull();
  });
});
