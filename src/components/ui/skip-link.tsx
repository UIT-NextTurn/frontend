import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';

export interface SkipLinkProps extends Omit<ComponentProps<'a'>, 'href'> {
  href?: string;
  label?: string;
}

/**
 * Visually hidden bypass-block link revealed on keyboard focus.
 * Targets `<main id="main-content" tabIndex={-1}>` by default per WCAG 2.2 SC 2.4.1
 * and renders a two-color focus indicator (WCAG 2.2 Technique C40 / G195) for >= 3:1
 * contrast across both dark navigation rails and light page canvases.
 */
export function SkipLink({
  href = '#main-content',
  label = 'Chuyển đến nội dung chính',
  className,
  children,
  ...props
}: SkipLinkProps) {
  return (
    <a
      href={href}
      className={cn(
        'sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:inline-flex focus:min-h-[44px] focus:items-center focus:rounded-nt-control focus:border focus:border-nt-brand-border focus:bg-nt-surface focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-nt-ink focus:shadow-nt-skip-link-focus focus:outline-2 focus:outline-offset-2 focus:outline-nt-focus-ring',
        className
      )}
      {...props}
    >
      {children ?? label}
    </a>
  );
}
