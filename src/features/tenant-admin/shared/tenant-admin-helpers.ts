import type { Options } from 'nuqs';

import {
  TenantAdminApiError,
  parseTenantAdminResponse,
} from '@/features/tenant-admin/tenant-admin-api';
import type { PaginatedResult } from '@/lib/bff/pagination';

export interface TenantFilterOption {
  value: string;
  label: string;
}

export const FILTER_OPTIONS_PAGE_SIZE = 100;
export const INACTIVE_OPTION_LABEL_SUFFIX = ' (Ngừng hoạt động)';

export const SELECT_CLASSNAME =
  'h-11 rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink focus:border-nt-brand focus:outline-none';

export const BADGE_CLASSNAME =
  'inline-flex items-center rounded-nt-control border px-2 py-0.5 text-xs font-semibold leading-[1.45] whitespace-nowrap';

export const NUQS_OPTIONS: Options = {
  history: 'replace',
  shallow: true,
  clearOnDefault: true,
};

export function clampPercentage(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(100, Math.max(0, value));
}

export function readQueryErrorMessage(error: unknown, fallback: string): string | null {
  if (error instanceof TenantAdminApiError) {
    return error.message;
  }
  if (error) {
    return fallback;
  }
  return null;
}

export function normalizeOptionalText(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/**
 * Fetches every page of a Tenant Administrator list endpoint so filter option
 * dropdowns never stop at the first 100 records.
 */
export async function fetchAllPaginatedOptions<T>(
  path: string,
  filters: Record<string, string> = {}
): Promise<T[]> {
  const fetchPage = async (page: number): Promise<PaginatedResult<T>> => {
    const params = new URLSearchParams({
      page: String(page),
      size: String(FILTER_OPTIONS_PAGE_SIZE),
    });
    for (const [key, value] of Object.entries(filters)) {
      params.set(key, value);
    }
    const response = await fetch(`${path}?${params.toString()}`, { cache: 'no-store' });
    return parseTenantAdminResponse<PaginatedResult<T>>(response);
  };

  const firstPage = await fetchPage(1);
  const items = [...firstPage.items];
  const totalPages = Number.isFinite(firstPage.totalPages) ? firstPage.totalPages : 1;
  for (let page = 2; page <= totalPages; page += 1) {
    const nextPage = await fetchPage(page);
    items.push(...nextPage.items);
  }
  return items;
}

/**
 * Appends the canonical inactive marker to historical filter options while
 * leaving active options unchanged.
 */
export function formatFilterOptionLabel(label: string, status: string): string {
  return status === 'ACTIVE' ? label : `${label}${INACTIVE_OPTION_LABEL_SUFFIX}`;
}

export function buildUrlStatePatch<
  TKeys extends string,
  TState extends { [Key in TKeys]: string | null },
>(keys: ReadonlyArray<TKeys>, raw: TState, desired: TState): Partial<TState> {
  const patch: Partial<TState> = {};
  for (const key of keys) {
    if ((raw[key] ?? null) !== desired[key]) {
      patch[key] = desired[key];
    }
  }
  return patch;
}
