/**
 * Sort adapters for BFF table routes. TRK-08A and TRK-09 consume them once the
 * sortable table screens land; no TRK-01 route consumes them yet.
 */
export type SortDirection = 'asc' | 'desc';

export type SortParamStyle = 'spring' | 'centralTenant';

export type SortScreen = 'staff' | 'services' | 'feedback' | 'notificationLogs' | 'tenants';

export interface SortConfig {
  whitelist: readonly string[];
  defaultSort: string;
  defaultDirection: SortDirection;
}

export interface SanitizedSort {
  sort: string;
  direction: SortDirection;
}

export const STAFF_SORT_CONFIG: SortConfig = {
  whitelist: ['staffCode', 'fullName', 'role', 'status', 'createdAt'],
  defaultSort: 'staffCode',
  defaultDirection: 'asc',
};

export const SERVICE_SORT_CONFIG: SortConfig = {
  whitelist: ['serviceCode', 'serviceName', 'standardDuration', 'price', 'status', 'createdAt'],
  defaultSort: 'serviceCode',
  defaultDirection: 'asc',
};

export const TENANT_SORT_CONFIG: SortConfig = {
  whitelist: ['createdAt', 'tenantName', 'tenantCode', 'status'],
  defaultSort: 'createdAt',
  defaultDirection: 'desc',
};

export const SORT_CONFIGS: Record<SortScreen, SortConfig | null> = {
  staff: STAFF_SORT_CONFIG,
  services: SERVICE_SORT_CONFIG,
  feedback: null,
  notificationLogs: null,
  tenants: TENANT_SORT_CONFIG,
};

export const SORT_PARAM_STYLES: Record<SortScreen, SortParamStyle> = {
  staff: 'spring',
  services: 'spring',
  feedback: 'spring',
  notificationLogs: 'spring',
  tenants: 'centralTenant',
};

function normalizeDirection(value: unknown): SortDirection | null {
  if (typeof value !== 'string') {
    return null;
  }

  const normalized = value.trim().toLowerCase();
  return normalized === 'asc' || normalized === 'desc' ? normalized : null;
}

/**
 * Sanitizes `sort` and `dir` against a screen whitelist, falling back to the screen defaults.
 * Returns null for screens that do not expose sorting.
 */
export function sanitizeSort(
  query: { sort?: string | null; dir?: string | null },
  config: SortConfig | null
): SanitizedSort | null {
  if (!config || config.whitelist.length === 0) {
    return null;
  }

  const requestedSort = query.sort?.trim();
  const sort =
    requestedSort && config.whitelist.includes(requestedSort) ? requestedSort : config.defaultSort;

  return {
    sort,
    direction: normalizeDirection(query.dir) ?? config.defaultDirection,
  };
}

/**
 * Serializes a sanitized sort into either Spring `sort=field,dir` or the central tenant
 * `sortBy`/`sortDirection` parameter pair.
 */
export function serializeSortParams(
  sort: SanitizedSort,
  style: SortParamStyle
): Record<string, string> {
  if (style === 'centralTenant') {
    return {
      sortBy: sort.sort,
      sortDirection: sort.direction === 'asc' ? 'ASC' : 'DESC',
    };
  }

  return { sort: `${sort.sort},${sort.direction}` };
}

/**
 * Builds the complete sort query fragment for a screen, never forwarding unwhitelisted keys.
 */
export function buildSortQuery(
  screen: SortScreen,
  query: { sort?: string | null; dir?: string | null }
): Record<string, string> {
  const sort = sanitizeSort(query, SORT_CONFIGS[screen]);
  return sort ? serializeSortParams(sort, SORT_PARAM_STYLES[screen]) : {};
}
