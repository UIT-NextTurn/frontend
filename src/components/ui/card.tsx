import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';

export function Card({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn('rounded-nt-pane border border-nt-rule bg-nt-surface text-nt-ink', className)}
      {...props}
    />
  );
}

export function CardHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex flex-col space-y-1.5 p-6', className)} {...props} />;
}

export type HeadingLevel = 'h1' | 'h2' | 'h3' | 'h4';

export interface CardTitleProps extends ComponentProps<'h2'> {
  as?: HeadingLevel;
}

export function CardTitle({ as = 'h2', className, ...props }: CardTitleProps) {
  const Heading = as;
  return (
    <Heading className={cn('text-xl font-bold tracking-tight text-nt-ink', className)} {...props} />
  );
}

export function CardDescription({ className, ...props }: ComponentProps<'p'>) {
  return <p className={cn('text-sm text-nt-ink-muted', className)} {...props} />;
}

export function CardContent({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('px-6 pb-6', className)} {...props} />;
}

export function CardFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn('flex items-center border-t border-nt-rule px-6 py-4', className)}
      {...props}
    />
  );
}
