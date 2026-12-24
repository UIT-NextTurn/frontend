import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';

export const buttonVariants = cva(
  'inline-flex min-w-6 items-center justify-center gap-2 whitespace-nowrap rounded-nt-control text-sm font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-4 disabled:pointer-events-none disabled:cursor-not-allowed motion-reduce:transition-none',
  {
    variants: {
      variant: {
        default:
          'bg-nt-brand text-nt-on-brand hover:bg-nt-brand-strong focus-visible:ring-nt-brand/25 disabled:bg-nt-well disabled:text-nt-ink-subtle',
        platform:
          'bg-nt-platform-accent text-nt-on-brand hover:bg-nt-platform-accent-strong focus-visible:ring-nt-platform-accent/35 disabled:bg-nt-platform-rail disabled:text-nt-ink-subtle',
        secondary:
          'border border-nt-rule-strong bg-nt-surface text-nt-ink hover:bg-nt-paper focus-visible:ring-nt-brand/20 disabled:bg-nt-well disabled:text-nt-ink-subtle',
        outline:
          'border border-nt-rule-strong bg-transparent text-nt-ink hover:bg-nt-well focus-visible:ring-nt-brand/20 disabled:opacity-60',
        destructive:
          'bg-nt-crimson-ink text-nt-on-brand hover:bg-nt-crimson-ink/90 focus-visible:ring-nt-crimson-ink/25 disabled:opacity-60',
        ghost: 'text-nt-ink hover:bg-nt-well focus-visible:ring-nt-brand/20 disabled:opacity-60',
      },
      size: {
        default: 'min-h-[44px] px-4 py-2',
        lg: 'min-h-[48px] px-5 py-3 text-base',
        sm: 'min-h-[44px] px-3 py-2 text-sm',
        xs: 'min-h-6 min-w-6 px-2 py-0.5 text-xs',
        icon: 'h-11 w-11',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps extends ComponentProps<'button'>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export function Button({
  className,
  variant,
  size,
  asChild = false,
  type = 'button',
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot : 'button';

  return (
    <Comp
      className={cn(buttonVariants({ variant, size, className }))}
      type={asChild ? undefined : type}
      {...props}
    />
  );
}
