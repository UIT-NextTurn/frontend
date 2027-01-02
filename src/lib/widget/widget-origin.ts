import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';

export interface NormalizeWidgetOriginOptions {
  allowLocalhostHttp?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Normalizes a Business host origin to lowercase `scheme://host[:port]` without
 * trailing slashes, paths, queries, fragments, credentials, or wildcards.
 * Plain HTTP is restricted to `localhost` and `127.0.0.1` outside production.
 */
export function normalizeWidgetOrigin(
  rawOrigin: string,
  options: NormalizeWidgetOriginOptions = {}
): string | null {
  const trimmed = rawOrigin.trim();
  if (!trimmed || trimmed.includes('*') || trimmed.includes('?') || trimmed.includes('#')) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  if (
    parsed.username ||
    parsed.password ||
    parsed.pathname !== '/' ||
    parsed.search ||
    parsed.hash
  ) {
    return null;
  }

  if (parsed.origin === 'null') {
    return null;
  }

  if (parsed.protocol === 'http:') {
    const allowLocalhostHttp = options.allowLocalhostHttp ?? process.env.NODE_ENV !== 'production';
    const hostname = parsed.hostname.toLowerCase();
    if (!allowLocalhostHttp || (hostname !== 'localhost' && hostname !== '127.0.0.1')) {
      return null;
    }
  }

  return parsed.origin.toLowerCase();
}

/**
 * Normalizes valid entries in an `allowedOrigins` list, dropping invalid or
 * wildcard origins individually and deduplicating matches. Returns `null` when
 * the input is not a non-empty array or when zero valid origins remain.
 * Explicitly registered `http://localhost[:port]` and `http://127.0.0.1[:port]`
 * origins are permitted unless `allowLocalhostHttp: false` is passed.
 */
export function normalizeWidgetOriginList(
  rawOrigins: unknown,
  options: NormalizeWidgetOriginOptions = {}
): string[] | null {
  if (!Array.isArray(rawOrigins) || rawOrigins.length === 0) {
    return null;
  }

  const resolvedOptions: NormalizeWidgetOriginOptions = {
    allowLocalhostHttp: options.allowLocalhostHttp ?? true,
  };
  const normalized: string[] = [];
  const seen = new Set<string>();

  for (const item of rawOrigins) {
    if (typeof item !== 'string') {
      continue;
    }
    const origin = normalizeWidgetOrigin(item, resolvedOptions);
    if (!origin) {
      continue;
    }
    if (!seen.has(origin)) {
      seen.add(origin);
      normalized.push(origin);
    }
  }

  return normalized.length > 0 ? normalized : null;
}

/**
 * Checks whether a candidate origin normalizes to an exact entry in `allowedOrigins`.
 * Explicitly registered `http://localhost[:port]` and `http://127.0.0.1[:port]`
 * origins match unless `allowLocalhostHttp: false` is passed.
 */
export function isWidgetOriginAllowed(
  candidateOrigin: string,
  allowedOrigins: readonly string[],
  options: NormalizeWidgetOriginOptions = {}
): boolean {
  const normalized = normalizeWidgetOrigin(candidateOrigin, options);
  if (normalized && allowedOrigins.includes(normalized)) {
    return true;
  }

  if (options.allowLocalhostHttp === undefined) {
    const localhostNormalized = normalizeWidgetOrigin(candidateOrigin, {
      allowLocalhostHttp: true,
    });
    if (localhostNormalized && allowedOrigins.includes(localhostNormalized)) {
      return true;
    }
  }

  return false;
}

/**
 * Formats the Content-Security-Policy `frame-ancestors` directive for `/<tenantSlug>/widget`.
 */
export function buildWidgetFrameAncestorsCsp(allowedOrigins: readonly string[]): string {
  if (allowedOrigins.length === 0) {
    return "frame-ancestors 'self'";
  }

  return `frame-ancestors 'self' ${allowedOrigins.join(' ')}`;
}

/**
 * Extracts normalized `allowedOrigins` for CSP headers in proxy/edge contexts
 * without reading or exposing `widgetSecretKey`. Fails closed to `[]`.
 */
export function resolveWidgetAllowedOriginsForCsp(
  tenantSlug: string,
  rawConfig: string | undefined = process.env.WIDGET_TENANTS_CONFIG
): string[] {
  const parsedSlug = tenantCodeSchema.safeParse(tenantSlug);
  if (!parsedSlug.success || !rawConfig || !rawConfig.trim()) {
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawConfig);
  } catch {
    return [];
  }

  if (!isRecord(parsed) || !Object.hasOwn(parsed, parsedSlug.data)) {
    return [];
  }

  const entry = parsed[parsedSlug.data];
  if (!isRecord(entry)) {
    return [];
  }

  return normalizeWidgetOriginList(entry.allowedOrigins) ?? [];
}
