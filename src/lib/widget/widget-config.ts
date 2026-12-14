import 'server-only';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import {
  normalizeWidgetOriginList,
  type NormalizeWidgetOriginOptions,
} from '@/lib/widget/widget-origin';

const DELIMITER_PATTERN = /[|\r\n]/;

export interface WidgetTenantConfig {
  tenantCode: string;
  widgetApiKey: string;
  widgetSecretKey: string;
  allowedOrigins: string[];
}

export interface WidgetTenantPublicConfig {
  configured: boolean;
  widgetApiKey: string | null;
  allowedOrigins: string[];
  hasSecret: boolean;
}

export type WidgetConfigFailureReason =
  'missing_env' | 'malformed_json' | 'not_configured' | 'invalid_entry';

export type WidgetConfigParseResult =
  { ok: true; config: WidgetTenantConfig } | { ok: false; reason: WidgetConfigFailureReason };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Resolves and validates the server-only Widget integration configuration for
 * a single Tenant from `WIDGET_TENANTS_CONFIG`. Fails closed on malformed JSON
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

  if (!isRecord(parsed)) {
    console.warn(
      '[widget-config] WIDGET_TENANTS_CONFIG must be a JSON object keyed by tenant slug.'
    );
    return { ok: false, reason: 'malformed_json' };
  }

  const tenantCode = parsedSlug.data;
  if (!Object.hasOwn(parsed, tenantCode)) {
    return { ok: false, reason: 'not_configured' };
  }

  const entry = parsed[tenantCode];
  if (!isRecord(entry)) {
    console.warn(`[widget-config] Invalid config entry for tenant "${tenantCode}".`);
    return { ok: false, reason: 'invalid_entry' };
  }

  const widgetApiKey = typeof entry.widgetApiKey === 'string' ? entry.widgetApiKey.trim() : '';
  const widgetSecretKey =
    typeof entry.widgetSecretKey === 'string' ? entry.widgetSecretKey.trim() : '';

  if (!widgetApiKey || DELIMITER_PATTERN.test(widgetApiKey) || !widgetSecretKey) {
    console.warn(`[widget-config] Invalid widget credentials for tenant "${tenantCode}".`);
    return { ok: false, reason: 'invalid_entry' };
  }

  const allowedOrigins = normalizeWidgetOriginList(entry.allowedOrigins, originOptions);
  if (!allowedOrigins) {
    console.warn(`[widget-config] Invalid allowedOrigins for tenant "${tenantCode}".`);
    return { ok: false, reason: 'invalid_entry' };
  }

  return {
    ok: true,
    config: {
      tenantCode,
      widgetApiKey,
      widgetSecretKey,
      allowedOrigins,
    },
  };
}

/**
 * Projects only non-secret Widget configuration metadata for Server Components.
 * `widgetSecretKey` is never included in the returned object.
 */
export function getWidgetTenantPublicConfig(
  tenantSlug: string,
  rawValue: string | undefined = process.env.WIDGET_TENANTS_CONFIG
): WidgetTenantPublicConfig {
  const result = resolveWidgetTenantConfig(tenantSlug, rawValue);
  if (!result.ok) {
    return {
      configured: false,
      widgetApiKey: null,
      allowedOrigins: [],
      hasSecret: false,
    };
  }

  return {
    configured: true,
    widgetApiKey: result.config.widgetApiKey,
    allowedOrigins: result.config.allowedOrigins,
    hasSecret: true,
  };
}
