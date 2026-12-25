'use client';

import { useEffect, type RefObject } from 'react';

export interface UseStickyHeightTokenOptions {
  /** Extra vertical offset in pixels (for example, a sticky top gap) added to the measured height. */
  extraPx?: number;
  /** Fallback CSS length used when DOM measurement is unavailable or 0 (for example, in jsdom). */
  fallback?: string;
  /** Whether the custom property should be synced while mounted (defaults to true). */
  enabled?: boolean;
}

/**
 * Measures a sticky/fixed chrome element and keeps a root CSS custom property
 * synchronized across viewport resizes and content wraps so `scroll-padding`
 * prevents focused controls from being obscured (WCAG 2.2 SC 2.4.11 / C43).
 */
export function useStickyHeightToken(
  ref: RefObject<HTMLElement | null>,
  cssVarName: string,
  options: UseStickyHeightTokenOptions = {}
): void {
  const { extraPx = 0, fallback, enabled = true } = options;

  useEffect(() => {
    if (!enabled || typeof document === 'undefined') {
      return;
    }

    const root = document.documentElement;
    const element = ref.current;
    if (!element) {
      return;
    }

    const syncHeight = (measuredHeight?: number) => {
      const height = measuredHeight ?? element.getBoundingClientRect().height;
      if (height > 0) {
        root.style.setProperty(cssVarName, `${Math.ceil(height) + extraPx}px`);
      } else if (fallback) {
        root.style.setProperty(cssVarName, fallback);
      } else {
        root.style.removeProperty(cssVarName);
      }
    };

    syncHeight();

    if (typeof ResizeObserver === 'undefined') {
      return () => {
        root.style.removeProperty(cssVarName);
      };
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) {
        syncHeight();
        return;
      }

      const borderBoxHeight = entry.borderBoxSize?.[0]?.blockSize;
      const resolvedHeight =
        typeof borderBoxHeight === 'number' && borderBoxHeight > 0
          ? borderBoxHeight
          : entry.contentRect.height > 0
            ? element.getBoundingClientRect().height || entry.contentRect.height
            : element.getBoundingClientRect().height;

      syncHeight(resolvedHeight);
    });

    observer.observe(element);

    return () => {
      observer.disconnect();
      root.style.removeProperty(cssVarName);
    };
  }, [ref, cssVarName, extraPx, fallback, enabled]);
}
