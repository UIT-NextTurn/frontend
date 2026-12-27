'use client';

import * as RadioGroupPrimitive from '@radix-ui/react-radio-group';
import { Check } from 'lucide-react';
import { type ComponentProps, type ReactNode, type Ref, useImperativeHandle, useRef } from 'react';

import { focusRing } from '@/lib/focus-ring';
import { cn } from '@/lib/utils';

function focusRadioGroupItem(root: HTMLDivElement | null, options?: FocusOptions) {
  if (!root) {
    return;
  }
  const target =
    root.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]:not([disabled])') ??
    root.querySelector<HTMLElement>('[role="radio"]:not([disabled])');
  target?.focus(options);
}

function useRadioGroupFocusRef(ref: Ref<HTMLDivElement> | undefined) {
  const rootRef = useRef<HTMLDivElement>(null);

  useImperativeHandle(ref, () => {
    const root = rootRef.current;
    if (!root) {
      return null as unknown as HTMLDivElement;
    }

    return new Proxy(root, {
      get(target, prop) {
        if (prop === 'focus') {
          return (options?: FocusOptions) => {
            focusRadioGroupItem(target, options);
          };
        }
        const value: unknown = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  }, []);

  return rootRef;
}

export type RadioGroupProps = ComponentProps<typeof RadioGroupPrimitive.Root>;

/**
 * Accessible RadioGroup primitive wrapping `@radix-ui/react-radio-group` with
 * roving `tabIndex`, arrow-key navigation, disabled-item skipping, and
 * focus-delegating `ref` forwarding for form error focus management.
 */
export function RadioGroup({ className, ref, ...props }: RadioGroupProps) {
  const rootRef = useRadioGroupFocusRef(ref);
  return <RadioGroupPrimitive.Root ref={rootRef} className={cn(className)} {...props} />;
}

export type RadioGroupItemProps = ComponentProps<typeof RadioGroupPrimitive.Item>;

export function RadioGroupItem({ className, ...props }: RadioGroupItemProps) {
  return (
    <RadioGroupPrimitive.Item
      className={cn(
        'cursor-pointer transition-colors duration-150 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none',
        focusRing(),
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
  return <RadioGroup className={cn('grid gap-2', className)} {...props} />;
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
        'group relative flex h-auto min-h-[48px] w-full cursor-pointer items-center justify-between gap-3 rounded-nt-control border px-3.5 py-2.5 text-left font-normal text-nt-ink transition-colors duration-150 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none',
        focusRing(),
        isTenantTone
          ? 'border-nt-rule-strong bg-nt-customer-card hover:bg-nt-well data-[state=checked]:border-nt-tenant-brand-border data-[state=checked]:bg-nt-tenant-brand-wash data-[state=checked]:hover:bg-nt-tenant-brand-wash'
          : 'border-nt-rule-strong bg-nt-surface hover:bg-nt-well data-[state=checked]:border-nt-brand-border data-[state=checked]:bg-nt-brand-wash data-[state=checked]:hover:bg-nt-brand-wash',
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
            ? 'border-nt-rule-strong bg-nt-customer-card group-data-[state=checked]:border-nt-tenant-brand-border group-data-[state=checked]:bg-nt-tenant-brand group-data-[state=checked]:text-nt-tenant-brand-contrast'
            : 'border-nt-rule-strong bg-nt-surface group-data-[state=checked]:border-nt-brand-border group-data-[state=checked]:bg-nt-brand group-data-[state=checked]:text-nt-brand-foreground'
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
