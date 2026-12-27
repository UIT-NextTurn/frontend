import type { ComponentProps, CSSProperties } from 'react';

import { cn } from '@/lib/utils';

export type ScrollableRegionProps = Omit<ComponentProps<'div'>, 'role' | 'tabIndex'> & {
  'aria-label': string;
  /**
   * Optional horizontal scroll-padding-left offset (in pixels or a CSS length)
   * applied from the `sm` breakpoint upward so keyboard focus stays visible
   * beside sticky leading columns (WCAG 2.2 SC 2.4.11, Technique C43).
   */
  stickyStartOffset?: number | string;
};

/**
 * Keyboard-focusable scrollable region (WCAG 2.2 SC 2.1.1 G202, SC 1.3.1 ARIA11,
 * SC 2.4.7 C45/G195, SC 2.4.11 C43). Enables keyboard-only users to focus
 * clipped tables and scroll with Arrow, Page Up, Page Down, Home, and End keys
 * even when no interactive controls appear inside the region, and optionally
 * reserves horizontal scroll-padding-left for sticky leading columns.
 */
export function ScrollableRegion({
  className,
  stickyStartOffset,
  style,
  ...props
}: ScrollableRegionProps) {
  const resolvedStickyStartOffset =
    typeof stickyStartOffset === 'number'
      ? stickyStartOffset > 0
        ? `${stickyStartOffset}px`
        : undefined
      : stickyStartOffset?.trim() || undefined;

  const mergedStyle: CSSProperties | undefined = resolvedStickyStartOffset
    ? ({
        '--scroll-sticky-start': resolvedStickyStartOffset,
        ...style,
      } as CSSProperties)
    : style;

  return (
    <div
      role="region"
      tabIndex={0}
      className={cn(
        'overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-nt-focus-ring',
        resolvedStickyStartOffset && 'sm:scroll-pl-[var(--scroll-sticky-start)]',
        className
      )}
      style={mergedStyle}
      {...props}
    />
  );
}
