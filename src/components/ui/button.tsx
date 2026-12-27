import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';

export const buttonVariants = cva(
  'inline-flex min-w-6 items-center justify-center gap-2 whitespace-nowrap rounded-nt-control text-sm font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:pointer-events-none disabled:cursor-not-allowed aria-disabled:cursor-not-allowed motion-reduce:transition-none',
  {
    variants: {
      variant: {
        default:
          'bg-nt-brand text-nt-brand-foreground hover:bg-nt-brand-strong focus-visible:outline-nt-focus-ring disabled:bg-nt-well disabled:text-nt-ink-subtle aria-disabled:bg-nt-well aria-disabled:text-nt-ink-subtle aria-disabled:hover:bg-nt-well',
        platform:
          'bg-nt-platform-accent text-nt-on-brand hover:bg-nt-platform-accent-strong focus-visible:outline-nt-focus-ring-platform disabled:bg-nt-platform-rail disabled:text-nt-ink-subtle aria-disabled:bg-nt-platform-rail aria-disabled:text-nt-ink-subtle aria-disabled:hover:bg-nt-platform-rail',
        secondary:
          'border border-nt-rule-strong bg-nt-surface text-nt-ink hover:bg-nt-paper focus-visible:outline-nt-focus-ring disabled:bg-nt-well disabled:text-nt-ink-subtle aria-disabled:bg-nt-well aria-disabled:text-nt-ink-subtle aria-disabled:hover:bg-nt-well',
        outline:
          'border border-nt-rule-strong bg-transparent text-nt-ink hover:bg-nt-well focus-visible:outline-nt-focus-ring disabled:opacity-60 aria-disabled:opacity-60 aria-disabled:hover:bg-transparent',
        destructive:
          'bg-nt-crimson-ink text-nt-on-brand hover:bg-nt-crimson-ink/90 focus-visible:outline-nt-focus-ring-danger disabled:opacity-60 aria-disabled:opacity-60 aria-disabled:hover:bg-nt-crimson-ink',
        'warning-wash':
          'border border-nt-amber-ink bg-nt-amber-wash text-nt-amber-ink hover:bg-nt-amber-wash/80 focus-visible:outline-nt-focus-ring disabled:opacity-60 aria-disabled:opacity-60 aria-disabled:hover:bg-nt-amber-wash forced-colors:border-2',
        'danger-wash':
          'border border-nt-crimson-ink bg-nt-crimson-wash text-nt-crimson-ink hover:bg-nt-crimson-wash/80 focus-visible:outline-nt-focus-ring-danger disabled:opacity-60 aria-disabled:opacity-60 aria-disabled:hover:bg-nt-crimson-wash forced-colors:border-2',
        ghost:
          'text-nt-ink hover:bg-nt-well focus-visible:outline-nt-focus-ring disabled:opacity-60 aria-disabled:opacity-60 aria-disabled:hover:bg-transparent',
      },
      focusTone: {
        default: '',
        inverse: 'focus-visible:outline-nt-focus-ring-inverse',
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
      focusTone: 'default',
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
  focusTone,
  size,
  asChild = false,
  type = 'button',
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot : 'button';

  return (
    <Comp
      className={cn(buttonVariants({ variant, focusTone, size, className }))}
      type={asChild ? undefined : type}
      {...props}
    />
  );
}
