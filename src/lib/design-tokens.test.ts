import fs from 'node:fs';
import path from 'node:path';

import { readProjectSource } from '@test-support/read-project-source';

const ROOT_TOKENS = {
  '--nt-surface': '#ffffff',
  '--nt-rule': '#d4dcd8',
  '--nt-ink': '#13221d',
  '--nt-ink-muted': '#465952',
  '--nt-platform-accent': '#1d4e78',

  '--nt-brand': '#0e5a4f',
  '--nt-brand-strong': '#094038',
  '--nt-brand-wash': '#e3f1ee',
  '--nt-brand-border': '#86b8b0',
  '--nt-brand-ink': '#0e5a4f',
  '--nt-brand-foreground': '#ffffff',
  '--nt-focus-ring': '#0e5a4f',

  '--nt-tenant-brand': '#0e5a4f',
  '--nt-tenant-brand-border': '#0e5a4f',
  '--nt-tenant-brand-contrast': '#ffffff',
  '--nt-tenant-brand-ink': '#0e5a4f',
  '--nt-tenant-focus-ring': '#0e5a4f',
} as const;

const DERIVED_TENANT_TOKENS = {
  '--nt-tenant-brand-strong': 'color-mix(in srgb, var(--nt-tenant-brand) 82%, black)',
  '--nt-tenant-brand-wash': 'color-mix(in srgb, var(--nt-tenant-brand) 10%, white)',
} as const;

const STATIC_THEME_TOKENS = {
  '--nt-paper': '#f3f5f4',
  '--nt-well': '#e8ecea',
  '--nt-rule-strong': '#748880',
  '--nt-ink-subtle': '#5b6d66',
  '--nt-rail-tenant': '#0f2925',
  '--nt-on-brand': '#ffffff',

  '--nt-customer-canvas': '#f6f8f7',
  '--nt-customer-card': '#ffffff',
  '--nt-ticket-perforation': '#cbd5d0',

  '--nt-lobby-bg': '#0c1816',
  '--nt-lobby-panel': '#122320',
  '--nt-lobby-divider': '#182c28',
  '--nt-lobby-ink': '#f1f6f4',
  '--nt-lobby-muted': '#9ab0a9',
  '--nt-lobby-call-beacon': '#f59e0b',
  '--nt-lobby-serve-dot': '#34d399',

  '--nt-platform-canvas': '#f1f2f4',
  '--nt-platform-surface': '#ffffff',
  '--nt-platform-rail': '#181c22',
  '--nt-platform-banner': '#1f242d',
  '--nt-platform-accent-strong': '#153a5b',
  '--nt-platform-accent-wash': '#e6eff7',

  '--nt-amber-ink': '#92400e',
  '--nt-amber-wash': '#fef3c7',
  '--nt-amber-border': '#f59e0b',
  '--nt-moss-ink': '#2d6a4f',
  '--nt-moss-wash': '#edf6f1',
  '--nt-moss-border': '#c7e0d3',
  '--nt-crimson-ink': '#b42318',
  '--nt-crimson-wash': '#fee4e2',
  '--nt-crimson-border': '#fca5a5',
  '--nt-status-positive-ink': '#0e5a4f',
  '--nt-status-positive-wash': '#e3f1ee',
  '--nt-status-positive-border': '#86b8b0',
  '--nt-status-appointment-bg': '#0e5a4f',
  '--nt-status-appointment-ink': '#ffffff',

  '--nt-focus-ring-inverse': '#f3f5f4',
  '--nt-focus-ring-platform': '#1d4e78',
  '--nt-focus-ring-danger': '#b42318',

  '--nt-radius-instrument': '4px',
  '--nt-radius-control': '6px',
  '--nt-radius-pane': '10px',
  '--nt-radius-ticket': '14px',

  '--nt-shadow-calling': '0 4px 14px rgba(19, 34, 29, 0.08), 0 0 0 1px #f59e0b',
  '--nt-shadow-popover': '0 8px 20px -4px rgba(19, 34, 29, 0.1), 0 0 0 1px #d4dcd8',
  '--nt-shadow-modal': '0 24px 48px -12px rgba(19, 34, 29, 0.18), 0 0 0 1px #d4dcd8',
  '--nt-shadow-skip-link-focus': '0 0 0 6px var(--nt-surface), var(--shadow-nt-modal)',
} as const;

const INLINE_THEME_TOKENS = {
  ...ROOT_TOKENS,
  ...DERIVED_TENANT_TOKENS,
} as const;

const ALL_TOKENS = {
  ...INLINE_THEME_TOKENS,
  ...STATIC_THEME_TOKENS,
} as const;

function normalize(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function toThemeVariableName(tokenName: string): string {
  if (tokenName.startsWith('--nt-radius-')) {
    return `--radius-nt-${tokenName.replace('--nt-radius-', '')}`;
  }
  if (tokenName.startsWith('--nt-shadow-')) {
    return `--shadow-nt-${tokenName.replace('--nt-shadow-', '')}`;
  }
  return `--color-nt-${tokenName.replace('--nt-', '')}`;
}

function extractBlock(css: string, selector: string): string {
  const start = css.indexOf(selector);
  if (start === -1) {
    return '';
  }
  const blockStart = css.indexOf('{', start);
  const blockEnd = css.indexOf('}', blockStart);
  return blockStart === -1 || blockEnd === -1 ? '' : css.slice(blockStart + 1, blockEnd);
}

function parseDeclarations(block: string, pattern: RegExp): Map<string, string> {
  const declarations = new Map<string, string>();
  for (const match of block.matchAll(pattern)) {
    declarations.set(match[1], normalize(match[2]));
  }
  return declarations;
}

function parseDocumentedTokens(markdown: string): Map<string, string> {
  const tokens = new Map<string, string>();
  const rowPattern = /^\|\s*`(--nt-[a-z-]+)`\s*\|\s*`([^`]+)`\s*\|/gm;
  for (const match of markdown.matchAll(rowPattern)) {
    tokens.set(match[1], normalize(match[2]));
  }
  return tokens;
}

describe('design token contract', () => {
  const css = readProjectSource('src/app/globals.css');
  const rootDeclarations = parseDeclarations(
    extractBlock(css, ':root {'),
    /(--nt-[a-z-]+)\s*:\s*([^;]+);/g
  );
  const derivedDeclarations = parseDeclarations(
    extractBlock(css, ":root,\n[data-tenant-slug],\n[data-tenant-theme='customer']"),
    /(--nt-[a-z-]+)\s*:\s*([^;]+);/g
  );
  const staticThemeBlock = extractBlock(css, '@theme {');
  const staticThemeDeclarations = parseDeclarations(
    staticThemeBlock,
    /(--(?:color|radius|shadow)-nt-[a-z-]+)\s*:\s*([^;]+);/g
  );
  const inlineThemeBlock = extractBlock(css, '@theme inline');
  const inlineThemeDeclarations = parseDeclarations(
    inlineThemeBlock,
    /(--(?:color|radius|shadow)-nt-[a-z-]+)\s*:\s*([^;]+);/g
  );

  it('declares the 17 direct :root tokens and 2 unconditional color-mix() tenant tokens without @supports', () => {
    expect(Object.fromEntries(rootDeclarations)).toEqual(ROOT_TOKENS);
    expect(Object.fromEntries(derivedDeclarations)).toEqual(DERIVED_TENANT_TOKENS);
    expect(css).not.toContain('@supports');
  });

  it('declares the 47 purely static tokens directly in @theme', () => {
    const expectedStaticTheme = Object.fromEntries(
      Object.entries(STATIC_THEME_TOKENS).map(([name, value]) => [toThemeVariableName(name), value])
    );

    expect(Object.fromEntries(staticThemeDeclarations)).toEqual(expectedStaticTheme);
  });

  it('bridges only the 19 dynamic and raw-referenced tokens through @theme inline using variable references', () => {
    expect(inlineThemeBlock).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);

    const expectedInlineTheme = Object.fromEntries(
      Object.keys(INLINE_THEME_TOKENS).map((name) => [toThemeVariableName(name), `var(${name})`])
    );

    expect(Object.fromEntries(inlineThemeDeclarations)).toEqual(expectedInlineTheme);
  });

  it('keeps the design token reference synchronized with the stylesheet', () => {
    const documented = parseDocumentedTokens(readProjectSource('docs/design-tokens.md'));

    expect(Object.fromEntries(documented)).toEqual(ALL_TOKENS);
  });

  it('applies the global 1.55 body line height and reduced-motion safeguard', () => {
    expect(css).toMatch(/line-height:\s*1\.55;/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(css).toMatch(/\.font-tabular\s*\{[^}]*font-variant-numeric:\s*tabular-nums;/);
  });

  it('self-hosts Be Vietnam Pro and JetBrains Mono through next/font/google in the root layout', () => {
    const fontSans = readProjectSource('src/app/font-sans.ts');
    const fonts = readProjectSource('src/app/fonts.ts');
    const layout = readProjectSource('src/app/layout.tsx');
    const globalError = readProjectSource('src/app/global-error.tsx');

    expect(fontSans).toContain("from 'next/font/google'");
    expect(fontSans).toContain('Be_Vietnam_Pro(');
    expect(fontSans).toContain("'vietnamese'");
    expect(fontSans).toContain("variable: '--font-be-vietnam-pro'");

    expect(fonts).toContain("from 'next/font/google'");
    expect(fonts).toContain("export { beVietnamPro } from './font-sans'");
    expect(fonts).toContain('JetBrains_Mono(');
    expect(fonts).toContain("'vietnamese'");
    expect(fonts).toContain("variable: '--font-jetbrains-mono'");
    expect(fonts).not.toMatch(/JetBrains_Mono\([\s\S]*?\bweight\s*:/);

    expect(staticThemeBlock).toContain(
      "--font-sans: var(--font-be-vietnam-pro, 'Inter', -apple-system, BlinkMacSystemFont, sans-serif);"
    );
    expect(staticThemeBlock).toContain(
      "--font-mono: var(--font-jetbrains-mono, 'Fira Code', monospace);"
    );
    expect(inlineThemeBlock).not.toContain('--font-sans:');
    expect(inlineThemeBlock).not.toContain('--font-mono:');

    expect(layout).not.toContain('@fontsource/');
    expect(layout).toContain("from './fonts'");
    expect(layout).toContain('beVietnamPro.variable');
    expect(layout).toContain('jetbrainsMono.variable');
    expect(layout).toContain('bg-nt-paper');
    expect(layout).toContain('text-nt-ink');

    expect(globalError).not.toContain('@fontsource/');
    expect(globalError).toContain("from './font-sans'");
    expect(globalError).toContain('beVietnamPro.variable');
    expect(globalError).not.toContain("from './fonts'");
    expect(globalError).not.toContain('jetbrainsMono');
  });

  it('keeps migrated Operational and Platform surfaces off the tenant contrast token', () => {
    const migratedSurfaces = [
      'src/components/ui/button.tsx',
      'src/components/ui/semantic-status-badge.tsx',
      'src/features/auth/portal-guard-view.tsx',
      'src/app/login/page.tsx',
      'src/app/admin/login/page.tsx',
    ];

    for (const surface of migratedSurfaces) {
      const source = readProjectSource(surface);

      expect(source).not.toContain('--nt-tenant-brand-contrast');
      expect(source).not.toContain('text-nt-tenant-brand-contrast');
    }
  });

  it('keeps --nt-on-brand immutable and maps dynamic brand foreground and focus ring in customer theme scope', () => {
    const scopedMatch = css.match(/\[data-tenant-theme='customer'\]\s*\{[^}]*--nt-brand:[^}]*\}/);
    expect(scopedMatch).not.toBeNull();
    const scopedRule = scopedMatch?.[0] ?? '';

    expect(scopedRule).not.toContain('--nt-on-brand:');
    expect(scopedRule).toContain('--nt-brand-ink: var(--nt-tenant-brand-ink);');
    expect(scopedRule).toContain('--nt-brand-border: var(--nt-tenant-brand-border);');
    expect(scopedRule).toContain('--nt-brand-foreground: var(--nt-tenant-brand-contrast);');
    expect(scopedRule).toContain('--nt-focus-ring: var(--nt-tenant-focus-ring);');
  });

  it('blocks raw text-nt-tenant-brand usage in source files so light surfaces always use text-nt-tenant-brand-ink', () => {
    const srcRoot = path.join(process.cwd(), 'src');
    const offenders: string[] = [];

    function walk(dir: string) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(fullPath);
          continue;
        }
        if (
          !/\.(ts|tsx)$/.test(entry.name) ||
          /\.test\.(ts|tsx)$/.test(entry.name) ||
          /\.spec\.(ts|tsx)$/.test(entry.name)
        ) {
          continue;
        }
        const source = fs.readFileSync(fullPath, 'utf8');
        if (/\btext-nt-tenant-brand(?![a-z-])/.test(source)) {
          offenders.push(path.relative(process.cwd(), fullPath));
        }
      }
    }

    walk(srcRoot);
    expect(offenders).toEqual([]);
  });
});
