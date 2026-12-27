import { z } from 'zod';

import {
  specialistSelectionModeSchema,
  type CalendarSettingsWithMode,
} from '@/features/booking/booking.schema';
import type { MapBackendErrorInput } from '@/lib/bff/envelope';

export const CALENDAR_SETTINGS_CACHE_TTL_MS = 5_000;
export const MAX_CALENDAR_SETTINGS_CACHE_ENTRIES = 500;

interface CalendarSettingsCacheEntry {
  expiresAtMs: number;
  settings: CalendarSettingsWithMode;
}

const settingsEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.object({
    minLeadTimeHours: z.number().int().nonnegative().default(0),
    maxAdvanceBookingDays: z.number().int().nonnegative().default(30),
    cancellationDeadlineHours: z.number().int().nonnegative().default(0),
    specialistSelectionMode: specialistSelectionModeSchema.default('NONE'),
  }),
});

export type CalendarSettingsResult =
  | { ok: true; settings: CalendarSettingsWithMode }
  | {
      ok: false;
      kind: 'connectivity' | 'invalid_upstream' | 'mapped';
      status: number;
      message?: string;
      upstreamError?: MapBackendErrorInput;
    };

const CACHE_SYMBOL = Symbol.for('nextturn.booking.calendarSettingsCache');
const INFLIGHT_SYMBOL = Symbol.for('nextturn.booking.calendarSettingsInFlight');

interface GlobalWithCalendarSettingsCache {
  [CACHE_SYMBOL]?: Map<string, CalendarSettingsCacheEntry>;
  [INFLIGHT_SYMBOL]?: Map<string, Promise<CalendarSettingsResult>>;
}

function getSettingsCacheMap(): Map<string, CalendarSettingsCacheEntry> {
  const globalTarget = globalThis as typeof globalThis & GlobalWithCalendarSettingsCache;
  if (!globalTarget[CACHE_SYMBOL]) {
    globalTarget[CACHE_SYMBOL] = new Map<string, CalendarSettingsCacheEntry>();
  }
  return globalTarget[CACHE_SYMBOL];
}

function getInFlightMap(): Map<string, Promise<CalendarSettingsResult>> {
  const globalTarget = globalThis as typeof globalThis & GlobalWithCalendarSettingsCache;
  if (!globalTarget[INFLIGHT_SYMBOL]) {
    globalTarget[INFLIGHT_SYMBOL] = new Map<string, Promise<CalendarSettingsResult>>();
  }
  return globalTarget[INFLIGHT_SYMBOL];
}

/**
 * Clears the shared in-process calendar settings cache and in-flight map (for deterministic tests).
 */
export function resetCalendarSettingsCache(): void {
  getSettingsCacheMap().clear();
  getInFlightMap().clear();
}

function makeSettingsKey(backendUrl: string, tenantCode: string): string {
  return `${backendUrl}|${tenantCode}`;
}

function readCachedSettings(key: string, nowMs: number): CalendarSettingsWithMode | null {
  const cache = getSettingsCacheMap();
  const entry = cache.get(key);
  if (!entry) {
    return null;
  }

  if (entry.expiresAtMs <= nowMs) {
    cache.delete(key);
    return null;
  }

  return entry.settings;
}

function writeCachedSettings(key: string, settings: CalendarSettingsWithMode, nowMs: number): void {
  const cache = getSettingsCacheMap();
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= MAX_CALENDAR_SETTINGS_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }

  cache.set(key, {
    expiresAtMs: nowMs + CALENDAR_SETTINGS_CACHE_TTL_MS,
    settings,
  });
}

async function fetchCalendarSettingsFromUpstream(
  backendUrl: string,
  tenantCode: string,
  key: string,
  nowMs: number
): Promise<CalendarSettingsResult> {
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

  writeCachedSettings(key, parsed.data.data, nowMs);
  return { ok: true, settings: parsed.data.data };
}

/**
 * Fetches tenant public calendar settings with a short-TTL bounded cache and in-flight
 * request deduplication so concurrent booking BFF requests share one upstream call.
 */
export async function fetchCachedCalendarSettings(
  backendUrl: string,
  tenantCode: string,
  nowMs: number = Date.now()
): Promise<CalendarSettingsResult> {
  const key = makeSettingsKey(backendUrl, tenantCode);
  const cached = readCachedSettings(key, nowMs);
  if (cached !== null) {
    return { ok: true, settings: cached };
  }

  const inFlight = getInFlightMap();
  const existingRequest = inFlight.get(key);
  if (existingRequest) {
    return existingRequest;
  }

  const promise = fetchCalendarSettingsFromUpstream(backendUrl, tenantCode, key, nowMs).finally(
    () => {
      inFlight.delete(key);
    }
  );
  inFlight.set(key, promise);
  return promise;
}
