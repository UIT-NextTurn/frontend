import 'server-only';

import { z } from 'zod';

import { resolveLazyBackendUrl } from '@/lib/bff/portal-auth-proxy';
import { DEFAULT_TENANT_TIMEZONE, resolveValidTimeZone } from '@/lib/bff/server-clock';

const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 2_000;

interface TenantTimeZoneCacheEntry {
  expiresAtMs: number;
  timeZone: string;
}

const CACHE_SYMBOL = Symbol.for('nextturn.bff.tenantTimeZoneCache');

interface GlobalWithTenantTimeZoneCache {
  [CACHE_SYMBOL]?: Map<string, TenantTimeZoneCacheEntry>;
}

function getCacheMap(): Map<string, TenantTimeZoneCacheEntry> {
  const globalTarget = globalThis as typeof globalThis & GlobalWithTenantTimeZoneCache;
  if (!globalTarget[CACHE_SYMBOL]) {
    globalTarget[CACHE_SYMBOL] = new Map<string, TenantTimeZoneCacheEntry>();
  }
  return globalTarget[CACHE_SYMBOL];
}

/**
 * Clears the in-process per-Tenant timezone cache (for deterministic tests).
 */
export function resetTenantTimeZoneCache(): void {
  getCacheMap().clear();
}

function readCachedTimeZone(tenantCode: string, nowMs: number): string | null {
  const cache = getCacheMap();
  const entry = cache.get(tenantCode);
  if (!entry) {
    return null;
  }

  if (entry.expiresAtMs <= nowMs) {
    cache.delete(tenantCode);
    return null;
  }

  return entry.timeZone;
}

function writeCachedTimeZone(tenantCode: string, timeZone: string, nowMs: number): void {
  const cache = getCacheMap();
  if (cache.has(tenantCode)) {
    cache.delete(tenantCode);
  } else if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }

  cache.set(tenantCode, {
    expiresAtMs: nowMs + CACHE_TTL_MS,
    timeZone,
  });
}

const publicCalendarSettingsTimeZoneEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.object({
    timeZone: z.string().nullish(),
  }),
});

/**
 * Resolves and caches a Tenant's IANA `timeZone` from
 * `GET /api/v1/public/calendar/settings` for 60 seconds, falling back
 * deterministically to `UTC` on upstream errors or invalid timezone values.
 */
export async function resolveTenantTimeZone(
  tenantCode: string,
  nowMs: number = Date.now()
): Promise<string> {
  const normalizedTenant = tenantCode.trim();
  if (!normalizedTenant) {
    return DEFAULT_TENANT_TIMEZONE;
  }

  const cached = readCachedTimeZone(normalizedTenant, nowMs);
  if (cached !== null) {
    return cached;
  }

  const backendUrl = resolveLazyBackendUrl();
  if (!backendUrl) {
    return DEFAULT_TENANT_TIMEZONE;
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${backendUrl}/api/v1/public/calendar/settings`, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'X-Tenant-Code': normalizedTenant,
      },
      credentials: 'omit',
    });
  } catch {
    return DEFAULT_TENANT_TIMEZONE;
  }

  if (!upstream.ok) {
    return DEFAULT_TENANT_TIMEZONE;
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return DEFAULT_TENANT_TIMEZONE;
  }

  const parsed = publicCalendarSettingsTimeZoneEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    return DEFAULT_TENANT_TIMEZONE;
  }

  const resolvedTimeZone = resolveValidTimeZone(parsed.data.data.timeZone);
  writeCachedTimeZone(normalizedTenant, resolvedTimeZone, nowMs);
  return resolvedTimeZone;
}
