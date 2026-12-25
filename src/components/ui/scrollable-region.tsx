import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';

export type ScrollableRegionProps = Omit<ComponentProps<'div'>, 'role' | 'tabIndex'> & {
  'aria-label': string;
};

/**
 * Keyboard-focusable scrollable region (WCAG 2.2 SC 2.1.1 G202, SC 1.3.1 ARIA11,
 * SC 2.4.7 C45/G195). Enables keyboard-only users to focus clipped tables and
 * scroll with Arrow, Page Up, Page Down, Home, and End keys even when no
 * interactive controls appear inside the region.
 */
export function ScrollableRegion({ className, ...props }: ScrollableRegionProps) {
  return (
    <div
      role="region"
      tabIndex={0}
      className={cn(
        'overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-nt-focus-ring',
        className
      )}
      {...props}
    />
  );
}
