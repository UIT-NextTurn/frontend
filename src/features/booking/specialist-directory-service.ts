import 'server-only';

import { z } from 'zod';

import {
  calendarSettingsWithModeSchema,
  publicSpecialistSchema,
  type CalendarSettingsWithMode,
  type PublicSpecialist,
  type SpecialistDirectoryData,
  type SpecialistDirectoryItem,
} from '@/features/booking/booking.schema';
import { buildBookingWindowDates } from '@/features/booking/slot-filtering';
import type { MapBackendErrorInput } from '@/lib/bff/envelope';

export const SPECIALIST_DIRECTORY_CONCURRENCY = 4;
const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 2_000;

interface CacheEntry {
  expiresAtMs: number;
  specialists: PublicSpecialist[];
}

const CACHE_SYMBOL = Symbol.for('nextturn.booking.specialistDirectoryCache');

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
export function resetSpecialistDirectoryCache(): void {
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
): PublicSpecialist[] | null {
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

  return entry.specialists;
}

function writeCachedDate(
  tenantCode: string,
  serviceId: string,
  date: string,
  specialists: PublicSpecialist[],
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
    specialists,
  });
}

const settingsEnvelopeSchema = z.object({
  success: z.literal(true),
  data: calendarSettingsWithModeSchema,
});

const specialistsEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.array(publicSpecialistSchema),
});

export type SpecialistDirectoryResult =
  | { ok: true; data: SpecialistDirectoryData }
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
  | Extract<SpecialistDirectoryResult, { ok: false }>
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
      message: 'Không thể kết nối đến hệ thống đặt lịch. Vui lòng thử lại sau.',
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

async function fetchSpecialistsForSingleDate(
  backendUrl: string,
  tenantCode: string,
  serviceId: string,
  date: string,
  nowMs: number
): Promise<
  { ok: true; specialists: PublicSpecialist[] } | Extract<SpecialistDirectoryResult, { ok: false }>
> {
  const cached = readCachedDate(tenantCode, serviceId, date, nowMs);
  if (cached !== null) {
    return { ok: true, specialists: cached };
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

  const parsed = specialistsEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      kind: 'invalid_upstream',
      status: 502,
      message: 'Phản hồi danh sách điểm phục vụ không hợp lệ. Vui lòng thử lại sau.',
    };
  }

  writeCachedDate(tenantCode, serviceId, date, parsed.data.data, nowMs);
  return { ok: true, specialists: parsed.data.data };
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

export interface LoadSpecialistDirectoryOptions {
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
export async function loadSpecialistDirectory(
  options: LoadSpecialistDirectoryOptions
): Promise<SpecialistDirectoryResult> {
  const now = options.now ?? new Date();
  const settingsResult = await fetchCalendarSettingsWithMode(
    options.backendUrl,
    options.tenantCode
  );
  if (!settingsResult.ok) {
    return settingsResult;
  }

  const { settings } = settingsResult;
  const startDate = options.fromDate ?? now.toISOString().slice(0, 10);
  const windowDates = options.singleDate
    ? [options.singleDate]
    : buildBookingWindowDates(startDate, settings.maxAdvanceBookingDays);

  if (settings.specialistSelectionMode === 'NONE') {
    return {
      ok: true,
      data: {
        specialistSelectionMode: 'NONE',
        minLeadTimeHours: settings.minLeadTimeHours,
        maxAdvanceBookingDays: settings.maxAdvanceBookingDays,
        cancellationDeadlineHours: settings.cancellationDeadlineHours,
        windowDates,
        specialists: [],
      },
    };
  }

  const perDateResults = await runWithBoundedConcurrency(
    windowDates,
    SPECIALIST_DIRECTORY_CONCURRENCY,
    async (date) => ({
      date,
      result: await fetchSpecialistsForSingleDate(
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
    for (const specialist of item.result.specialists) {
      const existing = directoryById.get(specialist.id);
      if (existing) {
        existing.dates.add(item.date);
      } else {
        directoryById.set(specialist.id, {
          id: specialist.id,
          staffCode: specialist.staffCode,
          fullName: specialist.fullName,
          dates: new Set([item.date]),
        });
      }
    }
  }

  const specialists: SpecialistDirectoryItem[] = Array.from(directoryById.values()).map(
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
      specialistSelectionMode: settings.specialistSelectionMode,
      minLeadTimeHours: settings.minLeadTimeHours,
      maxAdvanceBookingDays: settings.maxAdvanceBookingDays,
      cancellationDeadlineHours: settings.cancellationDeadlineHours,
      windowDates,
      specialists,
    },
  };
}
