import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';

export const alertVariants = cva(
  'relative w-full rounded-nt-pane border px-4 py-3 text-sm [&>svg~*]:pl-7 [&>svg]:absolute [&>svg]:top-3.5 [&>svg]:left-4',
  {
    variants: {
      variant: {
        default: 'border-nt-rule bg-nt-well text-nt-ink [&>svg]:text-nt-ink-muted',
        info: 'border-nt-brand-border bg-nt-brand-wash text-nt-brand-ink [&>svg]:text-nt-brand-ink',
        success: 'border-nt-moss-border bg-nt-moss-wash text-nt-moss-ink [&>svg]:text-nt-moss-ink',
        warning:
          'border-nt-amber-border bg-nt-amber-wash text-nt-amber-ink [&>svg]:text-nt-amber-ink',
        destructive:
          'border-nt-crimson-border bg-nt-crimson-wash text-nt-crimson-ink [&>svg]:text-nt-crimson-ink',
        platformError:
          'border-nt-crimson-border bg-nt-platform-banner text-nt-crimson-wash [&>svg]:text-nt-crimson-border',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export interface AlertProps extends ComponentProps<'div'>, VariantProps<typeof alertVariants> {}

export function Alert({ className, variant, role = 'alert', ...props }: AlertProps) {
  return <div role={role} className={cn(alertVariants({ variant }), className)} {...props} />;
}

export type AlertHeadingLevel = 'h1' | 'h2' | 'h3' | 'h4';

export interface AlertTitleProps extends ComponentProps<'h3'> {
  as?: AlertHeadingLevel;
}

export function AlertTitle({ as = 'h3', className, ...props }: AlertTitleProps) {
  const Heading = as;
  return <Heading className={cn('mb-1 font-semibold leading-[1.38]', className)} {...props} />;
}

export function AlertDescription({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('text-sm leading-relaxed', className)} {...props} />;
}
