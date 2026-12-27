import 'server-only';

import { z } from 'zod';

import {
  publicSpecialistSchema,
  specialistDirectoryItemSchema,
  type PublicSpecialist,
  type SpecialistDirectoryData,
  type SpecialistDirectoryItem,
} from '@/features/booking/booking.schema';
import {
  fetchCachedCalendarSettings,
  resetCalendarSettingsCache,
} from '@/features/booking/calendar-settings-service';
import { buildBookingWindowDates } from '@/features/booking/slot-filtering';
import type { MapBackendErrorInput } from '@/lib/bff/envelope';

const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 2_000;

interface SingleDateCacheEntry {
  expiresAtMs: number;
  specialists: PublicSpecialist[];
}

interface RangeCacheEntry {
  expiresAtMs: number;
  specialists: SpecialistDirectoryItem[];
}

const CACHE_SYMBOL = Symbol.for('nextturn.booking.specialistDirectoryCache');
const RANGE_CACHE_SYMBOL = Symbol.for('nextturn.booking.specialistDirectoryRangeCache');

interface GlobalWithDirectoryCache {
  [CACHE_SYMBOL]?: Map<string, SingleDateCacheEntry>;
  [RANGE_CACHE_SYMBOL]?: Map<string, RangeCacheEntry>;
}

function getCacheMap(): Map<string, SingleDateCacheEntry> {
  const globalTarget = globalThis as typeof globalThis & GlobalWithDirectoryCache;
  if (!globalTarget[CACHE_SYMBOL]) {
    globalTarget[CACHE_SYMBOL] = new Map<string, SingleDateCacheEntry>();
  }
  return globalTarget[CACHE_SYMBOL];
}

function getRangeCacheMap(): Map<string, RangeCacheEntry> {
  const globalTarget = globalThis as typeof globalThis & GlobalWithDirectoryCache;
  if (!globalTarget[RANGE_CACHE_SYMBOL]) {
    globalTarget[RANGE_CACHE_SYMBOL] = new Map<string, RangeCacheEntry>();
  }
  return globalTarget[RANGE_CACHE_SYMBOL];
}

/**
 * Clears the in-process Service Point directory cache (for deterministic tests).
 */
export function resetSpecialistDirectoryCache(): void {
  getCacheMap().clear();
  getRangeCacheMap().clear();
  resetCalendarSettingsCache();
}

function makeCacheKey(tenantCode: string, serviceId: string, date: string): string {
  return `${tenantCode}:${serviceId}:${date}`;
}

function makeRangeCacheKey(
  tenantCode: string,
  serviceId: string,
  fromDate: string,
  toDate: string
): string {
  return `${tenantCode}:${serviceId}:${fromDate}:${toDate}`;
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

function readCachedRange(
  tenantCode: string,
  serviceId: string,
  fromDate: string,
  toDate: string,
  nowMs: number
): SpecialistDirectoryItem[] | null {
  const cache = getRangeCacheMap();
  const key = makeRangeCacheKey(tenantCode, serviceId, fromDate, toDate);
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

function writeCachedRange(
  tenantCode: string,
  serviceId: string,
  fromDate: string,
  toDate: string,
  specialists: SpecialistDirectoryItem[],
  nowMs: number
): void {
  const cache = getRangeCacheMap();
  const key = makeRangeCacheKey(tenantCode, serviceId, fromDate, toDate);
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

const specialistsEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.array(publicSpecialistSchema),
});

const specialistRangeEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.array(specialistDirectoryItemSchema),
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

async function fetchSpecialistsForRange(
  backendUrl: string,
  tenantCode: string,
  serviceId: string,
  fromDate: string,
  toDate: string,
  windowDates: readonly string[],
  nowMs: number
): Promise<
  | { ok: true; specialists: SpecialistDirectoryItem[] }
  | Extract<SpecialistDirectoryResult, { ok: false }>
> {
  const cached = readCachedRange(tenantCode, serviceId, fromDate, toDate, nowMs);
  if (cached !== null) {
    return { ok: true, specialists: cached };
  }

  let upstream: Response;
  try {
    const query = new URLSearchParams({ serviceId, fromDate, toDate }).toString();
    upstream = await fetch(`${backendUrl}/api/v1/public/specialists/availability?${query}`, {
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

  const parsed = specialistRangeEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      kind: 'invalid_upstream',
      status: 502,
      message: 'Phản hồi danh sách điểm phục vụ không hợp lệ. Vui lòng thử lại sau.',
    };
  }

  const windowDateSet = new Set(windowDates);
  const specialists: SpecialistDirectoryItem[] = parsed.data.data
    .map((entry) => ({
      id: entry.id,
      staffCode: entry.staffCode,
      fullName: entry.fullName,
      availableDates: Array.from(
        new Set(entry.availableDates.filter((dateIso) => windowDateSet.has(dateIso)))
      ).sort(),
    }))
    .filter((entry) => entry.availableDates.length > 0);

  writeCachedRange(tenantCode, serviceId, fromDate, toDate, specialists, nowMs);
  return { ok: true, specialists };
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
 * Builds the Service Point directory for a Service using the bulk date-range endpoint
 * `GET /api/v1/public/specialists/availability` for the booking window (or the single-date
 * endpoint when `singleDate` is passed), reusing the shared short-TTL calendar settings cache.
 */
export async function loadSpecialistDirectory(
  options: LoadSpecialistDirectoryOptions
): Promise<SpecialistDirectoryResult> {
  const now = options.now ?? new Date();
  const nowMs = now.getTime();
  const settingsResult = await fetchCachedCalendarSettings(
    options.backendUrl,
    options.tenantCode,
    nowMs
  );
  if (!settingsResult.ok) {
    return settingsResult;
  }

  const { settings } = settingsResult;
  const startDate = options.fromDate ?? now.toISOString().slice(0, 10);
  const windowDates = options.singleDate
    ? [options.singleDate]
    : buildBookingWindowDates(startDate, settings.maxAdvanceBookingDays);

  if (settings.specialistSelectionMode === 'NONE' || windowDates.length === 0) {
    return {
      ok: true,
      data: {
        specialistSelectionMode: settings.specialistSelectionMode,
        minLeadTimeHours: settings.minLeadTimeHours,
        maxAdvanceBookingDays: settings.maxAdvanceBookingDays,
        cancellationDeadlineHours: settings.cancellationDeadlineHours,
        windowDates,
        specialists: [],
      },
    };
  }

  let specialists: SpecialistDirectoryItem[];
  if (options.singleDate) {
    const singleResult = await fetchSpecialistsForSingleDate(
      options.backendUrl,
      options.tenantCode,
      options.serviceId,
      options.singleDate,
      nowMs
    );
    if (!singleResult.ok) {
      return singleResult;
    }
    const singleDate = options.singleDate;
    specialists = singleResult.specialists.map((entry) => ({
      id: entry.id,
      staffCode: entry.staffCode,
      fullName: entry.fullName,
      availableDates: [singleDate],
    }));
  } else {
    const rangeResult = await fetchSpecialistsForRange(
      options.backendUrl,
      options.tenantCode,
      options.serviceId,
      windowDates[0],
      windowDates[windowDates.length - 1],
      windowDates,
      nowMs
    );
    if (!rangeResult.ok) {
      return rangeResult;
    }
    specialists = rangeResult.specialists;
  }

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
