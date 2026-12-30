import 'server-only';

import { z } from 'zod';

import {
  publicServicePointSchema,
  servicePointSelectionModeSchema,
  type CalendarSettingsWithMode,
  type PublicServicePoint,
  type ServicePointDirectoryData,
  type ServicePointDirectoryItem,
} from '@/features/booking/booking.schema';
import { buildBookingWindowDates } from '@/features/booking/slot-filtering';
import type { MapBackendErrorInput } from '@/lib/bff/envelope';
import { resolveValidTimeZone, toTenantWorkDate } from '@/lib/bff/server-clock';

const SERVICE_POINT_DIRECTORY_CONCURRENCY = 4;
const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 2_000;

interface CacheEntry {
  expiresAtMs: number;
  servicePoints: PublicServicePoint[];
}

const CACHE_SYMBOL = Symbol.for('nextturn.booking.servicePointDirectoryCache');

interface GlobalWithDirectoryCache {
  [CACHE_SYMBOL]?: Map<string, CacheEntry>;
}

function getCacheMap(): Map<string, CacheEntry> {
  const globalTarget = globalThis as typeof globalThis & GlobalWithDirectoryCache;
  if (!globalTarget[CACHE_SYMBOL]) {
    globalTarget[CACHE_SYMBOL] = new Map<string, CacheEntry>();
  }
  return globalTarget[CACHE_SYMBOL];
}

/**
 * Clears the in-process Service Point directory cache (for deterministic tests).
 */
export function resetServicePointDirectoryCache(): void {
  getCacheMap().clear();
}

function makeCacheKey(tenantCode: string, serviceId: string, date: string): string {
  return `${tenantCode}:${serviceId}:${date}`;
}

function readCachedDate(
  tenantCode: string,
  serviceId: string,
  date: string,
  nowMs: number
): PublicServicePoint[] | null {
  const cache = getCacheMap();
  const key = makeCacheKey(tenantCode, serviceId, date);
  const entry = cache.get(key);
  if (!entry) {
    return null;
  }

  if (entry.expiresAtMs <= nowMs) {
    cache.delete(key);
    return null;
  }

  return entry.servicePoints;
}

function writeCachedDate(
  tenantCode: string,
  serviceId: string,
  date: string,
  servicePoints: PublicServicePoint[],
  nowMs: number
): void {
  const cache = getCacheMap();
  const key = makeCacheKey(tenantCode, serviceId, date);
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }

  cache.set(key, {
    expiresAtMs: nowMs + CACHE_TTL_MS,
    servicePoints,
  });
}

const backendPublicCalendarSettingsSchema = z
  .object({
    minLeadTimeHours: z.number().int().nonnegative(),
    maxAdvanceBookingDays: z.number().int().nonnegative(),
    cancellationDeadlineHours: z.number().int().nonnegative(),
    specialistSelectionMode: servicePointSelectionModeSchema.default('NONE'),
    timeZone: z
      .string()
      .nullish()
      .transform((value) => resolveValidTimeZone(value)),
  })
  .transform(({ specialistSelectionMode, ...rest }): CalendarSettingsWithMode => ({
    ...rest,
    servicePointSelectionMode: specialistSelectionMode,
  }));

const settingsEnvelopeSchema = z.object({
  success: z.literal(true),
  data: backendPublicCalendarSettingsSchema,
});

const servicePointsEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.array(publicServicePointSchema),
});

export type ServicePointDirectoryResult =
  | { ok: true; data: ServicePointDirectoryData }
  | {
      ok: false;
      kind: 'connectivity' | 'invalid_upstream' | 'mapped';
      status: number;
      message?: string;
      upstreamError?: MapBackendErrorInput;
    };

async function fetchCalendarSettingsWithMode(
  backendUrl: string,
  tenantCode: string
): Promise<
  | { ok: true; settings: CalendarSettingsWithMode }
  | Extract<ServicePointDirectoryResult, { ok: false }>
> {
  let upstream: Response;
  try {
    upstream = await fetch(`${backendUrl}/api/v1/public/calendar/settings`, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'X-Tenant-Code': tenantCode,
      },
      credentials: 'omit',
    });
  } catch {
    return {
      ok: false,
      kind: 'connectivity',
      status: 503,
      message: 'Không thể kết nối đến nền tảng đặt lịch. Vui lòng thử lại sau.',
    };
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return {
      ok: false,
      kind: 'invalid_upstream',
      status: upstream.status === 503 ? 503 : 502,
      message: 'Phản hồi chính sách đặt hẹn không hợp lệ. Vui lòng thử lại sau.',
    };
  }

  if (!upstream.ok) {
    return {
      ok: false,
      kind: 'mapped',
      status: upstream.status,
      upstreamError: {
        upstreamStatus: upstream.status,
        payload,
        retryAfterHeader: upstream.headers.get('retry-after'),
      },
    };
  }

  const parsed = settingsEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      kind: 'invalid_upstream',
      status: 502,
      message: 'Phản hồi chính sách đặt hẹn không hợp lệ. Vui lòng thử lại sau.',
    };
  }

  return { ok: true, settings: parsed.data.data };
}

async function fetchServicePointsForSingleDate(
  backendUrl: string,
  tenantCode: string,
  serviceId: string,
  date: string,
  nowMs: number
): Promise<
  | { ok: true; servicePoints: PublicServicePoint[] }
  | Extract<ServicePointDirectoryResult, { ok: false }>
> {
  const cached = readCachedDate(tenantCode, serviceId, date, nowMs);
  if (cached !== null) {
    return { ok: true, servicePoints: cached };
  }

  let upstream: Response;
  try {
    const query = new URLSearchParams({ serviceId, date }).toString();
    upstream = await fetch(`${backendUrl}/api/v1/public/specialists?${query}`, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'X-Tenant-Code': tenantCode,
      },
      credentials: 'omit',
    });
  } catch {
    return {
      ok: false,
      kind: 'connectivity',
      status: 503,
      message: 'Không thể kết nối đến danh sách điểm phục vụ. Vui lòng thử lại sau.',
    };
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return {
      ok: false,
      kind: 'invalid_upstream',
      status: upstream.status === 503 ? 503 : 502,
      message: 'Phản hồi danh sách điểm phục vụ không hợp lệ. Vui lòng thử lại sau.',
    };
  }

  if (!upstream.ok) {
    return {
      ok: false,
      kind: 'mapped',
      status: upstream.status,
      upstreamError: {
        upstreamStatus: upstream.status,
        payload,
        retryAfterHeader: upstream.headers.get('retry-after'),
      },
    };
  }

  const parsed = servicePointsEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      kind: 'invalid_upstream',
      status: 502,
      message: 'Phản hồi danh sách điểm phục vụ không hợp lệ. Vui lòng thử lại sau.',
    };
  }

  writeCachedDate(tenantCode, serviceId, date, parsed.data.data, nowMs);
  return { ok: true, servicePoints: parsed.data.data };
}

async function runWithBoundedConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      results[currentIndex] = await worker(items[currentIndex]);
    }
  }

  const workerCount = Math.min(Math.max(1, limit), items.length);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

export interface LoadServicePointDirectoryOptions {
  backendUrl: string;
  tenantCode: string;
  serviceId: string;
  fromDate?: string;
  singleDate?: string;
  now?: Date;
}

/**
 * Builds the Service Point directory for a Service by calling `GET /api/v1/public/specialists`
 * once per date in the `maxAdvanceBookingDays` window with bounded concurrency, caching
 * responses by `(tenantCode, serviceId, date)` and deduplicating Service Points by `id`.
 */
export async function loadServicePointDirectory(
  options: LoadServicePointDirectoryOptions
): Promise<ServicePointDirectoryResult> {
  const now = options.now ?? new Date();
  const settingsResult = await fetchCalendarSettingsWithMode(
    options.backendUrl,
    options.tenantCode
  );
  if (!settingsResult.ok) {
    return settingsResult;
  }

  const { settings } = settingsResult;
  const startDate = options.fromDate ?? toTenantWorkDate(now.getTime(), settings.timeZone);
  const windowDates = options.singleDate
    ? [options.singleDate]
    : buildBookingWindowDates(startDate, settings.maxAdvanceBookingDays);

  if (settings.servicePointSelectionMode === 'NONE') {
    return {
      ok: true,
      data: {
        servicePointSelectionMode: 'NONE',
        minLeadTimeHours: settings.minLeadTimeHours,
        maxAdvanceBookingDays: settings.maxAdvanceBookingDays,
        cancellationDeadlineHours: settings.cancellationDeadlineHours,
        timeZone: settings.timeZone,
        windowDates,
        servicePoints: [],
      },
    };
  }

  const perDateResults = await runWithBoundedConcurrency(
    windowDates,
    SERVICE_POINT_DIRECTORY_CONCURRENCY,
    async (date) => ({
      date,
      result: await fetchServicePointsForSingleDate(
        options.backendUrl,
        options.tenantCode,
        options.serviceId,
        date,
        now.getTime()
      ),
    })
  );

  for (const item of perDateResults) {
    if (!item.result.ok) {
      return item.result;
    }
  }

  const directoryById = new Map<
    string,
    { id: string; staffCode: string; fullName: string; dates: Set<string> }
  >();

  for (const item of perDateResults) {
    if (!item.result.ok) {
      continue;
    }
    for (const servicePoint of item.result.servicePoints) {
      const existing = directoryById.get(servicePoint.id);
      if (existing) {
        existing.dates.add(item.date);
      } else {
        directoryById.set(servicePoint.id, {
          id: servicePoint.id,
          staffCode: servicePoint.staffCode,
          fullName: servicePoint.fullName,
          dates: new Set([item.date]),
        });
      }
    }
  }

  const servicePoints: ServicePointDirectoryItem[] = Array.from(directoryById.values()).map(
    (entry) => ({
      id: entry.id,
      staffCode: entry.staffCode,
      fullName: entry.fullName,
      availableDates: Array.from(entry.dates).sort(),
    })
  );

  return {
    ok: true,
    data: {
      servicePointSelectionMode: settings.servicePointSelectionMode,
      minLeadTimeHours: settings.minLeadTimeHours,
      maxAdvanceBookingDays: settings.maxAdvanceBookingDays,
      cancellationDeadlineHours: settings.cancellationDeadlineHours,
      timeZone: settings.timeZone,
      windowDates,
      servicePoints,
    },
  };
}
