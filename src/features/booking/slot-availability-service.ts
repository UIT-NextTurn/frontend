import { z } from 'zod';

import { resolveValidTimeZone, toTenantWorkDate } from '@/lib/bff/server-clock';

import { timeSlotSchema } from './booking.schema';
import { buildBookingWindowDates, isSlotLeadTimeEligible } from './slot-filtering';

const slotsEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.array(timeSlotSchema),
});

const SLOT_AVAILABILITY_CONCURRENCY = 6;
const SLOT_AVAILABILITY_CACHE_TTL_MS = 30_000;

interface AvailabilityCacheEntry {
  hasAvailableSlot: boolean;
  expiresAt: number;
}

const availabilityCache = new Map<string, AvailabilityCacheEntry>();

export function resetSlotAvailabilityCache(): void {
  availabilityCache.clear();
}

async function runWithConcurrency<TInput, TResult>(
  items: readonly TInput[],
  concurrency: number,
  worker: (item: TInput) => Promise<TResult>
): Promise<TResult[]> {
  if (items.length === 0) {
    return [];
  }
  const results = new Array<TResult>(items.length);
  let cursor = 0;

  async function consume(): Promise<void> {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index]);
    }
  }

  const workerCount = Math.min(Math.max(1, concurrency), items.length);
  await Promise.all(Array.from({ length: workerCount }, () => consume()));
  return results;
}

async function checkDateAvailability(params: {
  backendUrl: string;
  tenantCode: string;
  serviceId: string;
  dateIso: string;
  minLeadTimeHours: number;
  timeZone: string;
  now: Date;
}): Promise<boolean> {
  const nowMs = params.now.getTime();
  const cacheKey = `${params.tenantCode}:${params.serviceId}:${params.dateIso}:${params.minLeadTimeHours}:${params.timeZone}`;
  const cached = availabilityCache.get(cacheKey);
  if (cached && cached.expiresAt > nowMs) {
    return cached.hasAvailableSlot;
  }

  const query = new URLSearchParams({
    serviceId: params.serviceId,
    appointmentDate: params.dateIso,
  }).toString();

  let hasAvailableSlot = false;
  try {
    const upstream = await fetch(`${params.backendUrl}/api/v1/public/appointments/slots?${query}`, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'X-Tenant-Code': params.tenantCode,
      },
      credentials: 'omit',
    });

    if (upstream.ok) {
      const payload: unknown = await upstream.json();
      const parsed = slotsEnvelopeSchema.safeParse(payload);
      if (parsed.success) {
        hasAvailableSlot = parsed.data.data.some(
          (slot) =>
            slot.availableCount > 0 &&
            slot.status === 'AVAILABLE' &&
            isSlotLeadTimeEligible(slot, params.minLeadTimeHours, params.now, params.timeZone)
        );
      }
    }
  } catch {
    return false;
  }

  availabilityCache.set(cacheKey, {
    hasAvailableSlot,
    expiresAt: nowMs + SLOT_AVAILABILITY_CACHE_TTL_MS,
  });

  return hasAvailableSlot;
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
  timeZone?: string;
  now?: Date;
}): Promise<MonthAvailabilityResult> {
  const now = params.now ?? new Date();
  const timeZone = resolveValidTimeZone(params.timeZone);
  const startDateIso = toTenantWorkDate(now.getTime(), timeZone);
  const windowDates = buildBookingWindowDates(startDateIso, params.maxAdvanceBookingDays);
  const monthPrefix = `${params.month}-`;
  const monthDates = windowDates.filter((dateIso) => dateIso.startsWith(monthPrefix));

  const flags = await runWithConcurrency(monthDates, SLOT_AVAILABILITY_CONCURRENCY, (dateIso) =>
    checkDateAvailability({
      backendUrl: params.backendUrl,
      tenantCode: params.tenantCode,
      serviceId: params.serviceId,
      dateIso,
      minLeadTimeHours: params.minLeadTimeHours,
      timeZone,
      now,
    })
  );

  const availableDates = monthDates.filter((dateIso, idx) => Boolean(dateIso) && flags[idx]);

  return {
    month: params.month,
    checkedDates: monthDates,
    availableDates,
  };
}
