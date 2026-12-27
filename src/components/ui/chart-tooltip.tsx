'use client';

import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

import { cn } from '@/lib/utils';

const DEFAULT_CLOSE_DELAY_MS = 120;
const LEFT_EDGE_THRESHOLD = 22;
const RIGHT_EDGE_THRESHOLD = 78;
const TOP_EDGE_THRESHOLD = 30;

export interface ChartTooltipItem<T> {
  id: string;
  data: T;
  /** Horizontal position as a percentage (0..100) of the chart container width. */
  xPercent: number;
  /** Vertical position as a percentage (0..100) of the chart container height. */
  yPercent: number;
}

export interface UseChartTooltipOptions {
  /** Grace delay (ms) before closing on pointer leave to support hover persistence. */
  closeDelayMs?: number;
}

export interface ChartTooltipTriggerOptions {
  /** Disables keyboard focus and tooltip opening (e.g. when chart is aria-hidden). */
  disabled?: boolean;
}

export interface ChartTooltipTriggerProps {
  tabIndex?: number;
  'aria-describedby'?: string;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
}

export interface ChartTooltipProps {
  id: string;
  open: boolean;
  xPercent: number;
  yPercent: number;
  children: ReactNode;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  className?: string;
  testId?: string;
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(100, Math.max(0, value));
}

function sanitizeTooltipId(rawId: string): string {
  return rawId.replace(/[^a-zA-Z0-9_-]/g, '');
}

/**
 * Shared state hook for accessible SVG chart tooltips compliant with WCAG 2.2 SC 1.4.13:
 * - Hoverable: short grace timer on leave allows moving the pointer onto the tooltip popover.
 * - Dismissible: pressing Escape closes the active tooltip without moving focus or pointer.
 * - Persistent: stays visible until pointer leaves both trigger and popover, focus blurs, or Escape is pressed.
 */
export function useChartTooltip<T>(options: UseChartTooltipOptions = {}) {
  const closeDelayMs = options.closeDelayMs ?? DEFAULT_CLOSE_DELAY_MS;
  const rawId = useId();
  const tooltipId = `chart-tooltip-${sanitizeTooltipId(rawId)}`;
  const [activeItem, setActiveItem] = useState<ChartTooltipItem<T> | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelClose = useCallback(() => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const close = useCallback(() => {
    cancelClose();
    setActiveItem(null);
  }, [cancelClose]);

  const open = useCallback(
    (item: ChartTooltipItem<T>) => {
      cancelClose();
      setActiveItem(item);
    },
    [cancelClose]
  );

  const scheduleClose = useCallback(() => {
    cancelClose();
    if (closeDelayMs <= 0) {
      setActiveItem(null);
      return;
    }
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      setActiveItem(null);
    }, closeDelayMs);
  }, [cancelClose, closeDelayMs]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (activeItem === null) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        close();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeItem, close]);

  const getTriggerProps = useCallback(
    (
      item: ChartTooltipItem<T>,
      triggerOptions: ChartTooltipTriggerOptions = {}
    ): ChartTooltipTriggerProps => {
      if (triggerOptions.disabled) {
        return {};
      }
      const isItemActive = activeItem?.id === item.id;
      return {
        tabIndex: 0,
        'aria-describedby': isItemActive ? tooltipId : undefined,
        onMouseEnter: () => open(item),
        onMouseLeave: scheduleClose,
        onFocus: () => open(item),
        onBlur: close,
      };
    },
    [activeItem?.id, close, open, scheduleClose, tooltipId]
  );

  const tooltipProps = {
    id: tooltipId,
    open: activeItem !== null,
    xPercent: activeItem?.xPercent ?? 0,
    yPercent: activeItem?.yPercent ?? 0,
    onMouseEnter: cancelClose,
    onMouseLeave: scheduleClose,
  };

  return {
    activeItem,
    isOpen: activeItem !== null,
    tooltipId,
    open,
    close,
    scheduleClose,
    cancelClose,
    getTriggerProps,
    tooltipProps,
  };
}

/**
 * Shared HTML `role="tooltip"` overlay for custom SVG charts inside a `relative` container.
 * Positions using normalized `xPercent` and `yPercent` coordinates with edge-clamping transforms
 * so tooltips never clip on narrow viewports or near chart borders.
 */
export function ChartTooltip({
  id,
  open,
  xPercent,
  yPercent,
  children,
  onMouseEnter,
  onMouseLeave,
  className,
  testId,
}: ChartTooltipProps) {
  if (!open || children === null || children === undefined) {
    return null;
  }

  const clampedX = clampPercent(xPercent);
  const clampedY = clampPercent(yPercent);

  const alignX: 'left' | 'center' | 'right' =
    clampedX <= LEFT_EDGE_THRESHOLD
      ? 'left'
      : clampedX >= RIGHT_EDGE_THRESHOLD
        ? 'right'
        : 'center';

  const alignY: 'top' | 'bottom' = clampedY <= TOP_EDGE_THRESHOLD ? 'bottom' : 'top';

  const translateX = alignX === 'left' ? '0%' : alignX === 'right' ? '-100%' : '-50%';
  const translateY = alignY === 'bottom' ? '8px' : 'calc(-100% - 8px)';

  const style: CSSProperties = {
    left: `${clampedX}%`,
    top: `${clampedY}%`,
    transform: `translate(${translateX}, ${translateY})`,
  };

  return (
    <div
      id={id}
      role="tooltip"
      data-testid={testId}
      data-align-x={alignX}
      data-align-y={alignY}
      style={style}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className={cn(
        'pointer-events-auto absolute z-30 w-max max-w-[min(16rem,calc(100vw-2rem))] whitespace-normal break-words rounded-nt-control border border-nt-rule-strong bg-nt-ink px-2.5 py-2 text-xs text-nt-surface shadow-nt-popover',
        className
      )}
    >
      {children}
    </div>
  );
}
