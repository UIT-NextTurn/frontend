import { z } from 'zod';

import { resetCalendarSettingsCache } from './calendar-settings-service';
import { buildBookingWindowDates } from './slot-filtering';

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const slotAvailabilityRangeEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.array(isoDateSchema),
});

export const SLOT_AVAILABILITY_CACHE_TTL_MS = 30_000;
export const MAX_SLOT_AVAILABILITY_CACHE_ENTRIES = 2_000;

interface AvailabilityCacheEntry {
  availableDates: string[];
  expiresAt: number;
}

const availabilityCache = new Map<string, AvailabilityCacheEntry>();

export function resetSlotAvailabilityCache(): void {
  availabilityCache.clear();
  resetCalendarSettingsCache();
}

export function getSlotAvailabilityCacheSize(): number {
  return availabilityCache.size;
}

function readCachedMonthAvailability(key: string, nowMs: number): string[] | null {
  const cached = availabilityCache.get(key);
  if (!cached) {
    return null;
  }

  if (cached.expiresAt <= nowMs) {
    availabilityCache.delete(key);
    return null;
  }

  return cached.availableDates;
}

function writeCachedMonthAvailability(
  key: string,
  availableDates: string[],
  nowMs: number,
  maxEntries: number = MAX_SLOT_AVAILABILITY_CACHE_ENTRIES
): void {
  if (availabilityCache.has(key)) {
    availabilityCache.delete(key);
  } else if (availabilityCache.size >= maxEntries) {
    const oldestKey = availabilityCache.keys().next().value;
    if (oldestKey !== undefined) {
      availabilityCache.delete(oldestKey);
    }
  }

  availabilityCache.set(key, {
    availableDates,
    expiresAt: nowMs + SLOT_AVAILABILITY_CACHE_TTL_MS,
  });
}

export interface MonthAvailabilityResult {
  month: string;
  checkedDates: string[];
  availableDates: string[];
}

export async function loadMonthSlotAvailability(params: {
  backendUrl: string;
  tenantCode: string;
  serviceId: string;
  month: string;
  minLeadTimeHours: number;
  maxAdvanceBookingDays: number;
  now?: Date;
  maxCacheEntries?: number;
}): Promise<MonthAvailabilityResult> {
  const now = params.now ?? new Date();
  const nowMs = now.getTime();
  const startDateIso = now.toISOString().slice(0, 10);
  const windowDates = buildBookingWindowDates(startDateIso, params.maxAdvanceBookingDays);
  const monthPrefix = `${params.month}-`;
  const monthDates = windowDates.filter((dateIso) => dateIso.startsWith(monthPrefix));

  if (monthDates.length === 0) {
    return {
      month: params.month,
      checkedDates: [],
      availableDates: [],
    };
  }

  const fromDate = monthDates[0];
  const toDate = monthDates[monthDates.length - 1];
  const cacheKey = `${params.tenantCode}:${params.serviceId}:${fromDate}:${toDate}:${params.minLeadTimeHours}`;
  const cached = readCachedMonthAvailability(cacheKey, nowMs);
  if (cached !== null) {
    return {
      month: params.month,
      checkedDates: monthDates,
      availableDates: cached,
    };
  }

  const query = new URLSearchParams({
    serviceId: params.serviceId,
    fromDate,
    toDate,
  }).toString();

  let availableDates: string[] = [];
  try {
    const upstream = await fetch(
      `${params.backendUrl}/api/v1/public/appointments/slots/availability?${query}`,
      {
        method: 'GET',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          'X-Tenant-Code': params.tenantCode,
        },
        credentials: 'omit',
      }
    );

    if (upstream.ok) {
      const payload: unknown = await upstream.json();
      const parsed = slotAvailabilityRangeEnvelopeSchema.safeParse(payload);
      if (parsed.success) {
        const returnedSet = new Set(parsed.data.data);
        availableDates = monthDates.filter((dateIso) => returnedSet.has(dateIso));
      }
    }
  } catch {
    return {
      month: params.month,
      checkedDates: monthDates,
      availableDates: [],
    };
  }

  writeCachedMonthAvailability(
    cacheKey,
    availableDates,
    nowMs,
    params.maxCacheEntries ?? MAX_SLOT_AVAILABILITY_CACHE_ENTRIES
  );

  return {
    month: params.month,
    checkedDates: monthDates,
    availableDates,
  };
}
