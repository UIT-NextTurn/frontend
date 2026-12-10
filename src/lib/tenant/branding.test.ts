import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { DEFAULT_TENANT_BRANDING, resolveTenantBranding } from './branding';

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
      logo: 'https://cdn.example.com/pk-alpha.svg',
    });
    expect(warnSpy).not.toHaveBeenCalled();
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
      brand: DEFAULT_TENANT_BRANDING.brand,
      contrast: DEFAULT_TENANT_BRANDING.contrast,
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
      logo: null,
    });
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('logo'));
  });

  it('lives in a server-only module', () => {
    const source = readFileSync(join(process.cwd(), 'src/lib/tenant/branding.ts'), 'utf8');

    expect(source).toContain("import 'server-only';");
  });
});
