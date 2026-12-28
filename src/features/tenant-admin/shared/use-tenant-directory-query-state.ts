'use client';

import {
  parseAsStringLiteral,
  useQueryStates,
  type UseQueryStatesKeysMap,
  type Values,
} from 'nuqs';
import { useCallback, useMemo, useState } from 'react';

import type { DataTableSortDirection } from '@/components/ui/data-table';
import { NUQS_OPTIONS } from '@/features/tenant-admin/shared/tenant-admin-helpers';
import type { PageSize, PaginatedResult } from '@/lib/bff/pagination';
import type { SortConfig, SortDirection } from '@/lib/bff/sort';
import {
  SEARCH_DEBOUNCE_LIMIT,
  parseAsPage,
  parseAsPageSize,
  parseAsSortDirection,
  parseAsTrimmedString,
  useCanonicalizeQueryState,
} from '@/lib/nuqs/admin-parsers';

export interface DirectorySortConfig<TSortField extends string = string> extends SortConfig {
  whitelist: readonly TSortField[];
  defaultSort: TSortField;
  defaultDirection: SortDirection;
}

export interface UseTenantDirectoryQueryStateOptions<
  TFilterParsers extends UseQueryStatesKeysMap,
  TSortField extends string = string,
> {
  filterParsers: TFilterParsers;
  sortConfig: DirectorySortConfig<TSortField>;
}

/**
 * Shared URL query state hook for sortable Tenant Administrator directory screens
 * (Service catalog and Tenant Staff directory).
 *
 * Encapsulates typed `nuqs` parsing, silent canonicalization, 300ms debounced
 * keyword syncing, `URLSearchParams` assembly, sort toggling, pagination
 * callbacks, filter resets, and post-load clamped-page correction.
 */
export function useTenantDirectoryQueryState<
  TFilterParsers extends UseQueryStatesKeysMap,
  TSortField extends string = string,
>({ filterParsers, sortConfig }: UseTenantDirectoryQueryStateOptions<TFilterParsers, TSortField>) {
  const parsers = useMemo(
    () => ({
      ...filterParsers,
      keyword: parseAsTrimmedString.withDefault(''),
      page: parseAsPage,
      size: parseAsPageSize,
      sort: parseAsStringLiteral(sortConfig.whitelist).withDefault(sortConfig.defaultSort),
      dir: parseAsSortDirection.withDefault(sortConfig.defaultDirection),
    }),
    [filterParsers, sortConfig]
  );

  type DirectoryParsers = typeof parsers;
  type DirectoryState = Values<DirectoryParsers>;
  type DirectoryUrlState = Omit<
    Values<TFilterParsers>,
    'keyword' | 'page' | 'size' | 'sort' | 'dir'
  > & {
    keyword: string;
    page: number;
    size: PageSize;
    sort: TSortField;
    dir: SortDirection;
  };

  const [rawUrlState, setUrlState] = useQueryStates(parsers, NUQS_OPTIONS);
  const urlState = rawUrlState as DirectoryUrlState;
  const [settledKeyword, setSettledKeyword] = useState<string>(urlState.keyword);

  const canonicalState = useMemo(
    () => ({ ...rawUrlState, keyword: settledKeyword }) as DirectoryState,
    [rawUrlState, settledKeyword]
  );
  useCanonicalizeQueryState(parsers, canonicalState, setUrlState);

  const handleKeywordChange = useCallback(
    (nextValue: string) => {
      void setUrlState({ keyword: nextValue, page: 1 } as Partial<DirectoryState>, {
        limitUrlUpdates: SEARCH_DEBOUNCE_LIMIT,
      }).then((searchParams) => {
        setSettledKeyword(parseAsTrimmedString.parse(searchParams.get('keyword') ?? '') ?? '');
      });
    },
    [setUrlState]
  );

  const filterKeys = useMemo(() => Object.keys(filterParsers), [filterParsers]);

  const queryParams = useMemo(() => {
    const params = new URLSearchParams();
    params.set('page', String(urlState.page));
    params.set('size', String(urlState.size));
    params.set('sort', urlState.sort);
    params.set('dir', urlState.dir);
    if (settledKeyword) {
      params.set('keyword', settledKeyword);
    }
    for (const key of filterKeys) {
      const value = rawUrlState[key as keyof DirectoryState];
      if (value !== null && value !== undefined && value !== '') {
        params.set(key, String(value));
      }
    }
    return params.toString();
  }, [
    filterKeys,
    rawUrlState,
    settledKeyword,
    urlState.dir,
    urlState.page,
    urlState.size,
    urlState.sort,
  ]);

  const hasActiveFilters = useMemo(() => {
    if (settledKeyword) {
      return true;
    }
    return filterKeys.some((key) => {
      const value = rawUrlState[key as keyof DirectoryState];
      return value !== null && value !== undefined && value !== '';
    });
  }, [filterKeys, rawUrlState, settledKeyword]);

  const handleResetFilters = useCallback(() => {
    setSettledKeyword('');
    const patch: Record<string, unknown> = {
      keyword: null,
      page: 1,
    };
    for (const key of filterKeys) {
      patch[key] = null;
    }
    void setUrlState(patch as Partial<DirectoryState>);
  }, [filterKeys, setUrlState]);

  const handleSortToggle = useCallback(
    (field: TSortField) => {
      const nextDir: SortDirection =
        urlState.sort === field && urlState.dir === 'asc' ? 'desc' : 'asc';
      void setUrlState({
        sort: field,
        dir: nextDir,
        page: 1,
      } as Partial<DirectoryState>);
    },
    [setUrlState, urlState.dir, urlState.sort]
  );

  const getSortDirection = useCallback(
    (field: TSortField): DataTableSortDirection =>
      urlState.sort === field ? urlState.dir : 'none',
    [urlState.dir, urlState.sort]
  );

  const handlePageChange = useCallback(
    (nextPage: number) => {
      void setUrlState({ page: nextPage } as Partial<DirectoryState>);
    },
    [setUrlState]
  );

  const handleSizeChange = useCallback(
    (nextSize: PageSize) => {
      void setUrlState({
        size: nextSize,
        page: 1,
      } as Partial<DirectoryState>);
    },
    [setUrlState]
  );

  const syncClampedPage = useCallback(
    (result: Pick<PaginatedResult<unknown>, 'clamped' | 'page'> | undefined) => {
      if (result?.clamped && result.page !== urlState.page) {
        void setUrlState({ page: result.page } as Partial<DirectoryState>);
      }
    },
    [setUrlState, urlState.page]
  );

  return {
    urlState,
    setUrlState,
    settledKeyword,
    queryParams,
    hasActiveFilters,
    handleKeywordChange,
    handleResetFilters,
    handleSortToggle,
    getSortDirection,
    handlePageChange,
    handleSizeChange,
    syncClampedPage,
  };
}
