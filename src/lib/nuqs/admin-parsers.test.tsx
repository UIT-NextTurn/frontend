import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useQueryStates } from 'nuqs';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { useCallback } from 'react';

import {
  NUQS_OPTIONS,
  SEARCH_DEBOUNCE_MS,
  parseAsIsoDateString,
  parseAsPage,
  parseAsPageSize,
  parseAsSortDirection,
  parseAsTrimmedString,
  useCanonicalizeQueryState,
  useDebouncedSearchParam,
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
  it('exports shared NUQS_OPTIONS and 300ms debounce delay', () => {
    expect(NUQS_OPTIONS).toEqual({
      history: 'replace',
      shallow: true,
      clearOnDefault: true,
    });
    expect(SEARCH_DEBOUNCE_MS).toBe(300);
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

function DebouncedSearchHarness() {
  const [state, setState] = useQueryStates(harnessParsers, NUQS_OPTIONS);
  useCanonicalizeQueryState(harnessParsers, state, setState);

  const commitKeyword = useCallback(
    (nextKeyword: string | null) => {
      void setState({ keyword: nextKeyword, page: 1 });
    },
    [setState]
  );

  const { value, onChange, reset } = useDebouncedSearchParam(state.keyword, commitKeyword);

  return (
    <div>
      <input
        aria-label="search-keyword"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <output data-testid="committed-keyword">{state.keyword}</output>
      <output data-testid="committed-page">{state.page}</output>
      <button
        type="button"
        onClick={() => {
          reset();
          void setState({ keyword: null, page: 1 });
        }}
      >
        reset
      </button>
    </div>
  );
}

describe('useDebouncedSearchParam', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('debounces typing by 300ms, trims whitespace, and resets page to 1', async () => {
    jest.useFakeTimers();
    const onUrlUpdate = jest.fn();

    render(
      <NuqsTestingAdapter hasMemory searchParams="?page=3" onUrlUpdate={onUrlUpdate}>
        <DebouncedSearchHarness />
      </NuqsTestingAdapter>
    );

    const input = screen.getByLabelText('search-keyword');
    fireEvent.change(input, { target: { value: '  cardio  ' } });

    expect(input).toHaveValue('  cardio  ');
    expect(screen.getByTestId('committed-keyword')).toHaveTextContent('');
    expect(onUrlUpdate).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(299);
    });
    expect(onUrlUpdate).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(1);
    });

    await waitFor(() => {
      expect(screen.getByTestId('committed-keyword')).toHaveTextContent('cardio');
      expect(onUrlUpdate).toHaveBeenCalled();
    });
    expect(screen.getByTestId('committed-page')).toHaveTextContent('1');
    expect(input).toHaveValue('cardio');
    const lastParams = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
    expect(lastParams.get('keyword')).toBe('cardio');
    expect(lastParams.get('page')).toBeNull();
  });

  it('syncs draft on external URL clearing and replacement without reverting', async () => {
    const onUrlUpdate = jest.fn();

    const { rerender } = render(
      <NuqsTestingAdapter hasMemory searchParams="?keyword=cardio" onUrlUpdate={onUrlUpdate}>
        <DebouncedSearchHarness />
      </NuqsTestingAdapter>
    );

    const input = screen.getByLabelText('search-keyword');
    expect(input).toHaveValue('cardio');
    expect(screen.getByTestId('committed-keyword')).toHaveTextContent('cardio');

    rerender(
      <NuqsTestingAdapter hasMemory searchParams="" onUrlUpdate={onUrlUpdate}>
        <DebouncedSearchHarness />
      </NuqsTestingAdapter>
    );

    await waitFor(() => {
      expect(input).toHaveValue('');
      expect(screen.getByTestId('committed-keyword')).toHaveTextContent('');
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(onUrlUpdate).not.toHaveBeenCalled();

    rerender(
      <NuqsTestingAdapter hasMemory searchParams="?keyword=dental" onUrlUpdate={onUrlUpdate}>
        <DebouncedSearchHarness />
      </NuqsTestingAdapter>
    );

    await waitFor(() => {
      expect(input).toHaveValue('dental');
      expect(screen.getByTestId('committed-keyword')).toHaveTextContent('dental');
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(onUrlUpdate).not.toHaveBeenCalled();
  });

  it('cancels pending debounce timer when reset() is called mid-debounce', async () => {
    jest.useFakeTimers();
    const onUrlUpdate = jest.fn();

    render(
      <NuqsTestingAdapter hasMemory searchParams="?keyword=cardio" onUrlUpdate={onUrlUpdate}>
        <DebouncedSearchHarness />
      </NuqsTestingAdapter>
    );

    const input = screen.getByLabelText('search-keyword');

    fireEvent.change(input, { target: { value: 'pending-reset' } });
    expect(input).toHaveValue('pending-reset');
    await act(async () => {
      jest.advanceTimersByTime(150);
    });
    fireEvent.click(screen.getByRole('button', { name: 'reset' }));
    expect(input).toHaveValue('');

    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    await waitFor(() => {
      expect(onUrlUpdate).toHaveBeenCalled();
    });
    expect(screen.getByTestId('committed-keyword')).toHaveTextContent('');
    expect(onUrlUpdate.mock.calls.at(-1)?.[0].queryString).toBe('');
  });

  it('cancels pending debounce timer on external navigation and unmount without restoring stale draft', async () => {
    jest.useFakeTimers();
    const onUrlUpdate = jest.fn();

    const { rerender, unmount } = render(
      <NuqsTestingAdapter hasMemory searchParams="?keyword=cardio" onUrlUpdate={onUrlUpdate}>
        <DebouncedSearchHarness />
      </NuqsTestingAdapter>
    );

    const input = screen.getByLabelText('search-keyword');
    expect(input).toHaveValue('cardio');

    fireEvent.change(input, { target: { value: 'pending-nav' } });
    await act(async () => {
      jest.advanceTimersByTime(150);
    });

    rerender(
      <NuqsTestingAdapter hasMemory searchParams="?keyword=dental" onUrlUpdate={onUrlUpdate}>
        <DebouncedSearchHarness />
      </NuqsTestingAdapter>
    );
    expect(input).toHaveValue('dental');

    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(screen.getByTestId('committed-keyword')).toHaveTextContent('dental');
    expect(onUrlUpdate).not.toHaveBeenCalled();

    // Navigating back to ?keyword=cardio shows 'cardio', not stale 'pending-nav'.
    rerender(
      <NuqsTestingAdapter hasMemory searchParams="?keyword=cardio" onUrlUpdate={onUrlUpdate}>
        <DebouncedSearchHarness />
      </NuqsTestingAdapter>
    );
    expect(input).toHaveValue('cardio');

    // Unmount mid-debounce cancels pending timer.
    fireEvent.change(input, { target: { value: 'pending-unmount' } });
    unmount();
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    expect(onUrlUpdate).not.toHaveBeenCalled();
  });
});
