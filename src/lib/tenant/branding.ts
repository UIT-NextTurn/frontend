import 'server-only';

import { isSafeHttpUrl } from '@/lib/bff/safe-url';

export interface TenantBranding {
  brand: string;
  contrast: string;
  brandInk: string;
  brandBorder: string;
  focusRing: string;
  logo: string | null;
}

export const DEFAULT_TENANT_BRANDING: TenantBranding = {
  brand: '#0E5A4F',
  contrast: '#FFFFFF',
  brandInk: '#0E5A4F',
  brandBorder: '#0E5A4F',
  focusRing: '#0E5A4F',
  logo: null,
};

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const CUSTOMER_LIGHT_SURFACES = ['#FFFFFF', '#F6F8F7', '#E8ECEA'] as const;
const BRAND_WASH_WEIGHT = 0.1;
const WCAG_TEXT_CONTRAST_MIN = 4.5;
const WCAG_NON_TEXT_CONTRAST_MIN = 3.0;

function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR_PATTERN.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function linearizeSrgbChannel(channelByte: number): number {
  const srgb = channelByte / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

export function getRelativeLuminance(hex: string): number {
  const red = linearizeSrgbChannel(Number.parseInt(hex.slice(1, 3), 16));
  const green = linearizeSrgbChannel(Number.parseInt(hex.slice(3, 5), 16));
  const blue = linearizeSrgbChannel(Number.parseInt(hex.slice(5, 7), 16));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function getContrastRatio(hexA: string, hexB: string): number {
  const lumA = getRelativeLuminance(hexA);
  const lumB = getRelativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export function computeBrandWashHex(brandHex: string): string {
  const mixChannel = (offset: number) =>
    Math.round(
      Number.parseInt(brandHex.slice(offset, offset + 2), 16) * BRAND_WASH_WEIGHT +
        255 * (1 - BRAND_WASH_WEIGHT)
    )
      .toString(16)
      .toUpperCase()
      .padStart(2, '0');

  return `#${mixChannel(1)}${mixChannel(3)}${mixChannel(5)}`;
}

function meetsContrastOnAllSurfaces(
  foregroundHex: string,
  surfaces: readonly string[],
  minRatio: number
): boolean {
  return surfaces.every((surface) => getContrastRatio(foregroundHex, surface) >= minRatio);
}

function resolveBrandInk(brand: string, surfaces: readonly string[]): string {
  return meetsContrastOnAllSurfaces(brand, surfaces, WCAG_TEXT_CONTRAST_MIN)
    ? brand
    : DEFAULT_TENANT_BRANDING.brandInk;
}

function resolveBrandBorder(brand: string, contrast: string, surfaces: readonly string[]): string {
  if (meetsContrastOnAllSurfaces(brand, surfaces, WCAG_NON_TEXT_CONTRAST_MIN)) {
    return brand;
  }
  if (meetsContrastOnAllSurfaces(contrast, surfaces, WCAG_NON_TEXT_CONTRAST_MIN)) {
    return contrast;
  }
  return DEFAULT_TENANT_BRANDING.brandBorder;
}

function resolveFocusRing(brand: string, contrast: string, surfaces: readonly string[]): string {
  if (meetsContrastOnAllSurfaces(brand, surfaces, WCAG_NON_TEXT_CONTRAST_MIN)) {
    return brand;
  }
  if (meetsContrastOnAllSurfaces(contrast, surfaces, WCAG_NON_TEXT_CONTRAST_MIN)) {
    return contrast;
  }
  return DEFAULT_TENANT_BRANDING.focusRing;
}

/**
 * Resolves the white-label brand pair, surface-safe ink/focus tokens, and logo
 * for a Tenant slug from the TENANT_BRANDING environment map. Branding never
 * fails a request: malformed input, low-contrast pairs, and unknown slugs fall
 * back to the default pair.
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
    const pairContrast = getContrastRatio(entry.brand, entry.contrast);
    if (pairContrast >= WCAG_TEXT_CONTRAST_MIN) {
      brand = entry.brand;
      contrast = entry.contrast;
    } else {
      console.warn(
        `TENANT_BRANDING entry "${tenantSlug}" has insufficient brand/contrast ratio (${pairContrast.toFixed(2)}:1 < 4.5:1); using the default tenant brand.`
      );
    }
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

  const lightSurfaces = [...CUSTOMER_LIGHT_SURFACES, computeBrandWashHex(brand)];

  return {
    brand,
    contrast,
    brandInk: resolveBrandInk(brand, lightSurfaces),
    brandBorder: resolveBrandBorder(brand, contrast, lightSurfaces),
    focusRing: resolveFocusRing(brand, contrast, lightSurfaces),
    logo,
  };
}
