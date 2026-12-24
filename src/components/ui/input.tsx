import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';

export type InputProps = ComponentProps<'input'>;

export function Input({ className, type = 'text', ...props }: InputProps) {
  return (
    <input
      type={type}
      className={cn(
        'flex min-h-[48px] w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3.5 py-2.5 text-sm text-nt-ink transition-colors duration-150 placeholder:text-nt-ink-subtle focus-visible:border-nt-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-nt-focus-ring aria-[invalid=true]:border-nt-crimson-ink aria-[invalid=true]:focus-visible:outline-nt-focus-ring-danger disabled:cursor-not-allowed disabled:bg-nt-well disabled:text-nt-ink-subtle motion-reduce:transition-none',
        className
      )}
      {...props}
    />
  );
}
