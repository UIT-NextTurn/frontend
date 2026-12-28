import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';

export function ArchitecturalPane({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'flex flex-col rounded-nt-pane border border-nt-rule bg-nt-surface text-nt-ink shadow-none',
        className
      )}
      {...props}
    />
  );
}

export function ArchitecturalPaneHeader({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn('flex flex-col space-y-1.5 border-b border-nt-rule px-5 py-4', className)}
      {...props}
    />
  );
}

export function ArchitecturalPaneTitle({ className, ...props }: ComponentProps<'h2'>) {
  return (
    <h2
      className={cn('text-base font-semibold leading-[1.38] text-nt-ink', className)}
      {...props}
    />
  );
}

export function ArchitecturalPaneDescription({ className, ...props }: ComponentProps<'p'>) {
  return <p className={cn('text-sm leading-[1.55] text-nt-ink-muted', className)} {...props} />;
}

export function ArchitecturalPaneContent({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('px-5 py-4', className)} {...props} />;
}

export function ArchitecturalPaneFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'flex items-center gap-2 border-t border-nt-rule px-5 py-3 text-xs text-nt-ink-muted',
        className
      )}
      {...props}
    />
  );
}
