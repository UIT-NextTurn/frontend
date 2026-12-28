import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import { readProjectSource } from '@test-support/read-project-source';

// Mirrors eslint-rules/literal-hex-pattern.mjs so the unit audit and the ESLint
// guardrail share the same literal-hex detection shape.
const LITERAL_HEX_PATTERN = /#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;
const LEGACY_HEX_PATTERN = /#(?:f8fafc|2563eb|0b0f19|6366f1)\b/gi;
const PRODUCTION_FILE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.css']);
const TEST_FILE_PATTERN = /\.(test|spec)\.[cm]?[jt]sx?$/;

// Runtime Tenant brand defaults must remain literal #RRGGBB values because they
// are validated against HEX_COLOR_PATTERN and injected as CSS custom properties.
const RAW_HEX_EXEMPT_FILES = new Set(['src/lib/tenant/branding.ts']);

interface SourceFile {
  relativePath: string;
  content: string;
}

function collectProductionSourceFiles(directory: string): SourceFile[] {
  const files: SourceFile[] = [];

  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolutePath = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectProductionSourceFiles(absolutePath));
      continue;
    }
    if (!entry.isFile()) {
      continue;
    }
    if (TEST_FILE_PATTERN.test(entry.name)) {
      continue;
    }
    const extension = entry.name.slice(entry.name.lastIndexOf('.'));
    if (!PRODUCTION_FILE_EXTENSIONS.has(extension)) {
      continue;
    }
    files.push({
      relativePath: relative(process.cwd(), absolutePath).split(sep).join('/'),
      content: readFileSync(absolutePath, 'utf8'),
    });
  }

  return files;
}

function findBlockEnd(css: string, blockStart: number): number {
  let depth = 0;
  for (let index = blockStart; index < css.length; index += 1) {
    const char = css[index];
    if (char === '{') {
      depth += 1;
    } else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }
  return -1;
}

function extractBlockAndRemainder(
  css: string,
  selector: string
): { block: string; remainder: string } {
  const selectorStart = css.indexOf(selector);
  if (selectorStart === -1) {
    return { block: '', remainder: css };
  }
  const blockStart = css.indexOf('{', selectorStart);
  const blockEnd = blockStart === -1 ? -1 : findBlockEnd(css, blockStart);
  if (blockStart === -1 || blockEnd === -1) {
    return { block: '', remainder: css };
  }
  return {
    block: css.slice(blockStart + 1, blockEnd),
    remainder: `${css.slice(0, selectorStart)}${css.slice(blockEnd + 1)}`,
  };
}

function extractBlock(css: string, selector: string): string {
  const start = css.indexOf(selector);
  if (start === -1) {
    return '';
  }
  const blockStart = css.indexOf('{', start);
  const blockEnd = blockStart === -1 ? -1 : findBlockEnd(css, blockStart);
  return blockStart === -1 || blockEnd === -1 ? '' : css.slice(blockStart, blockEnd + 1);
}

function findColorMatches(
  files: readonly SourceFile[],
  pattern: RegExp
): Array<{ file: string; color: string }> {
  const matches: Array<{ file: string; color: string }> = [];
  for (const file of files) {
    pattern.lastIndex = 0;
    for (const match of file.content.matchAll(pattern)) {
      matches.push({ file: file.relativePath, color: match[0] });
    }
  }
  return matches;
}

describe('design token hygiene audit', () => {
  const productionFiles = collectProductionSourceFiles(join(process.cwd(), 'src'));
  const globalsCss = readProjectSource('src/app/globals.css');

  it('contains zero legacy Tailwind palette hex colors in production source and globals.css', () => {
    const legacyMatches = findColorMatches(productionFiles, LEGACY_HEX_PATTERN);

    expect(legacyMatches).toEqual([]);
  });

  it('contains zero unexempted raw hex color literals outside src/app/globals.css', () => {
    const nonStylesheetFiles = productionFiles.filter(
      (file) => file.relativePath !== 'src/app/globals.css'
    );
    const rawHexMatches = findColorMatches(nonStylesheetFiles, LITERAL_HEX_PATTERN);
    const exemptFilesWithHex = [
      ...new Set(
        rawHexMatches.map((match) => match.file).filter((file) => RAW_HEX_EXEMPT_FILES.has(file))
      ),
    ].sort();
    const unexemptedMatches = rawHexMatches.filter(
      (match) => !RAW_HEX_EXEMPT_FILES.has(match.file)
    );

    expect(unexemptedMatches).toEqual([]);
    expect(exemptFilesWithHex).toEqual([...RAW_HEX_EXEMPT_FILES].sort());
  });

  it('allows raw token definitions only in :root and @theme while keeping @theme inline and other rules free of hex values', () => {
    const { block: rootBlock, remainder: afterRoot } = extractBlockAndRemainder(
      globalsCss,
      ':root {'
    );
    const { block: staticThemeBlock, remainder } = extractBlockAndRemainder(afterRoot, '@theme {');
    const inlineThemeBlock = extractBlock(globalsCss, '@theme inline');

    expect(rootBlock).toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(staticThemeBlock).toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(inlineThemeBlock).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(remainder).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});
