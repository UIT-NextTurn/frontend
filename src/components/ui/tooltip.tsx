'use client';

import { useEffect, useState, type FocusEvent, type ReactNode } from 'react';

import { cn } from '@/lib/utils';

export interface TooltipProps {
  id: string;
  content: ReactNode;
  children: ReactNode;
  disabled?: boolean;
  testId?: string;
  wrapperTestId?: string;
  className?: string;
  contentClassName?: string;
}

/**
 * Accessible hover and focus tooltip primitive compliant with WCAG 2.2 SC 1.4.13:
 * - Hoverable: uses a zero-gap hover bridge without `pointer-events-none`.
 * - Dismissible: closes on Escape without moving pointer or keyboard focus.
 * - Persistent: stays open until pointer leaves, focus blurs, or Escape is pressed.
 */
export function Tooltip({
  id,
  content,
  children,
  disabled = false,
  testId,
  wrapperTestId,
  className,
  contentClassName,
}: TooltipProps) {
  const [isOpen, setIsOpen] = useState(false);
  const visible = !disabled && isOpen;

  useEffect(() => {
    if (!visible) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [visible]);

  const handleOpen = () => {
    if (!disabled) {
      setIsOpen(true);
    }
  };

  const handleBlur = (event: FocusEvent<HTMLSpanElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      setIsOpen(false);
    }
  };

  return (
    <span
      data-testid={wrapperTestId}
      onMouseEnter={handleOpen}
      onMouseLeave={() => setIsOpen(false)}
      onFocus={handleOpen}
      onBlur={handleBlur}
      className={cn('relative inline-flex', className)}
    >
      {children}
      {!disabled && (
        <span
          id={id}
          role="tooltip"
          data-testid={testId}
          data-state={visible ? 'open' : 'closed'}
          className={cn(
            'absolute left-1/2 top-full z-20 w-max max-w-[min(18rem,calc(100vw-2rem))] -translate-x-1/2 pt-1 sm:left-0 sm:translate-x-0',
            visible ? 'block' : 'hidden'
          )}
        >
          <span
            className={cn(
              'block max-w-[min(18rem,calc(100vw-2rem))] whitespace-normal break-words rounded-nt-control border border-nt-rule-strong bg-nt-ink px-2 py-1 text-xs font-medium text-nt-surface shadow-nt-popover',
              contentClassName
            )}
          >
            {content}
          </span>
        </span>
      )}
    </span>
  );
}
