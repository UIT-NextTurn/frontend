'use client';

import * as RadioGroupPrimitive from '@radix-ui/react-radio-group';
import { Check } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';

import { cn } from '@/lib/utils';

export type RadioGroupProps = ComponentProps<typeof RadioGroupPrimitive.Root>;

/**
 * Accessible RadioGroup primitive wrapping `@radix-ui/react-radio-group` with
 * roving `tabIndex`, arrow-key navigation, and disabled-item skipping.
 */
export function RadioGroup({ className, ...props }: RadioGroupProps) {
  return <RadioGroupPrimitive.Root className={cn(className)} {...props} />;
}

export type RadioGroupItemProps = ComponentProps<typeof RadioGroupPrimitive.Item>;

export function RadioGroupItem({ className, ...props }: RadioGroupItemProps) {
  return (
    <RadioGroupPrimitive.Item
      className={cn(
        'cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-nt-brand/25 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none forced-colors:outline-1',
        className
      )}
      {...props}
    />
  );
}

export const RadioGroupIndicator = RadioGroupPrimitive.Indicator;

export type RadioCardGroupProps = ComponentProps<typeof RadioGroupPrimitive.Root>;

/**
 * Accessible card-style radio group built on Radix `RadioGroup`.
 * Exposes a single tab stop per group with arrow-key navigation and skips
 * disabled items automatically.
 */
export function RadioCardGroup({ className, ...props }: RadioCardGroupProps) {
  return <RadioGroupPrimitive.Root className={cn('grid gap-2', className)} {...props} />;
}

export type RadioCardTone = 'tenant' | 'brand';

export interface RadioCardItemProps extends Omit<
  ComponentProps<typeof RadioGroupPrimitive.Item>,
  'children'
> {
  tone?: RadioCardTone;
  children: ReactNode;
}

/**
 * Selectable radio card item with a built-in non-color selection checkmark
 * indicator (`aria-hidden="true"`) rendered via `RadioGroup.Indicator` so
 * selection is never communicated by color alone (WCAG 2.2 SC 1.4.1).
 */
export function RadioCardItem({
  className,
  tone = 'tenant',
  children,
  ...props
}: RadioCardItemProps) {
  const isTenantTone = tone === 'tenant';

  return (
    <RadioGroupPrimitive.Item
      className={cn(
        'group relative flex h-auto min-h-[48px] w-full cursor-pointer items-center justify-between gap-3 rounded-nt-control border px-3.5 py-2.5 text-left font-normal text-nt-ink transition-colors duration-150 focus-visible:outline-none focus-visible:ring-4 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none forced-colors:outline-1',
        isTenantTone
          ? 'border-nt-rule-strong bg-nt-customer-card hover:bg-nt-well focus-visible:ring-nt-tenant-brand/25 data-[state=checked]:border-nt-tenant-brand data-[state=checked]:bg-nt-brand-wash data-[state=checked]:hover:bg-nt-brand-wash'
          : 'border-nt-rule-strong bg-nt-surface hover:bg-nt-well focus-visible:ring-nt-brand/25 data-[state=checked]:border-nt-brand data-[state=checked]:bg-nt-brand-wash data-[state=checked]:hover:bg-nt-brand-wash',
        className
      )}
      {...props}
    >
      <span className="flex min-w-0 flex-1 items-center justify-between gap-3">{children}</span>
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors duration-150 motion-reduce:transition-none',
          isTenantTone
            ? 'border-nt-rule-strong bg-nt-customer-card group-data-[state=checked]:border-nt-tenant-brand group-data-[state=checked]:bg-nt-tenant-brand group-data-[state=checked]:text-nt-tenant-brand-contrast'
            : 'border-nt-rule-strong bg-nt-surface group-data-[state=checked]:border-nt-brand group-data-[state=checked]:bg-nt-brand group-data-[state=checked]:text-nt-on-brand'
        )}
      >
        <RadioGroupPrimitive.Indicator asChild>
          <Check
            data-selected-indicator="true"
            className="h-3.5 w-3.5"
            strokeWidth={2.5}
            aria-hidden="true"
          />
        </RadioGroupPrimitive.Indicator>
      </span>
    </RadioGroupPrimitive.Item>
  );
}
