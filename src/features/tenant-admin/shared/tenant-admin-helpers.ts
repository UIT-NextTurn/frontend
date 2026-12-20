import type { Options } from 'nuqs';

import { TenantAdminApiError } from '@/features/tenant-admin/tenant-admin-api';

export interface TenantFilterOption {
  value: string;
  label: string;
}

export const SELECT_CLASSNAME =
  'h-11 rounded-nt-control border border-nt-rule bg-nt-surface px-3 text-sm text-nt-ink focus:border-nt-brand focus:outline-none';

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
