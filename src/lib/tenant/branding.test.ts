import { readProjectSource } from '@/lib/testing/read-project-source';

import {
  computeBrandWashHex,
  DEFAULT_TENANT_BRANDING,
  getContrastRatio,
  resolveTenantBranding,
} from './branding';

describe('resolveTenantBranding', () => {
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it('returns the configured brand, contrast, and logo for a matching tenant slug', () => {
    const rawValue = JSON.stringify({
      'pk-alpha': {
        brand: '#123456',
        contrast: '#FEDCBA',
        logo: 'https://cdn.example.com/pk-alpha.svg',
      },
      'pk-beta': { brand: '#654321', contrast: '#000000' },
    });

    expect(resolveTenantBranding('pk-alpha', rawValue)).toEqual({
      brand: '#123456',
      contrast: '#FEDCBA',
      brandInk: '#123456',
      brandBorder: '#123456',
      focusRing: '#123456',
      logo: 'https://cdn.example.com/pk-alpha.svg',
    });
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('preserves a high-contrast light brand pair while computing surface-safe ink, border, and focus tokens', () => {
    const rawValue = JSON.stringify({
      'pk-sun': {
        brand: '#FACC15',
        contrast: '#13221D',
        logo: 'https://cdn.example.com/pk-sun.svg',
      },
    });

    const resolved = resolveTenantBranding('pk-sun', rawValue);

    expect(computeBrandWashHex('#FACC15')).toBe('#FFFAE8');
    expect(getContrastRatio('#FACC15', '#13221D')).toBeGreaterThanOrEqual(4.5);
    expect(resolved).toEqual({
      brand: '#FACC15',
      contrast: '#13221D',
      brandInk: '#0E5A4F',
      brandBorder: '#13221D',
      focusRing: '#13221D',
      logo: 'https://cdn.example.com/pk-sun.svg',
    });
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('falls back brandInk to default when a mid-tone brand passes on #F6F8F7 but fails 4.5:1 on its 10% wash or #E8ECEA', () => {
    const rawValue = JSON.stringify({
      'pk-teal': {
        brand: '#2A7D6D',
        contrast: '#FFFFFF',
      },
    });

    const washHex = computeBrandWashHex('#2A7D6D');
    const resolved = resolveTenantBranding('pk-teal', rawValue);

    expect(washHex).toBe('#EAF2F0');
    expect(getContrastRatio('#2A7D6D', '#F6F8F7')).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio('#2A7D6D', washHex)).toBeLessThan(4.5);
    expect(getContrastRatio('#2A7D6D', '#E8ECEA')).toBeLessThan(4.5);
    expect(getContrastRatio('#2A7D6D', '#E8ECEA')).toBeGreaterThanOrEqual(3.0);
    expect(resolved).toEqual({
      brand: '#2A7D6D',
      contrast: '#FFFFFF',
      brandInk: '#0E5A4F',
      brandBorder: '#2A7D6D',
      focusRing: '#2A7D6D',
      logo: null,
    });
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('uses brand for brandBorder and focusRing when it meets 3:1 but falls back to default brandInk when below 4.5:1 on light surfaces', () => {
    const rawValue = JSON.stringify({
      'pk-amber': {
        brand: '#C26B05',
        contrast: '#000000',
      },
    });

    const resolved = resolveTenantBranding('pk-amber', rawValue);

    expect(getContrastRatio('#C26B05', '#000000')).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio('#C26B05', '#F6F8F7')).toBeGreaterThanOrEqual(3.0);
    expect(getContrastRatio('#C26B05', '#E8ECEA')).toBeGreaterThanOrEqual(3.0);
    expect(getContrastRatio('#C26B05', '#F6F8F7')).toBeLessThan(4.5);
    expect(resolved).toEqual({
      brand: '#C26B05',
      contrast: '#000000',
      brandInk: '#0E5A4F',
      brandBorder: '#C26B05',
      focusRing: '#C26B05',
      logo: null,
    });
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('falls back to default branding with a warning when brand/contrast fails 4.5:1 while preserving a valid logo', () => {
    const rawValue = JSON.stringify({
      'pk-low': {
        brand: '#FACC15',
        contrast: '#FFFFFF',
        logo: 'https://cdn.example.com/pk-low.svg',
      },
    });

    expect(resolveTenantBranding('pk-low', rawValue)).toEqual({
      ...DEFAULT_TENANT_BRANDING,
      logo: 'https://cdn.example.com/pk-low.svg',
    });
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('insufficient brand/contrast'));
  });

  it('returns the default pair for an unknown tenant slug without warning', () => {
    const rawValue = JSON.stringify({
      'pk-alpha': { brand: '#123456', contrast: '#FFFFFF' },
    });

    expect(resolveTenantBranding('pk-unknown', rawValue)).toEqual(DEFAULT_TENANT_BRANDING);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('returns the default pair when TENANT_BRANDING is absent or blank without warning', () => {
    expect(resolveTenantBranding('pk-alpha', undefined)).toEqual(DEFAULT_TENANT_BRANDING);
    expect(resolveTenantBranding('pk-alpha', '   ')).toEqual(DEFAULT_TENANT_BRANDING);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('returns the default pair and warns on malformed JSON instead of throwing', () => {
    let branding: ReturnType<typeof resolveTenantBranding> | undefined;

    expect(() => {
      branding = resolveTenantBranding('pk-alpha', '{"pk-alpha":');
    }).not.toThrow();

    expect(branding).toEqual(DEFAULT_TENANT_BRANDING);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('malformed JSON'));
  });

  it('returns the default pair and warns when the JSON root is not an object', () => {
    expect(resolveTenantBranding('pk-alpha', '["pk-alpha"]')).toEqual(DEFAULT_TENANT_BRANDING);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('JSON object'));
  });

  it('returns the default pair and warns when a matched entry is not an object', () => {
    const rawValue = JSON.stringify({ 'pk-alpha': '#123456' });

    expect(resolveTenantBranding('pk-alpha', rawValue)).toEqual(DEFAULT_TENANT_BRANDING);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('entry "pk-alpha"'));
  });

  it('discards a valid brand when contrast is missing and preserves a valid logo', () => {
    const rawValue = JSON.stringify({
      'pk-alpha': {
        brand: '#123456',
        logo: 'https://cdn.example.com/pk-alpha.svg',
      },
    });

    expect(resolveTenantBranding('pk-alpha', rawValue)).toEqual({
      ...DEFAULT_TENANT_BRANDING,
      logo: 'https://cdn.example.com/pk-alpha.svg',
    });
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('brand/contrast'));
  });

  it.each([
    { scenario: 'contrast is malformed', entry: { brand: '#123456', contrast: 'white' } },
    { scenario: 'brand is malformed', entry: { brand: '#12345', contrast: '#FFFFFF' } },
    { scenario: 'brand is missing', entry: { contrast: '#FFFFFF' } },
  ])('uses the default pair and warns when $scenario', ({ entry }) => {
    const rawValue = JSON.stringify({ 'pk-alpha': entry });

    expect(resolveTenantBranding('pk-alpha', rawValue)).toEqual(DEFAULT_TENANT_BRANDING);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('brand/contrast'));
  });

  it('keeps the default pair and a valid logo for a logo-only entry without warning', () => {
    const rawValue = JSON.stringify({
      'pk-alpha': { logo: 'https://cdn.example.com/pk-alpha.svg' },
    });

    expect(resolveTenantBranding('pk-alpha', rawValue)).toEqual({
      ...DEFAULT_TENANT_BRANDING,
      logo: 'https://cdn.example.com/pk-alpha.svg',
    });
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it.each([
    { scenario: 'a javascript URL', logo: 'javascript:alert(1)' },
    { scenario: 'a relative URL', logo: '/branding/pk-alpha.svg' },
    { scenario: 'a non-string value', logo: 42 },
  ])('drops $scenario logo and keeps the configured brand pair', ({ logo }) => {
    const rawValue = JSON.stringify({
      'pk-alpha': { brand: '#123456', contrast: '#FEDCBA', logo },
    });

    expect(resolveTenantBranding('pk-alpha', rawValue)).toEqual({
      brand: '#123456',
      contrast: '#FEDCBA',
      brandInk: '#123456',
      brandBorder: '#123456',
      focusRing: '#123456',
      logo: null,
    });
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('logo'));
  });

  it('lives in a server-only module', () => {
    const source = readProjectSource('src/lib/tenant/branding.ts');

    expect(source).toContain("import 'server-only';");
  });
});
