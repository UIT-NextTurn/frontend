import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';

export const architecturalPaneVariants = cva(
  'flex flex-col rounded-nt-pane border border-nt-rule text-nt-ink',
  {
    variants: {
      surface: {
        default: 'bg-nt-surface',
        well: 'bg-nt-well',
        canvas: 'bg-nt-paper',
      },
      elevation: {
        flat: 'shadow-none',
        calling: 'shadow-nt-calling',
        popover: 'shadow-nt-popover',
        modal: 'shadow-nt-modal',
      },
    },
    defaultVariants: {
      surface: 'default',
      elevation: 'flat',
    },
  }
);

export interface ArchitecturalPaneProps
  extends ComponentProps<'div'>, VariantProps<typeof architecturalPaneVariants> {}

export function ArchitecturalPane({
  className,
  surface,
  elevation,
  ...props
}: ArchitecturalPaneProps) {
  return (
    <div className={cn(architecturalPaneVariants({ surface, elevation }), className)} {...props} />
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
