import { z } from 'zod';

export const PAGE_SIZE_OPTIONS = [20, 50, 100] as const;

export type PageSize = (typeof PAGE_SIZE_OPTIONS)[number];

export const DEFAULT_PAGE_SIZE: PageSize = 20;

export const MAX_PAGE_SIZE: PageSize = 100;

export interface PaginatedResult<T> {
  items: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

export interface PageRequest {
  page: number;
  size: PageSize;
  backendPage: number;
}

const rootPaginationPayloadSchema = z.object({
  data: z.array(z.unknown()),
  pagination: z.object({
    page: z.number().int().min(0),
    size: z.number().int().positive(),
    totalElements: z.number().int().min(0),
    totalPages: z.number().int().min(0),
  }),
});

const springPagePayloadSchema = z.object({
  data: z.object({
    content: z.array(z.unknown()),
    number: z.number().int().min(0),
    size: z.number().int().positive(),
    totalElements: z.number().int().min(0),
    totalPages: z.number().int().min(0),
  }),
});

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

/**
 * Normalizes a 1-based UI page value, defaulting malformed input to page 1.
 */
export function normalizePageNumber(value: unknown): number {
  const numeric = toFiniteNumber(value);
  if (numeric === null) {
    return 1;
  }

  return Math.max(1, Math.trunc(numeric));
}

/**
 * Constrains a requested page size to the 20/50/100 allowlist.
 */
export function normalizePageSize(value: unknown): PageSize {
  const numeric = toFiniteNumber(value);
  if (numeric === null) {
    return DEFAULT_PAGE_SIZE;
  }

  const truncated = Math.trunc(numeric);
  if (truncated > MAX_PAGE_SIZE) {
    return MAX_PAGE_SIZE;
  }

  const allowed = PAGE_SIZE_OPTIONS.find((option) => option === truncated);
  return allowed ?? DEFAULT_PAGE_SIZE;
}

/**
 * Clamps a 1-based page to the loaded [1, totalPages] window.
 */
export function clampPage(page: unknown, totalPages: unknown): number {
  const normalizedPage = normalizePageNumber(page);
  const numericTotal = toFiniteNumber(totalPages);
  const lastPage = numericTotal === null ? 1 : Math.max(1, Math.trunc(numericTotal));
  return Math.min(normalizedPage, lastPage);
}

/**
 * Converts the 1-based UI/URL page into the 0-based backend page.
 */
export function toBackendPage(page: unknown): number {
  return normalizePageNumber(page) - 1;
}

/**
 * Resolves client pagination input into UI and backend page values.
 */
export function resolvePageRequest(input: { page?: unknown; size?: unknown }): PageRequest {
  const page = normalizePageNumber(input.page);
  return {
    page,
    size: normalizePageSize(input.size),
    backendPage: page - 1,
  };
}

function parseItems<T>(rawItems: unknown[], itemSchema: z.ZodType<T>): T[] | null {
  const parsed = z.array(itemSchema).safeParse(rawItems);
  return parsed.success ? parsed.data : null;
}

function buildResult<T>(
  items: T[],
  meta: { page: number; size: number; totalElements: number; totalPages: number }
): PaginatedResult<T> {
  return {
    items,
    page: clampPage(meta.page + 1, meta.totalPages),
    size: normalizePageSize(meta.size),
    totalElements: meta.totalElements,
    totalPages: meta.totalPages,
  };
}

/**
 * Normalizes either a root `pagination` envelope or a nested Spring `Page` into
 * `PaginatedResult<T>`. Returns null for unpaged or malformed payloads.
 */
export function normalizePaginatedResult<T>(
  payload: unknown,
  itemSchema: z.ZodType<T>
): PaginatedResult<T> | null {
  const root = rootPaginationPayloadSchema.safeParse(payload);
  if (root.success) {
    const items = parseItems(root.data.data, itemSchema);
    return items ? buildResult(items, root.data.pagination) : null;
  }

  const springPage = springPagePayloadSchema.safeParse(payload);
  if (springPage.success) {
    const items = parseItems(springPage.data.data.content, itemSchema);
    return items
      ? buildResult(items, {
          page: springPage.data.data.number,
          size: springPage.data.data.size,
          totalElements: springPage.data.data.totalElements,
          totalPages: springPage.data.data.totalPages,
        })
      : null;
  }

  return null;
}
