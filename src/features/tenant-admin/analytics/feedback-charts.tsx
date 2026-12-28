'use client';

import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts';

import { AccessibleChartFrame } from '@/components/ui/accessible-chart-frame';
import {
  ADMIN_CHART_GRID_STROKE,
  ADMIN_CHART_TOOLTIP_WRAPPER_STYLE,
  ADMIN_X_AXIS_PROPS,
  ADMIN_Y_AXIS_PROPS,
  AdminChartCanvas,
  AdminChartTooltipCard,
} from '@/features/shared/admin-chart-primitives';
import type { CsatTrendPoint } from '@/features/tenant-admin/analytics/analytics.schema';
import { formatCsat, formatPercent } from '@/features/tenant-admin/overview/overview-model';
import { clampPercentage } from '@/features/tenant-admin/shared/tenant-admin-helpers';

interface CsatChartDatum extends CsatTrendPoint {
  clampedCsat: number;
}

function renderCsatTooltip({ active, payload }: TooltipContentProps) {
  const point = active ? (payload?.[0]?.payload as CsatChartDatum | undefined) : undefined;
  if (!point) return null;
  return (
    <AdminChartTooltipCard
      testId="csat-trend-tooltip"
      title={point.periodLabel}
      rows={[
        { label: 'CSAT', value: formatPercent(point.csatPercentage) },
        { label: 'Điểm TB', value: `${formatCsat(point.averageRating)}/5` },
        { label: 'Số đánh giá', value: point.totalFeedbacks },
      ]}
    />
  );
}

export interface CsatTrendChartProps {
  points: ReadonlyArray<CsatTrendPoint>;
  testId: string;
  ariaLabel: string;
  emptyMessage: string;
}

/** Recharts line chart of Customer Feedback CSAT percentage over weekly or monthly periods. */
export function CsatTrendChart({ points, testId, ariaLabel, emptyMessage }: CsatTrendChartProps) {
  if (points.length === 0) {
    return (
      <p data-testid={`${testId}-empty`} className="mt-4 text-sm text-nt-ink-muted">
        {emptyMessage}
      </p>
    );
  }

  const chartData: CsatChartDatum[] = points.map((p) => ({
    ...p,
    clampedCsat: clampPercentage(p.csatPercentage),
  }));
  const firstPoint = points[0];
  const latestPoint = points[points.length - 1];
  const summary = `Gồm ${points.length} kỳ từ ${firstPoint.periodLabel} đến ${latestPoint.periodLabel}; kỳ gần nhất đạt CSAT ${formatPercent(latestPoint.csatPercentage)}, điểm trung bình ${formatCsat(latestPoint.averageRating)}/5 (${latestPoint.totalFeedbacks} đánh giá).`;

  return (
    <AccessibleChartFrame
      title={ariaLabel}
      summary={summary}
      columns={[
        { key: 'period', label: 'Kỳ' },
        { key: 'csat', label: 'CSAT', align: 'right' },
        { key: 'rating', label: 'Điểm TB', align: 'right' },
        { key: 'feedbacks', label: 'Số đánh giá', align: 'right' },
      ]}
      rows={points.map((p) => ({
        key: `${p.periodLabel}-${p.periodStart}`,
        cells: [
          `${p.periodLabel} (${p.periodStart})`,
          formatPercent(p.csatPercentage),
          `${formatCsat(p.averageRating)}/5`,
          p.totalFeedbacks,
        ],
      }))}
      emptyMessage={emptyMessage}
      className="mt-4"
    >
      {({ isTableExpanded, summaryId }) => (
        <AdminChartCanvas
          testId={testId}
          ariaLabel={ariaLabel}
          summaryId={summaryId}
          isTableExpanded={isTableExpanded}
        >
          {(tooltipActive) => (
            <LineChart
              data={chartData}
              accessibilityLayer={!isTableExpanded}
              margin={{ top: 12, right: 16, left: 0, bottom: 4 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke={ADMIN_CHART_GRID_STROKE}
              />
              <XAxis dataKey="periodLabel" {...ADMIN_X_AXIS_PROPS} />
              <YAxis
                domain={[0, 100]}
                ticks={[0, 25, 50, 75, 100]}
                width={44}
                tickFormatter={(value: number) => `${value}%`}
                {...ADMIN_Y_AXIS_PROPS}
              />
              <ReferenceLine y={100} stroke="var(--nt-rule)" strokeDasharray="4 4" />
              <Tooltip
                active={tooltipActive}
                wrapperStyle={ADMIN_CHART_TOOLTIP_WRAPPER_STYLE}
                content={renderCsatTooltip}
              />
              <Line
                type="monotone"
                dataKey="clampedCsat"
                name="CSAT"
                stroke="var(--nt-brand)"
                strokeWidth={2}
                isAnimationActive={false}
                dot={(dotProps) => {
                  const { cx, cy, payload, index } = dotProps;
                  if (typeof cx !== 'number' || typeof cy !== 'number') {
                    return <g key={`csat-empty-${index}`} />;
                  }
                  const datum = payload as CsatChartDatum | undefined;
                  return (
                    <circle
                      key={datum ? `${datum.periodLabel}-${datum.periodStart}` : `csat-${index}`}
                      data-testid={`${testId}-point`}
                      cx={cx}
                      cy={cy}
                      r={3}
                      fill="var(--nt-surface)"
                      stroke="var(--nt-brand)"
                      strokeWidth={1.5}
                    />
                  );
                }}
              />
            </LineChart>
          )}
        </AdminChartCanvas>
      )}
    </AccessibleChartFrame>
  );
}
