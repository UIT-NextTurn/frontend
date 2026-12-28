'use client';

import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useState,
} from 'react';
import { ResponsiveContainer } from 'recharts';

import { cn } from '@/lib/utils';

export const ADMIN_CHART_AXIS_TICK_STYLE = {
  fill: 'var(--nt-ink-muted)',
  fontSize: 11,
};

export const ADMIN_CHART_GRID_STROKE = 'var(--nt-well)';

export const ADMIN_X_AXIS_PROPS = {
  tick: ADMIN_CHART_AXIS_TICK_STYLE,
  axisLine: { stroke: 'var(--nt-rule)' },
  tickLine: false,
} as const;

export const ADMIN_Y_AXIS_PROPS = {
  tick: ADMIN_CHART_AXIS_TICK_STYLE,
  axisLine: false,
  tickLine: false,
} as const;

export const ADMIN_CHART_TOOLTIP_WRAPPER_STYLE: CSSProperties = {
  pointerEvents: 'auto',
  zIndex: 30,
  outline: 'none',
};

/**
 * Shared Recharts `<ResponsiveContainer>` wrapper inside `AccessibleChartFrame`.
 * Handles WCAG 2.2 SC 1.4.13 Escape dismissal and suppresses tooltips when the
 * accessible data table is expanded.
 */
export interface AdminChartCanvasProps {
  testId: string;
  ariaLabel: string;
  summaryId: string;
  isTableExpanded: boolean;
  className?: string;
  initialWidth?: number;
  initialHeight?: number;
  dataSeriesDays?: number;
  children: (tooltipActive: boolean | undefined) => ReactElement;
}

export function AdminChartCanvas({
  testId,
  ariaLabel,
  summaryId,
  isTableExpanded,
  className = 'h-56 w-full',
  initialWidth = 640,
  initialHeight = 224,
  dataSeriesDays,
  children,
}: AdminChartCanvasProps) {
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDismissed(true);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const restore = useCallback(() => {
    setDismissed((prev) => (prev ? false : prev));
  }, []);

  const handleKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      setDismissed(true);
      return;
    }
    setDismissed((prev) => (prev ? false : prev));
  }, []);

  const tooltipActive: boolean | undefined = isTableExpanded || dismissed ? false : undefined;

  return (
    <div
      data-testid={testId}
      role="img"
      aria-label={ariaLabel}
      aria-describedby={isTableExpanded ? undefined : summaryId}
      aria-hidden={isTableExpanded || undefined}
      data-series-days={dataSeriesDays}
      className={className}
      onMouseMove={restore}
      onFocus={restore}
      onKeyDown={handleKeyDown}
    >
      <ResponsiveContainer
        width="100%"
        height="100%"
        initialDimension={{ width: initialWidth, height: initialHeight }}
      >
        {children(tooltipActive)}
      </ResponsiveContainer>
    </div>
  );
}

export interface AdminChartTooltipCardProps {
  title: string;
  rows: ReadonlyArray<{ label: string; value: ReactNode }>;
  testId?: string;
  className?: string;
}

/** Shared dark-surface `role="tooltip"` card rendered inside Recharts `<Tooltip content={...} />`. */
export function AdminChartTooltipCard({
  title,
  rows,
  testId,
  className,
}: AdminChartTooltipCardProps) {
  return (
    <div
      role="tooltip"
      data-testid={testId}
      className={cn(
        'w-max max-w-[min(16rem,calc(100vw-2rem))] whitespace-normal break-words rounded-nt-control border border-nt-rule-strong bg-nt-ink px-2.5 py-2 text-xs text-nt-surface shadow-nt-popover',
        className
      )}
    >
      <p className="font-mono font-semibold text-nt-surface">{title}</p>
      <dl className="mt-1 space-y-0.5 text-xs">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-4">
            <dt className="text-nt-surface/80">{row.label}</dt>
            <dd className="font-tabular font-semibold text-nt-surface">{row.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export interface AdminChartLegendSwatch {
  key: string;
  label: string;
  kind: 'box' | 'line-circle' | 'line-square' | 'line-diamond';
  stroke: string;
  fill?: string;
  dashArray?: string;
  strokeWidth?: number;
}

/** Shared compact legend renderer replacing duplicated inline SVG legend blocks. */
export function AdminChartLegend({
  items,
  className,
}: {
  items: ReadonlyArray<AdminChartLegendSwatch>;
  className?: string;
}) {
  return (
    <ul
      className={cn(
        'flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-nt-ink-muted',
        className
      )}
    >
      {items.map((item) => (
        <li key={item.key} className="inline-flex items-center gap-1.5">
          {item.kind === 'box' ? (
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <rect
                x="0.5"
                y="0.5"
                width="11"
                height="11"
                rx="2"
                fill={item.fill ?? item.stroke}
                stroke={item.stroke}
                strokeWidth="1"
              />
            </svg>
          ) : (
            <svg width="24" height="12" viewBox="0 0 24 12" aria-hidden="true">
              <line
                x1="1"
                y1="6"
                x2="23"
                y2="6"
                stroke={item.stroke}
                strokeWidth={item.strokeWidth ?? 2}
                strokeDasharray={item.dashArray}
              />
              {item.kind === 'line-circle' && (
                <circle
                  cx="12"
                  cy="6"
                  r="3"
                  fill="var(--nt-platform-surface)"
                  stroke={item.stroke}
                  strokeWidth="1.75"
                />
              )}
              {item.kind === 'line-square' && (
                <rect
                  x="9"
                  y="3"
                  width="6"
                  height="6"
                  fill="var(--nt-platform-surface)"
                  stroke={item.stroke}
                  strokeWidth="1.5"
                />
              )}
              {item.kind === 'line-diamond' && (
                <polygon
                  points="12,2.5 15.5,6 12,9.5 8.5,6"
                  fill="var(--nt-platform-surface)"
                  stroke={item.stroke}
                  strokeWidth="1.5"
                />
              )}
            </svg>
          )}
          <span>{item.label}</span>
        </li>
      ))}
    </ul>
  );
}
