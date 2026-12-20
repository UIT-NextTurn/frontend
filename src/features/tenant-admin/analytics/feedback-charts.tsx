'use client';

import type { CsatTrendPoint } from '@/features/tenant-admin/analytics/analytics.schema';
import { formatCsat, formatPercent } from '@/features/tenant-admin/overview/overview-model';

const CHART_WIDTH = 720;
const CHART_HEIGHT = 220;
const PADDING_LEFT = 32;
const PADDING_RIGHT = 16;
const PADDING_TOP = 16;
const PADDING_BOTTOM = 34;

function clampPercentage(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(100, Math.max(0, value));
}

export interface CsatTrendChartProps {
  points: ReadonlyArray<CsatTrendPoint>;
  testId: string;
  ariaLabel: string;
  emptyMessage: string;
}

/**
 * SVG line chart of CSAT percentage over weekly (`YYYY-Www`) or monthly
 * (`YYYY-MM`) periods.
 */
export function CsatTrendChart({ points, testId, ariaLabel, emptyMessage }: CsatTrendChartProps) {
  if (points.length === 0) {
    return (
      <p data-testid={`${testId}-empty`} className="mt-4 text-sm text-nt-ink-muted">
        {emptyMessage}
      </p>
    );
  }

  const plotWidth = CHART_WIDTH - PADDING_LEFT - PADDING_RIGHT;
  const plotHeight = CHART_HEIGHT - PADDING_TOP - PADDING_BOTTOM;
  const baselineY = PADDING_TOP + plotHeight;
  const step = points.length > 1 ? plotWidth / (points.length - 1) : 0;
  const startX = points.length > 1 ? PADDING_LEFT : PADDING_LEFT + plotWidth / 2;

  const coordinates = points.map((point, index) => {
    const x = startX + index * step;
    const y = baselineY - (clampPercentage(point.csatPercentage) / 100) * plotHeight;
    return { point, x, y };
  });
  const polyline = coordinates.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

  return (
    <svg
      data-testid={testId}
      role="img"
      aria-label={ariaLabel}
      viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
      className="mt-4 h-56 w-full"
    >
      <line
        x1={PADDING_LEFT}
        y1={baselineY}
        x2={CHART_WIDTH - PADDING_RIGHT}
        y2={baselineY}
        className="stroke-nt-rule"
      />
      <line
        x1={PADDING_LEFT}
        y1={PADDING_TOP}
        x2={CHART_WIDTH - PADDING_RIGHT}
        y2={PADDING_TOP}
        className="stroke-nt-rule"
        strokeDasharray="4 4"
      />
      <polyline
        points={polyline}
        fill="none"
        strokeWidth={2}
        className="stroke-nt-brand"
        vectorEffect="non-scaling-stroke"
      />
      {coordinates.map(({ point, x, y }) => (
        <g key={`${point.periodLabel}-${point.periodStart}`} data-testid={`${testId}-point`}>
          <circle cx={x} cy={y} r={3} className="fill-nt-surface stroke-nt-brand" strokeWidth={1.5}>
            <title>
              {`${point.periodLabel}: CSAT ${formatPercent(point.csatPercentage)}, điểm TB ${formatCsat(point.averageRating)}/5, ${point.totalFeedbacks} đánh giá`}
            </title>
          </circle>
          <text
            x={x}
            y={CHART_HEIGHT - 10}
            textAnchor="middle"
            className="fill-nt-ink-muted text-[11px]"
          >
            {point.periodLabel}
          </text>
        </g>
      ))}
    </svg>
  );
}
