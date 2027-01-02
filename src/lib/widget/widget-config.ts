import 'server-only';

import { LRUCache } from 'lru-cache';
import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { getServerEnv } from '@/lib/env';
import {
  normalizeWidgetOriginList,
  type NormalizeWidgetOriginOptions,
} from '@/lib/widget/widget-origin';

const DELIMITER_PATTERN = /[|\r\n]/;

/**
 * Server-side TTL for cached `GET /api/v1/public/tenants/{tenantCode}/widget-config` responses.
 */
export const WIDGET_CONFIG_CACHE_TTL_MS = 20_000;
const WIDGET_CONFIG_CACHE_MAX_ENTRIES = 500;
const WIDGET_CONFIG_CACHE_SYMBOL = Symbol.for('nextturn.widget.publicConfigCache');

const widgetTenantsMapSchema = z.record(z.string(), z.unknown());

const widgetTenantEntrySchema = z.object({
  widgetApiKey: z
    .string()
    .trim()
    .min(1)
    .refine((value) => !DELIMITER_PATTERN.test(value)),
  widgetSecretKey: z.string().trim().min(1).optional(),
  allowedOrigins: z.unknown(),
});

const publicWidgetConfigResponseSchema = z.object({
  tenantCode: z.string().trim().min(1),
  tenantName: z.string().optional(),
  configured: z.boolean(),
  widgetApiKey: z
    .string()
    .trim()
    .min(1)
    .refine((value) => !DELIMITER_PATTERN.test(value))
    .nullable()
    .optional(),
  hasSecret: z.boolean(),
  allowedOrigins: z.unknown(),
});

const publicWidgetConfigEnvelopeSchema = z.object({
  success: z.literal(true),
  data: publicWidgetConfigResponseSchema,
});

export interface WidgetTenantConfig {
  tenantCode: string;
  widgetApiKey: string;
  widgetSecretKey?: string;
  allowedOrigins: string[];
}

export interface WidgetTenantPublicConfig {
  configured: boolean;
  widgetApiKey: string | null;
  allowedOrigins: string[];
  hasSecret: boolean;
}

export interface ResolvedWidgetPublicConfig extends WidgetTenantPublicConfig {
  tenantCode: string;
  tenantName?: string;
}

export type WidgetConfigFailureReason =
  | 'missing_env'
  | 'malformed_json'
  | 'not_configured'
  | 'invalid_entry'
  | 'tenant_inactive'
  | 'backend_unavailable';

export type WidgetConfigParseResult =
  { ok: true; config: WidgetTenantConfig } | { ok: false; reason: WidgetConfigFailureReason };

export type WidgetPublicConfigResult =
  | { ok: true; config: ResolvedWidgetPublicConfig }
  | { ok: false; reason: WidgetConfigFailureReason };

export interface FetchWidgetTenantPublicConfigOptions {
  backendUrl?: string;
  rawFallbackConfig?: string | undefined;
  originOptions?: NormalizeWidgetOriginOptions;
  nowMs?: number;
  bypassCache?: boolean;
}

interface CachedWidgetPublicConfig {
  expiresAtMs: number;
  result: WidgetPublicConfigResult;
}

interface GlobalWithWidgetConfigCache {
  [WIDGET_CONFIG_CACHE_SYMBOL]?: LRUCache<string, CachedWidgetPublicConfig>;
}

function getWidgetConfigCache(): LRUCache<string, CachedWidgetPublicConfig> {
  const globalObject = globalThis as GlobalWithWidgetConfigCache;
  if (!globalObject[WIDGET_CONFIG_CACHE_SYMBOL]) {
    globalObject[WIDGET_CONFIG_CACHE_SYMBOL] = new LRUCache<string, CachedWidgetPublicConfig>({
      max: WIDGET_CONFIG_CACHE_MAX_ENTRIES,
      ttl: WIDGET_CONFIG_CACHE_TTL_MS,
    });
  }
  return globalObject[WIDGET_CONFIG_CACHE_SYMBOL];
}

/**
 * Clears the in-memory public Widget config TTL cache (for tests).
 */
export function resetWidgetConfigCache(): void {
  getWidgetConfigCache().clear();
}

/**
 * Drops cached public Widget config entries for a single Tenant so Allowed Origin
 * or Widget Secret Key mutations take effect immediately on this server instance.
 * Other instances converge within `WIDGET_CONFIG_CACHE_TTL_MS`.
 */
export function invalidateWidgetTenantConfigCache(tenantCode: string): void {
  const normalized = tenantCode.trim();
  if (!normalized) {
    return;
  }

  const cache = getWidgetConfigCache();
  const suffix = `::${normalized}`;
  for (const key of Array.from(cache.keys())) {
    if (key === suffix || key.endsWith(suffix)) {
      cache.delete(key);
    }
  }
}

function unconfiguredPublicConfig(): WidgetTenantPublicConfig {
  return {
    configured: false,
    widgetApiKey: null,
    allowedOrigins: [],
    hasSecret: false,
  };
}

/**
 * Resolves and validates the offline fallback Widget integration configuration
 * for a single Tenant from `WIDGET_TENANTS_CONFIG`. Fails closed on malformed JSON
 * or invalid origin/key entries without logging secret values.
 */
export function resolveWidgetTenantConfig(
  tenantSlug: string,
  rawValue: string | undefined = process.env.WIDGET_TENANTS_CONFIG,
  originOptions: NormalizeWidgetOriginOptions = {}
): WidgetConfigParseResult {
  const parsedSlug = tenantCodeSchema.safeParse(tenantSlug);
  if (!parsedSlug.success) {
    return { ok: false, reason: 'invalid_entry' };
  }

  if (rawValue === undefined || rawValue.trim() === '') {
    return { ok: false, reason: 'missing_env' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawValue);
  } catch {
    console.warn('[widget-config] WIDGET_TENANTS_CONFIG contains malformed JSON; failing closed.');
    return { ok: false, reason: 'malformed_json' };
  }

  const parsedMap = widgetTenantsMapSchema.safeParse(parsed);
  if (!parsedMap.success) {
    console.warn(
      '[widget-config] WIDGET_TENANTS_CONFIG must be a JSON object keyed by tenant slug.'
    );
    return { ok: false, reason: 'malformed_json' };
  }

  const tenantCode = parsedSlug.data;
  if (!Object.hasOwn(parsedMap.data, tenantCode)) {
    return { ok: false, reason: 'not_configured' };
  }

  const parsedEntry = widgetTenantEntrySchema.safeParse(parsedMap.data[tenantCode]);
  if (!parsedEntry.success) {
    console.warn(`[widget-config] Invalid widget credentials for tenant "${tenantCode}".`);
    return { ok: false, reason: 'invalid_entry' };
  }

  const { widgetApiKey, widgetSecretKey } = parsedEntry.data;
  const allowedOrigins = normalizeWidgetOriginList(parsedEntry.data.allowedOrigins, originOptions);
  if (!allowedOrigins) {
    console.warn(`[widget-config] Invalid allowedOrigins for tenant "${tenantCode}".`);
    return { ok: false, reason: 'invalid_entry' };
  }

  return {
    ok: true,
    config: {
      tenantCode,
      widgetApiKey,
      ...(widgetSecretKey !== undefined ? { widgetSecretKey } : {}),
      allowedOrigins,
    },
  };
}

function resolvePublicConfigFromFallback(
  tenantCode: string,
  rawFallbackConfig: string | undefined,
  originOptions: NormalizeWidgetOriginOptions
): WidgetPublicConfigResult {
  const fallback = resolveWidgetTenantConfig(tenantCode, rawFallbackConfig, originOptions);
  if (!fallback.ok) {
    return fallback;
  }

  return {
    ok: true,
    config: {
      tenantCode: fallback.config.tenantCode,
      configured: true,
      widgetApiKey: fallback.config.widgetApiKey,
      allowedOrigins: fallback.config.allowedOrigins,
      hasSecret: fallback.config.widgetSecretKey !== undefined,
    },
  };
}

function resolveBackendUrl(explicit?: string): string | null {
  if (explicit !== undefined) {
    const trimmed = explicit.trim().replace(/\/+$/, '');
    return trimmed || null;
  }

  try {
    return getServerEnv().backendUrl;
  } catch {
    return null;
  }
}

/**
 * Fetches non-secret Widget configuration from
 * `GET /api/v1/public/tenants/{tenantCode}/widget-config` with a short
 * server-side TTL cache (`WIDGET_CONFIG_CACHE_TTL_MS`). Falls back to optional
 * `WIDGET_TENANTS_CONFIG` only outside production when backend URL is unset or
 * unreachable.
 */
export async function fetchWidgetTenantPublicConfig(
  tenantSlug: string,
  options: FetchWidgetTenantPublicConfigOptions = {}
): Promise<WidgetPublicConfigResult> {
  const parsedSlug = tenantCodeSchema.safeParse(tenantSlug);
  if (!parsedSlug.success) {
    return { ok: false, reason: 'invalid_entry' };
  }
  const tenantCode = parsedSlug.data;
  const originOptions = options.originOptions ?? {};
  const rawFallbackConfig = options.rawFallbackConfig ?? process.env.WIDGET_TENANTS_CONFIG;
  const hasFallbackConfig = rawFallbackConfig !== undefined && rawFallbackConfig.trim() !== '';
  const allowStaticFallback = process.env.NODE_ENV !== 'production' && hasFallbackConfig;
  const backendUrl = resolveBackendUrl(options.backendUrl);

  if (!backendUrl) {
    if (allowStaticFallback) {
      return resolvePublicConfigFromFallback(tenantCode, rawFallbackConfig, originOptions);
    }
    return { ok: false, reason: 'backend_unavailable' };
  }

  const nowMs = options.nowMs ?? Date.now();
  const cacheKey = `${backendUrl}::${tenantCode}`;
  const cache = getWidgetConfigCache();
  if (!options.bypassCache) {
    const cached = cache.get(cacheKey);
    if (cached && cached.expiresAtMs > nowMs) {
      return cached.result;
    }
  }

  let upstream: Response;
  try {
    upstream = await fetch(
      `${backendUrl}/api/v1/public/tenants/${encodeURIComponent(tenantCode)}/widget-config`,
      {
        method: 'GET',
        cache: 'no-store',
        credentials: 'omit',
        headers: {
          Accept: 'application/json',
        },
      }
    );
  } catch {
    if (allowStaticFallback) {
      return resolvePublicConfigFromFallback(tenantCode, rawFallbackConfig, originOptions);
    }
    return { ok: false, reason: 'backend_unavailable' };
  }

  if (upstream.status === 404) {
    const notFoundResult: WidgetPublicConfigResult = { ok: false, reason: 'not_configured' };
    cache.set(cacheKey, {
      expiresAtMs: nowMs + WIDGET_CONFIG_CACHE_TTL_MS,
      result: notFoundResult,
    });
    return notFoundResult;
  }

  if (upstream.status === 403) {
    return { ok: false, reason: 'tenant_inactive' };
  }

  if (!upstream.ok) {
    return { ok: false, reason: 'backend_unavailable' };
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return { ok: false, reason: 'backend_unavailable' };
  }

  const parsedEnvelope = publicWidgetConfigEnvelopeSchema.safeParse(payload);
  if (!parsedEnvelope.success) {
    return { ok: false, reason: 'backend_unavailable' };
  }
  const configData = parsedEnvelope.data.data;

  const allowedOrigins = normalizeWidgetOriginList(configData.allowedOrigins, originOptions) ?? [];
  const widgetApiKey = configData.widgetApiKey ?? null;
  const configured =
    configData.configured &&
    Boolean(widgetApiKey) &&
    configData.hasSecret &&
    allowedOrigins.length > 0;

  const result: WidgetPublicConfigResult = {
    ok: true,
    config: {
      tenantCode: configData.tenantCode,
      tenantName: configData.tenantName,
      configured,
      widgetApiKey,
      allowedOrigins,
      hasSecret: configData.hasSecret,
    },
  };

  cache.set(cacheKey, {
    expiresAtMs: nowMs + WIDGET_CONFIG_CACHE_TTL_MS,
    result,
  });
  return result;
}

/**
 * Projects only non-secret Widget configuration metadata for Server Components.
 * `widgetSecretKey` is never included in the returned object.
 */
export async function getWidgetTenantPublicConfig(
  tenantSlug: string,
  options: FetchWidgetTenantPublicConfigOptions = {}
): Promise<WidgetTenantPublicConfig> {
  const result = await fetchWidgetTenantPublicConfig(tenantSlug, options);
  if (!result.ok) {
    return unconfiguredPublicConfig();
  }

  return {
    configured: result.config.configured,
    widgetApiKey: result.config.widgetApiKey,
    allowedOrigins: result.config.allowedOrigins,
    hasSecret: result.config.hasSecret,
  };
}

/**
 * Resolves normalized `allowedOrigins` for CSP `frame-ancestors` headers in proxy
 * contexts using the TTL-cached DB config with optional env fallback. Fails closed to `[]`.
 */
export async function fetchWidgetAllowedOriginsForCsp(
  tenantSlug: string,
  options: FetchWidgetTenantPublicConfigOptions = {}
): Promise<string[]> {
  const result = await fetchWidgetTenantPublicConfig(tenantSlug, options);
  if (!result.ok) {
    return [];
  }
  return result.config.allowedOrigins;
}
