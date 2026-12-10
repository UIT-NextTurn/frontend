import 'server-only';

import { isSafeHttpUrl } from '@/lib/bff/safe-url';

export interface TenantBranding {
  brand: string;
  contrast: string;
  logo: string | null;
}

export const DEFAULT_TENANT_BRANDING: TenantBranding = {
  brand: '#0E5A4F',
  contrast: '#FFFFFF',
  logo: null,
};

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR_PATTERN.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Resolves the white-label brand pair and logo for a Tenant slug from the
 * TENANT_BRANDING environment map. Branding never fails a request: malformed
 * input and unknown slugs fall back to the default pair.
 */
export function resolveTenantBranding(
  tenantSlug: string,
  rawValue: string | undefined = process.env.TENANT_BRANDING
): TenantBranding {
  if (rawValue === undefined || rawValue.trim() === '') {
    return { ...DEFAULT_TENANT_BRANDING };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawValue);
  } catch {
    console.warn('TENANT_BRANDING contains malformed JSON; using default tenant branding.');
    return { ...DEFAULT_TENANT_BRANDING };
  }

  if (!isRecord(parsed)) {
    console.warn(
      'TENANT_BRANDING must be a JSON object keyed by tenant slug; using default tenant branding.'
    );
    return { ...DEFAULT_TENANT_BRANDING };
  }

  if (!Object.hasOwn(parsed, tenantSlug)) {
    return { ...DEFAULT_TENANT_BRANDING };
  }

  const entry = parsed[tenantSlug];
  if (!isRecord(entry)) {
    console.warn(
      `TENANT_BRANDING entry "${tenantSlug}" must be an object; using default tenant branding.`
    );
    return { ...DEFAULT_TENANT_BRANDING };
  }

  let brand = DEFAULT_TENANT_BRANDING.brand;
  let contrast = DEFAULT_TENANT_BRANDING.contrast;

  if (isHexColor(entry.brand) && isHexColor(entry.contrast)) {
    brand = entry.brand;
    contrast = entry.contrast;
  } else if (entry.brand !== undefined || entry.contrast !== undefined) {
    console.warn(
      `TENANT_BRANDING entry "${tenantSlug}" has a missing or malformed brand/contrast pair; using the default tenant brand.`
    );
  }

  let logo: string | null = null;
  if (typeof entry.logo === 'string' && isSafeHttpUrl(entry.logo)) {
    logo = entry.logo;
  } else if (entry.logo !== undefined) {
    console.warn(
      `TENANT_BRANDING entry "${tenantSlug}" has an invalid logo URL; dropping the logo.`
    );
  }

  return { brand, contrast, logo };
}
