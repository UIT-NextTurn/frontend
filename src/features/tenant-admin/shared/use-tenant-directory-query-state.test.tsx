import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { parseAsStringLiteral } from 'nuqs';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';

import type { PageSize } from '@/lib/bff/pagination';
import { SERVICE_SORT_CONFIG } from '@/lib/bff/sort';

import {
  type DirectorySortConfig,
  useTenantDirectoryQueryState,
} from './use-tenant-directory-query-state';

const TEST_STATUS_FILTER = ['ACTIVE', 'INACTIVE'] as const;
type TestSortField =
  'serviceCode' | 'serviceName' | 'standardDuration' | 'price' | 'status' | 'createdAt';

const TEST_SORT_CONFIG = SERVICE_SORT_CONFIG as DirectorySortConfig<TestSortField>;
const TEST_FILTER_PARSERS = {
  status: parseAsStringLiteral(TEST_STATUS_FILTER),
};

interface HarnessProps {
  clampedResult?: { clamped: boolean; page: number };
}

function DirectoryQueryHarness({ clampedResult }: HarnessProps) {
  const {
    urlState,
    setUrlState,
    keywordInput,
    queryParams,
    hasActiveFilters,
    handleKeywordChange,
    handleResetFilters,
    handleSortToggle,
    getSortDirection,
    handlePageChange,
    handleSizeChange,
    syncClampedPage,
  } = useTenantDirectoryQueryState({
    filterParsers: TEST_FILTER_PARSERS,
    sortConfig: TEST_SORT_CONFIG,
  });

  return (
    <div>
      <input
        aria-label="keyword"
        value={keywordInput}
        onChange={(event) => handleKeywordChange(event.target.value)}
      />
      <output data-testid="query-params">{queryParams}</output>
      <output data-testid="url-keyword">{urlState.keyword}</output>
      <output data-testid="has-active-filters">{String(hasActiveFilters)}</output>
      <output data-testid="sort-dir-code">{getSortDirection('serviceCode')}</output>
      <output data-testid="sort-dir-name">{getSortDirection('serviceName')}</output>
      <output data-testid="page">{urlState.page}</output>
      <output data-testid="size">{urlState.size}</output>
      <output data-testid="status">{urlState.status ?? ''}</output>

      <button type="button" onClick={() => handleSortToggle('serviceCode')}>
        sort-code
      </button>
      <button type="button" onClick={() => handleSortToggle('serviceName')}>
        sort-name
      </button>
      <button type="button" onClick={() => handlePageChange(3)}>
        page-3
      </button>
      <button type="button" onClick={() => handlePageChange(1)}>
        page-1
      </button>
      <button type="button" onClick={() => handleSizeChange(50 as PageSize)}>
        size-50
      </button>
      <button type="button" onClick={() => handleSizeChange(20 as PageSize)}>
        size-20
      </button>
      <button type="button" onClick={() => void setUrlState({ status: 'ACTIVE', page: 1 })}>
        filter-active
      </button>
      <button type="button" onClick={handleResetFilters}>
        reset-filters
      </button>
      <button type="button" onClick={() => syncClampedPage(clampedResult)}>
        sync-clamped
      </button>
    </div>
  );
}

describe('useTenantDirectoryQueryState', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('builds default queryParams and reports no active filters on clean URLs', async () => {
    const onUrlUpdate = jest.fn();
    render(
      <NuqsTestingAdapter hasMemory searchParams="" onUrlUpdate={onUrlUpdate}>
        <DirectoryQueryHarness />
      </NuqsTestingAdapter>
    );

    expect(screen.getByTestId('query-params')).toHaveTextContent(
      'page=1&size=20&sort=serviceCode&dir=asc'
    );
    expect(screen.getByTestId('has-active-filters')).toHaveTextContent('false');
    expect(screen.getByTestId('sort-dir-code')).toHaveTextContent('asc');
    expect(screen.getByTestId('sort-dir-name')).toHaveTextContent('none');

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(onUrlUpdate).not.toHaveBeenCalled();
  });

  it('silently normalizes invalid page, size, sort, and dir params with history replace', async () => {
    const onUrlUpdate = jest.fn();
    render(
      <NuqsTestingAdapter
        hasMemory
        searchParams="?page=abc&size=999&sort=invalid&dir=up&status=ACTIVE"
        onUrlUpdate={onUrlUpdate}
      >
        <DirectoryQueryHarness />
      </NuqsTestingAdapter>
    );

    expect(screen.getByTestId('query-params')).toHaveTextContent(
      'page=1&size=100&sort=serviceCode&dir=asc&status=ACTIVE'
    );
    expect(screen.getByTestId('has-active-filters')).toHaveTextContent('true');

    await waitFor(() => {
      expect(onUrlUpdate).toHaveBeenCalled();
    });
    const lastUpdate = onUrlUpdate.mock.calls.at(-1)?.[0] as {
      queryString: string;
      options: { history: string; shallow: boolean };
    };
    expect(lastUpdate.queryString).toBe('?size=100&status=ACTIVE');
    expect(lastUpdate.options).toEqual(
      expect.objectContaining({ history: 'replace', shallow: true })
    );
  });

  it('debounces keyword updates by 300ms, trims whitespace, omits blank values, and resets page to 1', async () => {
    jest.useFakeTimers();
    const onUrlUpdate = jest.fn();
    render(
      <NuqsTestingAdapter hasMemory searchParams="?page=3" onUrlUpdate={onUrlUpdate}>
        <DirectoryQueryHarness />
      </NuqsTestingAdapter>
    );

    const input = screen.getByLabelText('keyword');
    fireEvent.change(input, { target: { value: '  khám tổng quát  ' } });

    expect(input).toHaveValue('  khám tổng quát  ');
    expect(screen.getByTestId('url-keyword')).toHaveTextContent('');
    expect(onUrlUpdate).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(299);
    });
    expect(onUrlUpdate).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(1);
    });

    await waitFor(() => {
      expect(screen.getByTestId('url-keyword')).toHaveTextContent('khám tổng quát');
      expect(onUrlUpdate).toHaveBeenCalled();
    });
    const lastUpdate = onUrlUpdate.mock.calls.at(-1)?.[0] as { searchParams: URLSearchParams };
    expect(lastUpdate.searchParams.get('keyword')).toBe('khám tổng quát');
    expect(lastUpdate.searchParams.get('page')).toBeNull();
    expect(screen.getByTestId('query-params')).toHaveTextContent(
      'page=1&size=20&sort=serviceCode&dir=asc&keyword=kh%C3%A1m+t%E1%BB%95ng+qu%C3%A1t'
    );

    // Clearing to whitespace omits keyword from URL.
    const callsBeforeClear = onUrlUpdate.mock.calls.length;
    fireEvent.change(input, { target: { value: '   ' } });
    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    await waitFor(() => {
      expect(screen.getByTestId('url-keyword')).toHaveTextContent('');
      expect(onUrlUpdate.mock.calls.length).toBeGreaterThan(callsBeforeClear);
    });
    const clearedUpdate = onUrlUpdate.mock.calls.at(-1)?.[0] as { searchParams: URLSearchParams };
    expect(clearedUpdate.searchParams.get('keyword')).toBeNull();
  });

  it('toggles sort direction, resets page to 1, and clears default sort values from the URL', async () => {
    const onUrlUpdate = jest.fn();
    render(
      <NuqsTestingAdapter hasMemory searchParams="?page=2" onUrlUpdate={onUrlUpdate}>
        <DirectoryQueryHarness />
      </NuqsTestingAdapter>
    );

    // Toggling default sort field flips asc -> desc and resets page to 1 (omitted).
    fireEvent.click(screen.getByRole('button', { name: 'sort-code' }));
    await waitFor(() => {
      expect(screen.getByTestId('sort-dir-code')).toHaveTextContent('desc');
    });
    expect(onUrlUpdate.mock.calls.at(-1)?.[0].queryString).toBe('?dir=desc');

    // Toggling again returns to default serviceCode asc -> URL cleared.
    fireEvent.click(screen.getByRole('button', { name: 'sort-code' }));
    await waitFor(() => {
      expect(screen.getByTestId('sort-dir-code')).toHaveTextContent('asc');
    });
    expect(onUrlUpdate.mock.calls.at(-1)?.[0].queryString).toBe('');

    // Switching to another column starts at asc (dir omitted as default).
    fireEvent.click(screen.getByRole('button', { name: 'sort-name' }));
    await waitFor(() => {
      expect(screen.getByTestId('sort-dir-name')).toHaveTextContent('asc');
      expect(screen.getByTestId('sort-dir-code')).toHaveTextContent('none');
    });
    expect(onUrlUpdate.mock.calls.at(-1)?.[0].queryString).toBe('?sort=serviceName');
  });

  it('updates page and size with default-clearing semantics and resets page on size change', async () => {
    const onUrlUpdate = jest.fn();
    render(
      <NuqsTestingAdapter hasMemory searchParams="" onUrlUpdate={onUrlUpdate}>
        <DirectoryQueryHarness />
      </NuqsTestingAdapter>
    );

    fireEvent.click(screen.getByRole('button', { name: 'page-3' }));
    await waitFor(() => {
      expect(screen.getByTestId('page')).toHaveTextContent('3');
    });
    expect(onUrlUpdate.mock.calls.at(-1)?.[0].queryString).toBe('?page=3');

    fireEvent.click(screen.getByRole('button', { name: 'size-50' }));
    await waitFor(() => {
      expect(screen.getByTestId('size')).toHaveTextContent('50');
      expect(screen.getByTestId('page')).toHaveTextContent('1');
    });
    expect(onUrlUpdate.mock.calls.at(-1)?.[0].queryString).toBe('?size=50');

    fireEvent.click(screen.getByRole('button', { name: 'size-20' }));
    await waitFor(() => {
      expect(screen.getByTestId('size')).toHaveTextContent('20');
    });
    expect(onUrlUpdate.mock.calls.at(-1)?.[0].queryString).toBe('');
  });

  it('clamps out-of-range pages only when result.clamped is true and page differs', async () => {
    const onUrlUpdate = jest.fn();
    const { rerender } = render(
      <NuqsTestingAdapter hasMemory searchParams="?page=5" onUrlUpdate={onUrlUpdate}>
        <DirectoryQueryHarness clampedResult={{ clamped: false, page: 2 }} />
      </NuqsTestingAdapter>
    );

    fireEvent.click(screen.getByRole('button', { name: 'sync-clamped' }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByTestId('page')).toHaveTextContent('5');
    expect(onUrlUpdate).not.toHaveBeenCalled();

    rerender(
      <NuqsTestingAdapter hasMemory searchParams="?page=5" onUrlUpdate={onUrlUpdate}>
        <DirectoryQueryHarness clampedResult={{ clamped: true, page: 2 }} />
      </NuqsTestingAdapter>
    );

    fireEvent.click(screen.getByRole('button', { name: 'sync-clamped' }));
    await waitFor(() => {
      expect(screen.getByTestId('page')).toHaveTextContent('2');
    });
    expect(onUrlUpdate.mock.calls.at(-1)?.[0].queryString).toBe('?page=2');
  });

  it('resets keyword, screen-specific filters, and page via handleResetFilters', async () => {
    const onUrlUpdate = jest.fn();
    render(
      <NuqsTestingAdapter
        hasMemory
        searchParams="?keyword=abc&status=ACTIVE&page=2"
        onUrlUpdate={onUrlUpdate}
      >
        <DirectoryQueryHarness />
      </NuqsTestingAdapter>
    );

    expect(screen.getByTestId('has-active-filters')).toHaveTextContent('true');
    expect(screen.getByTestId('status')).toHaveTextContent('ACTIVE');
    expect(screen.getByTestId('url-keyword')).toHaveTextContent('abc');

    fireEvent.click(screen.getByRole('button', { name: 'reset-filters' }));

    await waitFor(() => {
      expect(screen.getByTestId('has-active-filters')).toHaveTextContent('false');
      expect(screen.getByTestId('url-keyword')).toHaveTextContent('');
      expect(screen.getByTestId('status')).toHaveTextContent('');
      expect(screen.getByTestId('page')).toHaveTextContent('1');
    });
    expect(onUrlUpdate.mock.calls.at(-1)?.[0].queryString).toBe('');
  });

  it('updates input and queryParams without reverting on external URL clearing and replacement', async () => {
    const onUrlUpdate = jest.fn();
    const { rerender } = render(
      <NuqsTestingAdapter hasMemory searchParams="?keyword=cardio" onUrlUpdate={onUrlUpdate}>
        <DirectoryQueryHarness />
      </NuqsTestingAdapter>
    );

    const input = screen.getByLabelText('keyword');
    expect(input).toHaveValue('cardio');
    expect(screen.getByTestId('url-keyword')).toHaveTextContent('cardio');
    expect(screen.getByTestId('query-params')).toHaveTextContent(
      'page=1&size=20&sort=serviceCode&dir=asc&keyword=cardio'
    );

    // External navigation clears URL (e.g. sidebar link or browser Back).
    rerender(
      <NuqsTestingAdapter hasMemory searchParams="" onUrlUpdate={onUrlUpdate}>
        <DirectoryQueryHarness />
      </NuqsTestingAdapter>
    );

    await waitFor(() => {
      expect(input).toHaveValue('');
      expect(screen.getByTestId('url-keyword')).toHaveTextContent('');
      expect(screen.getByTestId('query-params')).toHaveTextContent(
        'page=1&size=20&sort=serviceCode&dir=asc'
      );
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(onUrlUpdate).not.toHaveBeenCalled();

    // External navigation switches to another filtered URL.
    rerender(
      <NuqsTestingAdapter hasMemory searchParams="?keyword=dental" onUrlUpdate={onUrlUpdate}>
        <DirectoryQueryHarness />
      </NuqsTestingAdapter>
    );

    await waitFor(() => {
      expect(input).toHaveValue('dental');
      expect(screen.getByTestId('url-keyword')).toHaveTextContent('dental');
      expect(screen.getByTestId('query-params')).toHaveTextContent(
        'page=1&size=20&sort=serviceCode&dir=asc&keyword=dental'
      );
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(onUrlUpdate).not.toHaveBeenCalled();
  });

  it('cancels pending debounce timer when reset-filters is clicked mid-debounce', async () => {
    jest.useFakeTimers();
    const onUrlUpdate = jest.fn();
    render(
      <NuqsTestingAdapter hasMemory searchParams="?keyword=cardio" onUrlUpdate={onUrlUpdate}>
        <DirectoryQueryHarness />
      </NuqsTestingAdapter>
    );

    const input = screen.getByLabelText('keyword');

    fireEvent.change(input, { target: { value: 'orthopedics' } });
    expect(input).toHaveValue('orthopedics');
    await act(async () => {
      jest.advanceTimersByTime(150);
    });

    fireEvent.click(screen.getByRole('button', { name: 'reset-filters' }));
    expect(input).toHaveValue('');

    await act(async () => {
      jest.advanceTimersByTime(300);
    });
    await waitFor(() => {
      expect(onUrlUpdate).toHaveBeenCalled();
    });
    expect(screen.getByTestId('url-keyword')).toHaveTextContent('');
    expect(onUrlUpdate.mock.calls.at(-1)?.[0].queryString).toBe('');
  });

  it('cancels pending debounce timer when external navigation occurs mid-debounce', async () => {
    jest.useFakeTimers();
    const onUrlUpdate = jest.fn();
    const { rerender } = render(
      <NuqsTestingAdapter hasMemory searchParams="?keyword=cardio" onUrlUpdate={onUrlUpdate}>
        <DirectoryQueryHarness />
      </NuqsTestingAdapter>
    );

    const input = screen.getByLabelText('keyword');
    fireEvent.change(input, { target: { value: 'pediatrics' } });
    await act(async () => {
      jest.advanceTimersByTime(150);
    });

    rerender(
      <NuqsTestingAdapter hasMemory searchParams="?keyword=dental" onUrlUpdate={onUrlUpdate}>
        <DirectoryQueryHarness />
      </NuqsTestingAdapter>
    );

    expect(input).toHaveValue('dental');
    await act(async () => {
      jest.advanceTimersByTime(300);
    });

    expect(screen.getByTestId('url-keyword')).toHaveTextContent('dental');
    expect(screen.getByTestId('query-params')).toHaveTextContent(
      'page=1&size=20&sort=serviceCode&dir=asc&keyword=dental'
    );
    expect(onUrlUpdate).not.toHaveBeenCalled();
  });
});
