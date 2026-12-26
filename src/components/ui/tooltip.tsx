'use client';

import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

export const TooltipProvider = TooltipPrimitive.Provider;

export interface TooltipProps {
  content: ReactNode;
  children: ReactNode;
  disabled?: boolean;
  testId?: string;
  side?: TooltipPrimitive.TooltipContentProps['side'];
  sideOffset?: number;
  collisionPadding?: TooltipPrimitive.TooltipContentProps['collisionPadding'];
  contentClassName?: string;
}

/**
 * Accessible hover and focus tooltip primitive backed by `@radix-ui/react-tooltip`
 * and compliant with WCAG 2.2 SC 1.4.13:
 * - Hoverable: keeps popup content interactive (requires `disableHoverableContent={false}` on `TooltipProvider`).
 * - Dismissible: closes on Escape without moving pointer or keyboard focus.
 * - Persistent: stays open until pointer leaves, focus blurs, or Escape is pressed.
 * - Portal + collision-aware: escapes overflow-clipped ancestors and flips within the viewport.
 */
export function Tooltip({
  content,
  children,
  disabled = false,
  testId,
  side = 'bottom',
  sideOffset = 6,
  collisionPadding = 12,
  contentClassName,
}: TooltipProps) {
  if (disabled) {
    return <>{children}</>;
  }

  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={sideOffset}
          avoidCollisions
          collisionPadding={collisionPadding}
          data-testid={testId}
          className={cn(
            'z-50 max-w-[min(18rem,calc(100vw-2rem))] whitespace-normal break-words rounded-nt-control border border-nt-rule-strong bg-nt-ink px-2 py-1 text-xs font-medium text-nt-surface shadow-nt-popover',
            contentClassName
          )}
        >
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}
