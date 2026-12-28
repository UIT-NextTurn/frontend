import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Page } from '@playwright/test';

export interface ContrastViolation {
  kind: 'text' | 'placeholder' | 'border' | 'unsupported';
  selector: string;
  text: string;
  foreground: string;
  background: string;
  ratio: number;
  required: number;
  fontSize?: string;
  fontWeight?: string;
  note?: string;
}

export interface TouchTargetViolation {
  selector: string;
  text: string;
  width: number;
  height: number;
  requiredSize: number;
  isPrimary: boolean;
}

export interface TouchTargetAuditResult {
  checkedCount: number;
  primaryCheckedCount: number;
  smallestWidth: number;
  smallestHeight: number;
  primarySmallestWidth: number;
  primarySmallestHeight: number;
  violations: TouchTargetViolation[];
}

export interface OverflowAuditResult {
  documentScrollWidth: number;
  documentClientWidth: number;
  bodyScrollWidth: number;
  bodyClientWidth: number;
  viewportWidth: number;
  offenders: Array<{
    selector: string;
    left: number;
    right: number;
    scrollWidth: number;
    clientWidth: number;
  }>;
}

export interface FontAuditResult {
  lang: string | null;
  beVietnamProLoaded: boolean;
  jetBrainsMonoLoaded: boolean;
  beVietnamProFaceCount: number;
  jetBrainsMonoFaceCount: number;
  bodyFontFamily: string;
  bodyLineHeightRatio: number;
  diacriticProbeFontFamily: string;
  diacriticProbeWidth: number;
  diacriticFontCheck: boolean;
  monoProbeFontFamily: string;
  loadedFamilies: string[];
}

export interface GlossaryAvoidTerm {
  term: string;
  source: string;
  pattern: RegExp;
}

export interface CopyMatch {
  term: string;
  matched: string;
  snippet: string;
}

export interface CopyScanResult {
  internalCodes: CopyMatch[];
  avoidTerms: CopyMatch[];
}

export interface MotionAuditResult {
  animatedElements: Array<{
    selector: string;
    animationName: string;
    animationDuration: string;
    animationIterationCount: string;
    transform: string;
  }>;
  transitionedElements: Array<{
    selector: string;
    transitionProperty: string;
    transitionDuration: string;
  }>;
  activeAnimations: Array<{
    playState: string;
    iterations: number | null;
    duration: number | null;
  }>;
}

export interface StaticContrastResult {
  foreground: string;
  background: string;
  ratio: number;
}

const DESIGN_SYSTEM_EXTRA_AVOID_TERMS: ReadonlyArray<string> = ['Tổ chức', 'Công ty'];

const INTERNAL_ERROR_CODE_PATTERN =
  /\b(?:(?:SYS|AUTH|CAL|QUEUE|APPT|TENANT|CHECKIN|TICKET|DASH|SVC|STF|FEEDBACK)_\d{3}|WIDGET_[A-Z0-9_]+)\b/g;

function escapeRegexToken(token: string): string {
  return token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildAvoidPattern(term: string): RegExp {
  const tokens = term
    .toLowerCase()
    .split(/[\s-]+/)
    .filter(Boolean)
    .map(escapeRegexToken);
  const joined = tokens.join('[\\s-]+');
  return new RegExp(`(?<![\\p{L}\\p{N}_])${joined}(?![\\p{L}\\p{N}_])`, 'giu');
}

let cachedGlossaryAvoidTerms: GlossaryAvoidTerm[] | null = null;

/**
 * Parses `_Avoid_` terms directly from `GLOSSARY.md`. Parenthetical scope notes
 * such as `Customer (as acquirer)` are skipped because the canonical noun is
 * valid in other contexts. The two Vietnamese labels explicitly banned by the
 * design system for Tenant (`Tổ chức`, `Công ty`) are appended.
 */
export function getGlossaryAvoidTerms(): GlossaryAvoidTerm[] {
  if (cachedGlossaryAvoidTerms) {
    return cachedGlossaryAvoidTerms;
  }

  const markdown = readFileSync(join(process.cwd(), 'GLOSSARY.md'), 'utf8');
  const uniqueTerms = new Map<string, GlossaryAvoidTerm>();

  const registerTerm = (term: string): void => {
    const key = term.toLowerCase();
    if (uniqueTerms.has(key)) {
      return;
    }
    const pattern = buildAvoidPattern(term);
    uniqueTerms.set(key, {
      term,
      source: pattern.source,
      pattern,
    });
  };

  for (const line of markdown.split(/\r?\n/)) {
    const match = /_Avoid_:\s*(.+)$/.exec(line);
    if (!match) {
      continue;
    }

    for (const rawEntry of match[1].split(',')) {
      const entry = rawEntry.trim();
      if (!entry || entry.includes('(')) {
        continue;
      }
      registerTerm(entry);
    }
  }

  for (const extraTerm of DESIGN_SYSTEM_EXTRA_AVOID_TERMS) {
    registerTerm(extraTerm);
  }

  cachedGlossaryAvoidTerms = [...uniqueTerms.values()].sort((left, right) =>
    left.term.localeCompare(right.term)
  );
  return cachedGlossaryAvoidTerms;
}

function stripNonUiTokens(text: string): string {
  return (
    text
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, ' ')
      .replace(/https?:\/\/\S+/g, ' ')
      // OAuth 2.0 field names are protocol vocabulary, not the Customer actor.
      .replace(/\bclient\s+(?:id|secret)\b/gi, ' ')
      // Google Workspace is a vendor product name, not the Tenant domain term.
      .replace(/\bgoogle\s+workspace\b/gi, ' ')
  );
}

/**
 * Scans rendered text for raw internal error codes and banned glossary terms.
 */
export function scanRenderedCopy(rawText: string): CopyScanResult {
  const sanitized = stripNonUiTokens(rawText);
  const avoidTerms = getGlossaryAvoidTerms();
  const internalCodes: CopyMatch[] = [];
  const avoidMatches: CopyMatch[] = [];

  for (const match of sanitized.matchAll(INTERNAL_ERROR_CODE_PATTERN)) {
    const matched = match[0];
    const start = Math.max(0, (match.index ?? 0) - 40);
    const end = Math.min(sanitized.length, (match.index ?? 0) + matched.length + 40);
    internalCodes.push({
      term: 'internal-error-code',
      matched,
      snippet: sanitized.slice(start, end).replace(/\s+/g, ' ').trim(),
    });
  }

  for (const term of avoidTerms) {
    term.pattern.lastIndex = 0;
    for (const match of sanitized.matchAll(term.pattern)) {
      const matched = match[0];
      const start = Math.max(0, (match.index ?? 0) - 40);
      const end = Math.min(sanitized.length, (match.index ?? 0) + matched.length + 40);
      avoidMatches.push({
        term: term.term,
        matched,
        snippet: sanitized.slice(start, end).replace(/\s+/g, ' ').trim(),
      });
    }
  }

  return { internalCodes, avoidTerms: avoidMatches };
}

/**
 * Collects user-visible rendered text plus visible placeholder and selected
 * option copy. Attributes, routes, and test ids are never included.
 */
export async function collectRenderedCopyText(page: Page): Promise<string> {
  return page.evaluate(() => {
    function isVisible(element: Element): boolean {
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return false;
      }
      const style = getComputedStyle(element);
      return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
    }

    const parts: string[] = [document.body.innerText ?? ''];

    for (const element of Array.from(
      document.querySelectorAll('input[placeholder], textarea[placeholder]')
    )) {
      if (!isVisible(element)) {
        continue;
      }
      const placeholder = element.getAttribute('placeholder');
      if (placeholder) {
        parts.push(placeholder);
      }
    }

    for (const element of Array.from(document.querySelectorAll('select'))) {
      if (!isVisible(element)) {
        continue;
      }
      if (element instanceof HTMLSelectElement) {
        const selected = element.selectedOptions[0];
        if (selected?.textContent) {
          parts.push(selected.textContent);
        }
      }
    }

    return parts.join('\n');
  });
}

/**
 * Waits for finite CSS transitions/animations and web fonts to settle before
 * sampling computed styles for contrast measurements.
 */
export async function waitForVisualSettled(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    const running = document.getAnimations().filter((animation) => {
      if (animation.playState !== 'running') {
        return false;
      }
      const timing = animation.effect?.getComputedTiming();
      return Boolean(
        timing &&
        typeof timing.endTime === 'number' &&
        Number.isFinite(timing.endTime) &&
        timing.endTime <= 1000
      );
    });
    if (running.length === 0) {
      return;
    }
    await Promise.race([
      Promise.all(running.map((animation) => animation.finished.catch(() => undefined))),
      new Promise((resolve) => setTimeout(resolve, 400)),
    ]);
  });
}

/**
 * Audits WCAG AA text/placeholder contrast and interactive UI border contrast
 * using alpha-composited effective foreground and background pixels, including
 * ancestor opacity groups.
 */
export async function collectContrastViolations(
  page: Page,
  options: { includeBorders?: boolean; includePlaceholders?: boolean } = {}
): Promise<ContrastViolation[]> {
  const resolvedOptions = {
    includeBorders: options.includeBorders ?? true,
    includePlaceholders: options.includePlaceholders ?? true,
  };

  return page.evaluate((opts) => {
    interface StraightColor {
      r: number;
      g: number;
      b: number;
      a: number;
    }

    interface PremultColor {
      r: number;
      g: number;
      b: number;
      a: number;
    }

    interface Violation {
      kind: 'text' | 'placeholder' | 'border' | 'unsupported';
      selector: string;
      text: string;
      foreground: string;
      background: string;
      ratio: number;
      required: number;
      fontSize?: string;
      fontWeight?: string;
      note?: string;
    }

    const colorCache = new Map<string, StraightColor | null>();
    let canvasContext: CanvasRenderingContext2D | null | undefined;

    function linearToSrgbChannel(channel: number): number {
      const clampedLinear = Math.min(1, Math.max(0, channel));
      const encoded =
        clampedLinear <= 0.0031308
          ? 12.92 * clampedLinear
          : 1.055 * Math.pow(clampedLinear, 1 / 2.4) - 0.055;
      return encoded * 255;
    }

    function oklabToRgba(
      lightness: number,
      axisA: number,
      axisB: number,
      alpha: number
    ): StraightColor {
      const lPrime = lightness + 0.3963377774 * axisA + 0.2158037573 * axisB;
      const mPrime = lightness - 0.1055613458 * axisA - 0.0638541728 * axisB;
      const sPrime = lightness - 0.0894841775 * axisA - 1.291485548 * axisB;
      const l = lPrime * lPrime * lPrime;
      const m = mPrime * mPrime * mPrime;
      const s = sPrime * sPrime * sPrime;
      const linearRed = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
      const linearGreen = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
      const linearBlue = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
      return {
        r: linearToSrgbChannel(linearRed),
        g: linearToSrgbChannel(linearGreen),
        b: linearToSrgbChannel(linearBlue),
        a: alpha,
      };
    }

    function parseDirectColor(input: string): StraightColor | null {
      const value = input.trim().toLowerCase();
      if (!value) {
        return null;
      }
      if (value === 'transparent') {
        return { r: 0, g: 0, b: 0, a: 0 };
      }

      const rgbMatch = /^rgba?\((.+)\)$/.exec(value);
      if (rgbMatch) {
        const parts = rgbMatch[1]
          .split(/[,\s/]+/)
          .filter(Boolean)
          .map(Number);
        if (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite)) {
          const alpha = parts.length >= 4 && Number.isFinite(parts[3]) ? parts[3] : 1;
          return { r: parts[0], g: parts[1], b: parts[2], a: alpha };
        }
        return null;
      }

      const srgbMatch =
        /^color\(srgb\s+([-\d.e]+)\s+([-\d.e]+)\s+([-\d.e]+)(?:\s*\/\s*([-\d.e]+))?\)$/.exec(value);
      if (srgbMatch) {
        return {
          r: Number.parseFloat(srgbMatch[1]) * 255,
          g: Number.parseFloat(srgbMatch[2]) * 255,
          b: Number.parseFloat(srgbMatch[3]) * 255,
          a: srgbMatch[4] ? Number.parseFloat(srgbMatch[4]) : 1,
        };
      }

      const oklabMatch =
        /^oklab\(\s*([-\d.e]+)\s+([-\d.e]+)\s+([-\d.e]+)(?:\s*\/\s*([-\d.e]+))?\s*\)$/.exec(value);
      if (oklabMatch) {
        return oklabToRgba(
          Number.parseFloat(oklabMatch[1]),
          Number.parseFloat(oklabMatch[2]),
          Number.parseFloat(oklabMatch[3]),
          oklabMatch[4] ? Number.parseFloat(oklabMatch[4]) : 1
        );
      }

      const oklchMatch =
        /^oklch\(\s*([-\d.e]+)\s+([-\d.e]+)\s+([-\d.e]+)(deg|rad|turn)?(?:\s*\/\s*([-\d.e]+))?\s*\)$/.exec(
          value
        );
      if (oklchMatch) {
        const rawHue = Number.parseFloat(oklchMatch[3]);
        const unit = oklchMatch[4];
        const hueRadians =
          unit === 'rad'
            ? rawHue
            : unit === 'turn'
              ? rawHue * Math.PI * 2
              : (rawHue * Math.PI) / 180;
        const chroma = Number.parseFloat(oklchMatch[2]);
        return oklabToRgba(
          Number.parseFloat(oklchMatch[1]),
          chroma * Math.cos(hueRadians),
          chroma * Math.sin(hueRadians),
          oklchMatch[5] ? Number.parseFloat(oklchMatch[5]) : 1
        );
      }

      const hexMatch = /^#([0-9a-f]{3,8})$/.exec(value);
      if (hexMatch) {
        let hex = hexMatch[1];
        if (hex.length === 3 || hex.length === 4) {
          hex = hex
            .split('')
            .map((part) => part + part)
            .join('');
        }
        if (hex.length === 6 || hex.length === 8) {
          return {
            r: Number.parseInt(hex.slice(0, 2), 16),
            g: Number.parseInt(hex.slice(2, 4), 16),
            b: Number.parseInt(hex.slice(4, 6), 16),
            a: hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) / 255 : 1,
          };
        }
      }

      return null;
    }

    function parseColor(input: string): StraightColor | null {
      if (colorCache.has(input)) {
        return colorCache.get(input) ?? null;
      }

      const direct = parseDirectColor(input);
      if (direct) {
        colorCache.set(input, direct);
        return direct;
      }

      if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function') {
        if (!CSS.supports('color', input)) {
          colorCache.set(input, null);
          return null;
        }
      }

      if (canvasContext === undefined) {
        const canvas = document.createElement('canvas');
        canvas.width = 1;
        canvas.height = 1;
        canvasContext = canvas.getContext('2d');
      }
      if (!canvasContext) {
        colorCache.set(input, null);
        return null;
      }

      canvasContext.fillStyle = '#010203';
      canvasContext.fillStyle = input;
      const firstResult = String(canvasContext.fillStyle);
      let normalized = firstResult;

      if (firstResult === '#010203') {
        canvasContext.fillStyle = '#040506';
        canvasContext.fillStyle = input;
        const secondResult = String(canvasContext.fillStyle);
        if (secondResult === '#040506') {
          colorCache.set(input, null);
          return null;
        }
        normalized = secondResult;
      }

      const parsed = parseDirectColor(normalized);
      colorCache.set(input, parsed);
      return parsed;
    }

    function premultiply(color: StraightColor): PremultColor {
      return {
        r: color.r * color.a,
        g: color.g * color.a,
        b: color.b * color.a,
        a: color.a,
      };
    }

    function over(source: PremultColor, destination: PremultColor): PremultColor {
      const inverse = 1 - source.a;
      return {
        r: source.r + destination.r * inverse,
        g: source.g + destination.g * inverse,
        b: source.b + destination.b * inverse,
        a: source.a + destination.a * inverse,
      };
    }

    function getChain(element: Element): Element[] {
      const chain: Element[] = [];
      let current: Element | null = element;
      while (current) {
        chain.unshift(current);
        current = current.parentElement;
      }
      return chain;
    }

    function renderPixel(
      chain: Element[],
      content: StraightColor | null,
      unsupported: Set<string>
    ): StraightColor {
      let layer: PremultColor = content ? premultiply(content) : { r: 0, g: 0, b: 0, a: 0 };

      for (let index = chain.length - 1; index >= 0; index -= 1) {
        const element = chain[index];
        const style = getComputedStyle(element);
        if (style.backgroundImage && style.backgroundImage !== 'none') {
          unsupported.add(`background-image on ${selectorFor(element)}`);
        }
        const background = parseColor(style.backgroundColor) ?? { r: 0, g: 0, b: 0, a: 0 };
        layer = over(layer, premultiply(background));

        const opacityValue = Number.parseFloat(style.opacity || '1');
        if (Number.isFinite(opacityValue) && opacityValue < 1) {
          const factor = Math.max(0, opacityValue);
          layer = {
            r: layer.r * factor,
            g: layer.g * factor,
            b: layer.b * factor,
            a: layer.a * factor,
          };
        }
      }

      const white: PremultColor = { r: 255, g: 255, b: 255, a: 1 };
      const finalPixel = over(layer, white);
      return { r: finalPixel.r, g: finalPixel.g, b: finalPixel.b, a: 1 };
    }

    function channelLuminance(channel: number): number {
      const normalized = Math.min(1, Math.max(0, channel / 255));
      return normalized <= 0.03928
        ? normalized / 12.92
        : Math.pow((normalized + 0.055) / 1.055, 2.4);
    }

    function luminance(color: StraightColor): number {
      return (
        0.2126 * channelLuminance(color.r) +
        0.7152 * channelLuminance(color.g) +
        0.0722 * channelLuminance(color.b)
      );
    }

    function contrastRatio(foreground: StraightColor, background: StraightColor): number {
      const first = luminance(foreground);
      const second = luminance(background);
      const lighter = Math.max(first, second);
      const darker = Math.min(first, second);
      return (lighter + 0.05) / (darker + 0.05);
    }

    function formatRgb(color: StraightColor): string {
      return `rgb(${Math.round(color.r)}, ${Math.round(color.g)}, ${Math.round(color.b)})`;
    }

    function roundRatio(value: number): number {
      return Math.round(value * 100) / 100;
    }

    function selectorFor(element: Element): string {
      const tag = element.tagName.toLowerCase();
      const id = element.id ? `#${element.id}` : '';
      const classList = Array.from(element.classList).slice(0, 3);
      const classes = classList.length > 0 ? `.${classList.join('.')}` : '';
      const testId = element.getAttribute('data-testid');
      const testIdPart = testId ? `[data-testid="${testId}"]` : '';
      return `${tag}${id}${classes}${testIdPart}`.slice(0, 160);
    }

    function snippetFor(text: string): string {
      return text.replace(/\s+/g, ' ').trim().slice(0, 90);
    }

    function isExcluded(element: Element): boolean {
      if (
        element.closest(
          'script, style, noscript, template, [hidden], [aria-hidden="true"], [disabled], fieldset:disabled, [aria-disabled="true"]'
        )
      ) {
        return true;
      }
      return false;
    }

    function isVisuallyRendered(element: Element): boolean {
      const style = getComputedStyle(element);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        style.visibility === 'collapse'
      ) {
        return false;
      }

      const rect = element.getBoundingClientRect();
      if (rect.width > 0.5 && rect.height > 0.5) {
        return true;
      }

      if (element instanceof SVGElement) {
        try {
          const box = (element as SVGGraphicsElement).getBBox();
          return box.width > 0.5 && box.height > 0.5;
        } catch {
          return false;
        }
      }
      return false;
    }

    function isColorVisible(color: StraightColor | null): color is StraightColor {
      return color !== null && color.a > 0;
    }

    const violations: Violation[] = [];
    const unsupported = new Set<string>();

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const visitedParents = new Set<Element>();

    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      const rawText = node.nodeValue ?? '';
      if (!rawText.trim()) {
        continue;
      }
      const parent = node.parentElement;
      if (!parent || visitedParents.has(parent)) {
        continue;
      }
      visitedParents.add(parent);

      if (isExcluded(parent) || !isVisuallyRendered(parent)) {
        continue;
      }

      const chain = getChain(parent);
      if (
        chain.some((element) => {
          const opacity = Number.parseFloat(getComputedStyle(element).opacity || '1');
          return Number.isFinite(opacity) && opacity <= 0;
        })
      ) {
        continue;
      }

      const style = getComputedStyle(parent);
      const isSvgText =
        parent instanceof SVGElement &&
        (parent.tagName.toLowerCase() === 'text' || parent.tagName.toLowerCase() === 'tspan');
      const colorValue = isSvgText ? style.fill : style.color;
      const foreground = parseColor(colorValue);
      if (!isColorVisible(foreground)) {
        if (colorValue !== 'none' && colorValue !== 'transparent' && foreground === null) {
          unsupported.add(`unparseable text color ${colorValue} on ${selectorFor(parent)}`);
        }
        continue;
      }

      const background = renderPixel(chain, null, unsupported);
      const textPixel = renderPixel(chain, foreground, unsupported);
      const ratio = contrastRatio(textPixel, background);
      const fontSizePx = Number.parseFloat(style.fontSize || '16') || 16;
      const fontWeight = Number.parseInt(style.fontWeight || '400', 10) || 400;
      const isLarge = fontSizePx >= 24 || (fontSizePx >= 18.66 && fontWeight >= 700);
      const required = isLarge ? 3 : 4.5;

      if (ratio + 0.000001 < required) {
        violations.push({
          kind: 'text',
          selector: selectorFor(parent),
          text: snippetFor(rawText),
          foreground: formatRgb(foreground),
          background: formatRgb(background),
          ratio: roundRatio(ratio),
          required,
          fontSize: style.fontSize,
          fontWeight: String(fontWeight),
        });
      }
    }

    if (opts.includePlaceholders) {
      for (const element of Array.from(document.querySelectorAll('input, textarea'))) {
        if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) {
          continue;
        }
        const placeholder = element.getAttribute('placeholder');
        if (!placeholder || !placeholder.trim()) {
          continue;
        }
        if (isExcluded(element) || !isVisuallyRendered(element)) {
          continue;
        }
        const placeholderStyle = getComputedStyle(element, '::placeholder');
        const foreground = parseColor(placeholderStyle.color);
        if (!isColorVisible(foreground)) {
          if (placeholderStyle.color !== 'none' && foreground === null) {
            unsupported.add(
              `unparseable placeholder color ${placeholderStyle.color} on ${selectorFor(element)}`
            );
          }
          continue;
        }
        const chain = getChain(element);
        const background = renderPixel(chain, null, unsupported);
        const textPixel = renderPixel(chain, foreground, unsupported);
        const ratio = contrastRatio(textPixel, background);
        if (ratio + 0.000001 < 4.5) {
          violations.push({
            kind: 'placeholder',
            selector: selectorFor(element),
            text: snippetFor(placeholder),
            foreground: formatRgb(foreground),
            background: formatRgb(background),
            ratio: roundRatio(ratio),
            required: 4.5,
          });
        }
      }
    }

    if (opts.includeBorders) {
      const interactiveSelector = [
        'input:not([type="hidden"])',
        'select',
        'textarea',
        'button',
        'a[href]',
        'summary',
        '[role="button"]',
        '[role="tab"]',
        '[role="radio"]',
        '[role="checkbox"]',
        '[role="switch"]',
        '[role="combobox"]',
        '[role="menuitem"]',
        '[role="option"]',
        '[contenteditable="true"]',
      ].join(',');

      const sides = [
        { width: 'borderTopWidth', style: 'borderTopStyle', color: 'borderTopColor' },
        { width: 'borderRightWidth', style: 'borderRightStyle', color: 'borderRightColor' },
        { width: 'borderBottomWidth', style: 'borderBottomStyle', color: 'borderBottomColor' },
        { width: 'borderLeftWidth', style: 'borderLeftStyle', color: 'borderLeftColor' },
      ] as const;

      for (const element of Array.from(document.querySelectorAll(interactiveSelector))) {
        if (isExcluded(element) || !isVisuallyRendered(element)) {
          continue;
        }
        const style = getComputedStyle(element);
        const chain = getChain(element);
        const outsideBackground = renderPixel(chain.slice(0, -1), null, unsupported);

        let worstRatio = Number.POSITIVE_INFINITY;
        let worstBorderColor: StraightColor | null = null;
        let worstSide = '';
        let hasVisibleBorder = false;

        for (const side of sides) {
          const width = Number.parseFloat(style[side.width] || '0');
          const borderStyle = style[side.style];
          if (
            !(width >= 0.75) ||
            !borderStyle ||
            borderStyle === 'none' ||
            borderStyle === 'hidden'
          ) {
            continue;
          }
          const borderColor = parseColor(style[side.color]);
          if (!isColorVisible(borderColor)) {
            if (
              style[side.color] !== 'none' &&
              style[side.color] !== 'transparent' &&
              borderColor === null
            ) {
              unsupported.add(
                `unparseable border color ${style[side.color]} on ${selectorFor(element)}`
              );
            }
            continue;
          }
          hasVisibleBorder = true;
          const borderPixel = renderPixel(chain, borderColor, unsupported);
          const sideRatio = contrastRatio(borderPixel, outsideBackground);
          if (sideRatio < worstRatio) {
            worstRatio = sideRatio;
            worstBorderColor = borderColor;
            worstSide = side.width;
          }
        }

        if (hasVisibleBorder && worstBorderColor && worstRatio + 0.000001 < 3) {
          violations.push({
            kind: 'border',
            selector: selectorFor(element),
            text: snippetFor((element.textContent ?? '').trim()),
            foreground: formatRgb(worstBorderColor),
            background: formatRgb(outsideBackground),
            ratio: roundRatio(worstRatio),
            required: 3,
            note: `failing side: ${worstSide}`,
          });
        }
      }
    }

    for (const item of unsupported) {
      violations.push({
        kind: 'unsupported',
        selector: item,
        text: '',
        foreground: '',
        background: '',
        ratio: 0,
        required: 0,
        note: 'Unsupported background-image or color composition; audit cannot verify contrast.',
      });
    }

    return violations;
  }, resolvedOptions);
}

/**
 * Audits mobile touch targets for every visible interactive control, mapping
 * checkbox and radio inputs to their associated label hit area.
 */
export async function collectTouchTargetViolations(
  page: Page,
  options: { minimumSize?: number; primaryMinimumSize?: number } = {}
): Promise<TouchTargetAuditResult> {
  const resolvedOptions = {
    minimumSize: options.minimumSize ?? 44,
    primaryMinimumSize: options.primaryMinimumSize ?? 48,
  };

  return page.evaluate((opts) => {
    interface Violation {
      selector: string;
      text: string;
      width: number;
      height: number;
      requiredSize: number;
      isPrimary: boolean;
    }

    function normalizeColor(value: string): string {
      const canvas = document.createElement('canvas');
      canvas.width = 1;
      canvas.height = 1;
      const context = canvas.getContext('2d');
      if (!context) {
        return value.toLowerCase();
      }
      context.fillStyle = '#010203';
      context.fillStyle = value;
      return String(context.fillStyle).toLowerCase();
    }

    function resolveTokenColor(tokenExpression: string): string {
      const probe = document.createElement('span');
      probe.style.position = 'absolute';
      probe.style.visibility = 'hidden';
      probe.style.color = tokenExpression;
      document.body.appendChild(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return normalizeColor(value);
    }

    const brandColors = new Set<string>([
      resolveTokenColor('var(--nt-tenant-brand, var(--nt-brand))'),
      resolveTokenColor('var(--nt-brand)'),
      resolveTokenColor('var(--nt-platform-accent)'),
    ]);

    function selectorFor(element: Element): string {
      const tag = element.tagName.toLowerCase();
      const id = element.id ? `#${element.id}` : '';
      const classList = Array.from(element.classList).slice(0, 2);
      const classes = classList.length > 0 ? `.${classList.join('.')}` : '';
      const testId = element.getAttribute('data-testid');
      const testIdPart = testId ? `[data-testid="${testId}"]` : '';
      return `${tag}${id}${classes}${testIdPart}`.slice(0, 160);
    }

    function labelFor(element: Element): string {
      const ariaLabel = element.getAttribute('aria-label');
      if (ariaLabel) {
        return ariaLabel;
      }
      const text = (element.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (text) {
        return text.slice(0, 80);
      }
      const placeholder = element.getAttribute('placeholder');
      return placeholder ?? '';
    }

    function isExcluded(element: Element): boolean {
      return Boolean(
        element.closest(
          'script, style, noscript, template, [hidden], [aria-hidden="true"], [disabled], fieldset:disabled, [aria-disabled="true"]'
        )
      );
    }

    function isVisible(element: Element): boolean {
      const style = getComputedStyle(element);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        style.visibility === 'collapse' ||
        style.opacity === '0'
      ) {
        return false;
      }
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return false;
      }
      const isVisuallyHidden =
        rect.width <= 1 &&
        rect.height <= 1 &&
        style.overflow === 'hidden' &&
        (style.clip === 'rect(0px, 0px, 0px, 0px)' || style.clipPath === 'inset(50%)');
      return !isVisuallyHidden;
    }

    function resolveTargetElement(element: Element): Element {
      if (element instanceof HTMLInputElement) {
        if (element.type === 'checkbox' || element.type === 'radio') {
          const wrappingLabel = element.closest('label');
          if (wrappingLabel && isVisible(wrappingLabel)) {
            return wrappingLabel;
          }
          if (element.id) {
            const associated = document.querySelector(`label[for="${CSS.escape(element.id)}"]`);
            if (associated && isVisible(associated)) {
              return associated;
            }
          }
        }
      }
      return element;
    }

    const interactiveSelector = [
      'a[href]',
      'button',
      'input:not([type="hidden"])',
      'select',
      'textarea',
      'summary',
      '[role="button"]',
      '[role="tab"]',
      '[role="radio"]',
      '[role="checkbox"]',
      '[role="switch"]',
      '[role="combobox"]',
      '[role="menuitem"]',
      '[role="option"]',
      '[contenteditable="true"]',
    ].join(',');

    const violations: Violation[] = [];
    let checkedCount = 0;
    let primaryCheckedCount = 0;
    let smallestWidth = Number.POSITIVE_INFINITY;
    let smallestHeight = Number.POSITIVE_INFINITY;
    let primarySmallestWidth = Number.POSITIVE_INFINITY;
    let primarySmallestHeight = Number.POSITIVE_INFINITY;
    const seenTargets = new Set<Element>();

    for (const element of Array.from(document.querySelectorAll(interactiveSelector))) {
      if (isExcluded(element) || !isVisible(element)) {
        continue;
      }
      const target = resolveTargetElement(element);
      if (seenTargets.has(target)) {
        continue;
      }
      seenTargets.add(target);
      if (!isVisible(target)) {
        continue;
      }

      const rect = target.getBoundingClientRect();
      const width = Math.round(rect.width * 10) / 10;
      const height = Math.round(rect.height * 10) / 10;
      const backgroundColor = normalizeColor(getComputedStyle(target).backgroundColor);
      const isPrimary = brandColors.has(backgroundColor);
      const requiredSize = isPrimary ? opts.primaryMinimumSize : opts.minimumSize;

      checkedCount += 1;
      smallestWidth = Math.min(smallestWidth, width);
      smallestHeight = Math.min(smallestHeight, height);
      if (isPrimary) {
        primaryCheckedCount += 1;
        primarySmallestWidth = Math.min(primarySmallestWidth, width);
        primarySmallestHeight = Math.min(primarySmallestHeight, height);
      }

      if (width + 0.01 < requiredSize || height + 0.01 < requiredSize) {
        violations.push({
          selector: selectorFor(target),
          text: labelFor(element),
          width,
          height,
          requiredSize,
          isPrimary,
        });
      }
    }

    return {
      checkedCount,
      primaryCheckedCount,
      smallestWidth: Number.isFinite(smallestWidth) ? smallestWidth : 0,
      smallestHeight: Number.isFinite(smallestHeight) ? smallestHeight : 0,
      primarySmallestWidth: Number.isFinite(primarySmallestWidth) ? primarySmallestWidth : 0,
      primarySmallestHeight: Number.isFinite(primarySmallestHeight) ? primarySmallestHeight : 0,
      violations,
    };
  }, resolvedOptions);
}

/**
 * Audits zero horizontal document or body overflow and captures protruding
 * elements for diagnostics.
 */
export async function collectOverflowViolations(page: Page): Promise<OverflowAuditResult> {
  return page.evaluate(() => {
    function selectorFor(element: Element): string {
      const tag = element.tagName.toLowerCase();
      const id = element.id ? `#${element.id}` : '';
      const testId = element.getAttribute('data-testid');
      const testIdPart = testId ? `[data-testid="${testId}"]` : '';
      return `${tag}${id}${testIdPart}`.slice(0, 160);
    }

    const documentElement = document.documentElement;
    const body = document.body;
    const viewportWidth = documentElement.clientWidth;
    const offenders: Array<{
      selector: string;
      left: number;
      right: number;
      scrollWidth: number;
      clientWidth: number;
    }> = [];

    for (const element of Array.from(body.querySelectorAll('*'))) {
      if (!(element instanceof HTMLElement || element instanceof SVGElement)) {
        continue;
      }
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        continue;
      }
      if (rect.right > viewportWidth + 1 || rect.left < -1) {
        offenders.push({
          selector: selectorFor(element),
          left: Math.round(rect.left * 10) / 10,
          right: Math.round(rect.right * 10) / 10,
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
        });
      }
    }

    return {
      documentScrollWidth: documentElement.scrollWidth,
      documentClientWidth: documentElement.clientWidth,
      bodyScrollWidth: body.scrollWidth,
      bodyClientWidth: body.clientWidth,
      viewportWidth,
      offenders: offenders.slice(0, 25),
    };
  });
}

/**
 * Verifies self-hosted Be Vietnam Pro and JetBrains Mono faces load, carry
 * Vietnamese diacritics, and keep the global body line-height ratio.
 */
export async function collectFontAudit(page: Page): Promise<FontAuditResult> {
  return page.evaluate(async () => {
    await document.fonts.ready;

    const normalizedFamily = (family: string): string => family.replace(/["']/g, '').trim();
    const extractPrimaryFamily = (fontFamilyValue: string): string => {
      const firstToken = fontFamilyValue.split(',')[0] ?? '';
      return normalizedFamily(firstToken);
    };
    const isBeVietnamPro = (family: string): boolean =>
      /be[\s_-]*vietnam[\s_-]*pro/i.test(family) && !/fallback/i.test(family);
    const isJetBrainsMono = (family: string): boolean =>
      /jetbrains[\s_-]*mono/i.test(family) && !/fallback/i.test(family);

    const diacriticProbe = document.createElement('span');
    diacriticProbe.textContent = 'ấệữộ';
    diacriticProbe.style.position = 'absolute';
    diacriticProbe.style.visibility = 'hidden';
    diacriticProbe.style.fontFamily = 'var(--font-sans)';
    diacriticProbe.style.fontSize = '56px';
    diacriticProbe.style.fontWeight = '700';
    diacriticProbe.style.lineHeight = '1.05';
    document.body.appendChild(diacriticProbe);
    const diacriticProbeFontFamily = getComputedStyle(diacriticProbe).fontFamily;

    const monoProbe = document.createElement('span');
    monoProbe.textContent = 'A-042 09:42';
    monoProbe.style.position = 'absolute';
    monoProbe.style.visibility = 'hidden';
    monoProbe.style.fontFamily = 'var(--font-mono)';
    document.body.appendChild(monoProbe);
    const monoProbeFontFamily = getComputedStyle(monoProbe).fontFamily;

    const sansPrimaryFamily = extractPrimaryFamily(diacriticProbeFontFamily) || 'Be Vietnam Pro';
    const monoPrimaryFamily = extractPrimaryFamily(monoProbeFontFamily) || 'JetBrains Mono';

    const beFaces = await document.fonts.load(`400 16px "${sansPrimaryFamily}"`, 'Tiếng Việt ấệữộ');
    const beBoldFaces = await document.fonts.load(`700 56px "${sansPrimaryFamily}"`, 'ấệữộ');
    const monoFaces = await document.fonts.load(`600 12px "${monoPrimaryFamily}"`, 'A-042 09:42');

    const diacriticProbeWidth = diacriticProbe.getBoundingClientRect().width;
    diacriticProbe.remove();
    monoProbe.remove();

    const loadedFamilies = new Set<string>();
    let beVietnamProFaceCount = 0;
    let jetBrainsMonoFaceCount = 0;

    document.fonts.forEach((face) => {
      const family = normalizedFamily(face.family);
      if (face.status === 'loaded') {
        loadedFamilies.add(family);
        if (isBeVietnamPro(family)) {
          beVietnamProFaceCount += 1;
        }
        if (isJetBrainsMono(family)) {
          jetBrainsMonoFaceCount += 1;
        }
      }
    });

    const bodyStyle = getComputedStyle(document.body);
    const bodyFontSize = Number.parseFloat(bodyStyle.fontSize || '16') || 16;
    const bodyLineHeight = Number.parseFloat(bodyStyle.lineHeight || '0') || bodyFontSize * 1.2;

    const beLoaded =
      beFaces.some(
        (face) => face.status === 'loaded' && isBeVietnamPro(normalizedFamily(face.family))
      ) ||
      beBoldFaces.some(
        (face) => face.status === 'loaded' && isBeVietnamPro(normalizedFamily(face.family))
      ) ||
      beVietnamProFaceCount > 0;
    const monoLoaded =
      monoFaces.some(
        (face) => face.status === 'loaded' && isJetBrainsMono(normalizedFamily(face.family))
      ) || jetBrainsMonoFaceCount > 0;

    return {
      lang: document.documentElement.lang || null,
      beVietnamProLoaded: beLoaded,
      jetBrainsMonoLoaded: monoLoaded,
      beVietnamProFaceCount,
      jetBrainsMonoFaceCount,
      bodyFontFamily: bodyStyle.fontFamily,
      bodyLineHeightRatio: Math.round((bodyLineHeight / bodyFontSize) * 100) / 100,
      diacriticProbeFontFamily,
      diacriticProbeWidth: Math.round(diacriticProbeWidth * 10) / 10,
      diacriticFontCheck: document.fonts.check(`700 56px "${sansPrimaryFamily}"`, 'ấệữộ'),
      monoProbeFontFamily,
      loadedFamilies: [...loadedFamilies].sort(),
    };
  });
}

/**
 * Collects computed animation and transition durations inside a root selector
 * so reduced-motion tests can assert pulse and motion suppression.
 */
export async function collectMotionAudit(
  page: Page,
  rootSelector = 'body'
): Promise<MotionAuditResult> {
  return page.evaluate((selector) => {
    function parseDurationToSeconds(value: string): number {
      const trimmed = value.trim();
      if (trimmed.endsWith('ms')) {
        return Number.parseFloat(trimmed.slice(0, -2)) / 1000;
      }
      if (trimmed.endsWith('s')) {
        return Number.parseFloat(trimmed.slice(0, -1));
      }
      return 0;
    }

    function maxDurationSeconds(value: string): number {
      return Math.max(
        0,
        ...value
          .split(',')
          .map((part) => parseDurationToSeconds(part))
          .filter((part) => Number.isFinite(part))
      );
    }

    function selectorFor(element: Element): string {
      const tag = element.tagName.toLowerCase();
      const id = element.id ? `#${element.id}` : '';
      const classList = Array.from(element.classList).slice(0, 3);
      const classes = classList.length > 0 ? `.${classList.join('.')}` : '';
      const testId = element.getAttribute('data-testid');
      const testIdPart = testId ? `[data-testid="${testId}"]` : '';
      return `${tag}${id}${classes}${testIdPart}`.slice(0, 160);
    }

    const root = document.querySelector(selector) ?? document.body;
    const elements = [root, ...Array.from(root.querySelectorAll('*'))];
    const animatedElements: MotionAuditResult['animatedElements'] = [];
    const transitionedElements: MotionAuditResult['transitionedElements'] = [];

    for (const element of elements) {
      const style = getComputedStyle(element);
      const animationSeconds = maxDurationSeconds(style.animationDuration);
      if (style.animationName !== 'none' && animationSeconds > 0.001) {
        animatedElements.push({
          selector: selectorFor(element),
          animationName: style.animationName,
          animationDuration: style.animationDuration,
          animationIterationCount: style.animationIterationCount,
          transform: style.transform,
        });
      }

      const transitionSeconds = maxDurationSeconds(style.transitionDuration);
      if (style.transitionProperty !== 'none' && transitionSeconds > 0.001) {
        transitionedElements.push({
          selector: selectorFor(element),
          transitionProperty: style.transitionProperty,
          transitionDuration: style.transitionDuration,
        });
      }
    }

    const activeAnimations = document.getAnimations().map((animation) => {
      const timing = animation.effect?.getComputedTiming() ?? null;
      return {
        playState: animation.playState,
        iterations: timing && typeof timing.iterations === 'number' ? timing.iterations : null,
        duration: timing && typeof timing.duration === 'number' ? timing.duration : null,
      };
    });

    return {
      animatedElements,
      transitionedElements,
      activeAnimations,
    };
  }, rootSelector);
}

function parseNodeRgb(color: string): { r: number; g: number; b: number; a: number } | null {
  const match = /^rgba?\((.+)\)$/i.exec(color.trim());
  if (!match) {
    return null;
  }
  const parts = match[1]
    .split(/[,\s/]+/)
    .filter(Boolean)
    .map(Number);
  if (parts.length < 3 || parts.slice(0, 3).some((part) => !Number.isFinite(part))) {
    return null;
  }
  return {
    r: parts[0],
    g: parts[1],
    b: parts[2],
    a: parts.length >= 4 && Number.isFinite(parts[3]) ? parts[3] : 1,
  };
}

function compositeOver(foreground: string, background: string): string {
  const front = parseNodeRgb(foreground);
  const back = parseNodeRgb(background);
  if (!front || !back) {
    throw new Error(`Unable to parse CSS colors for contrast: ${foreground} / ${background}`);
  }
  const alpha = front.a;
  const blended = {
    r: front.r * alpha + back.r * (1 - alpha),
    g: front.g * alpha + back.g * (1 - alpha),
    b: front.b * alpha + back.b * (1 - alpha),
  };
  return `rgb(${blended.r}, ${blended.g}, ${blended.b})`;
}

function relativeLuminance(color: string): number {
  const parsed = parseNodeRgb(color);
  if (!parsed) {
    throw new Error(`Unable to parse CSS color: ${color}`);
  }
  const channel = (value: number): number => {
    const normalized = Math.min(1, Math.max(0, value / 255));
    return normalized <= 0.03928 ? normalized / 12.92 : Math.pow((normalized + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(parsed.r) + 0.7152 * channel(parsed.g) + 0.0722 * channel(parsed.b);
}

/**
 * Computes contrast between two CSS rgb/rgba colors in Node after compositing
 * the foreground alpha over the background.
 */
export function computeStaticContrast(
  foreground: string,
  background: string
): StaticContrastResult {
  const opaqueBackground = compositeOver(background, 'rgb(255, 255, 255)');
  const compositeForeground = compositeOver(foreground, opaqueBackground);
  const foregroundLuminance = relativeLuminance(compositeForeground);
  const backgroundLuminance = relativeLuminance(opaqueBackground);
  const lighter = Math.max(foregroundLuminance, backgroundLuminance);
  const darker = Math.min(foregroundLuminance, backgroundLuminance);
  return {
    foreground: compositeForeground,
    background: opaqueBackground,
    ratio: Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100,
  };
}
