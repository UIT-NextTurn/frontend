'use client';

import * as PopoverPrimitive from '@radix-ui/react-popover';
import type { ComponentProps } from 'react';

import { usePortalContainer } from '@/components/ui/portal-container-context';
import { cn } from '@/lib/utils';

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;

export interface PopoverContentProps extends ComponentProps<typeof PopoverPrimitive.Content> {
  container?: ComponentProps<typeof PopoverPrimitive.Portal>['container'];
}

export function PopoverContent({
  className,
  align = 'center',
  sideOffset = 6,
  avoidCollisions = true,
  collisionPadding = 12,
  container,
  ...props
}: PopoverContentProps) {
  const contextPortalContainer = usePortalContainer();
  const resolvedContainer =
    container !== undefined ? (container ?? undefined) : (contextPortalContainer ?? undefined);

  return (
    <PopoverPrimitive.Portal container={resolvedContainer}>
      <PopoverPrimitive.Content
        align={align}
        sideOffset={sideOffset}
        avoidCollisions={avoidCollisions}
        collisionPadding={collisionPadding}
        className={cn(
          'z-50 rounded-nt-pane border border-nt-rule bg-nt-surface text-nt-ink shadow-nt-popover focus:outline-none',
          className
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}
