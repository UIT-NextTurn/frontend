'use client';

import { useId } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  Tooltip,
  XAxis,
  YAxis,
  type BarShapeProps,
  type TooltipContentProps,
} from 'recharts';

import { AccessibleChartFrame } from '@/components/ui/accessible-chart-frame';
import {
  ADMIN_CHART_GRID_STROKE,
  ADMIN_CHART_TOOLTIP_WRAPPER_STYLE,
  ADMIN_X_AXIS_PROPS,
  ADMIN_Y_AXIS_PROPS,
  AdminChartCanvas,
  AdminChartLegend,
  AdminChartTooltipCard,
} from '@/features/shared/admin-chart-primitives';
import type { HourlyTrafficPoint } from '@/features/tenant-admin/analytics/analytics.schema';
import type { HourlyServeTrendPoint } from '@/features/tenant-admin/overview/overview.schema';

const hourLabel = (hour: number) => `${String(hour).padStart(2, '0')}:00`;
const shortHourLabel = (hour: number) => String(hour).padStart(2, '0');

interface TrafficChartDatum extends HourlyTrafficPoint {
  hourTick: string;
  otherTickets: number;
}

interface ServeChartDatum extends HourlyServeTrendPoint {
  hourTick: string;
}

function SegmentBarShape({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  fill,
  stroke,
  segment,
  barClassName,
}: BarShapeProps & { segment: string; barClassName?: string }) {
  if (height <= 0 || width <= 0) {
    return null;
  }
  return (
    <rect
      data-segment={segment}
      x={x}
      y={y}
      width={width}
      height={height}
      fill={fill}
      stroke={stroke}
      strokeWidth={0.75}
      className={barClassName}
    />
  );
}

function renderTrafficTooltip({ active, payload }: TooltipContentProps) {
  const point = active ? (payload?.[0]?.payload as TrafficChartDatum | undefined) : undefined;
  if (!point) return null;
  return (
    <AdminChartTooltipCard
      testId="hourly-traffic-tooltip"
      title={hourLabel(point.hourSlot)}
      rows={[
        { label: 'Tổng vé', value: point.totalTickets },
        { label: 'Hoàn thành', value: point.completedTickets },
        { label: 'Vắng mặt', value: point.noShowTickets },
        { label: 'Khác', value: point.otherTickets },
        { label: 'Chờ TB', value: `${point.avgWaitMinutes} phút` },
      ]}
    />
  );
}

function renderServeTooltip({ active, payload }: TooltipContentProps) {
  const point = active ? (payload?.[0]?.payload as ServeChartDatum | undefined) : undefined;
  if (!point) return null;
  return (
    <AdminChartTooltipCard
      testId="hourly-serve-tooltip"
      title={hourLabel(point.hourSlot)}
      rows={[
        { label: 'Vé hoàn thành', value: point.completedCount },
        { label: 'Phục vụ TB', value: `${point.avgServeMinutes} phút` },
        { label: 'Chờ TB', value: `${point.avgWaitMinutes} phút` },
      ]}
    />
  );
}

function renderAvgWaitTooltip({ active, payload }: TooltipContentProps) {
  const point = active ? (payload?.[0]?.payload as TrafficChartDatum | undefined) : undefined;
  if (!point) return null;
  return (
    <AdminChartTooltipCard
      testId="avg-wait-tooltip"
      title={hourLabel(point.hourSlot)}
      rows={[{ label: 'Chờ TB', value: `${point.avgWaitMinutes} phút` }]}
    />
  );
}

export interface HourlyTrafficChartProps {
  points: ReadonlyArray<HourlyTrafficPoint>;
}

/** Zero-filled hourly stacked bar chart across hours 0..23. */
export function HourlyTrafficChart({ points }: HourlyTrafficChartProps) {
  const safeId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const noShowPatternId = `hourly-traffic-noshow-${safeId}`;
  const otherPatternId = `hourly-traffic-other-${safeId}`;

  const chartData: TrafficChartDatum[] = points.map((point) => ({
    ...point,
    hourTick: shortHourLabel(point.hourSlot),
    otherTickets: Math.max(0, point.totalTickets - point.completedTickets - point.noShowTickets),
  }));

  const totalTickets = points.reduce((sum, p) => sum + p.totalTickets, 0);
  const totalCompleted = points.reduce((sum, p) => sum + p.completedTickets, 0);
  const totalNoShow = points.reduce((sum, p) => sum + p.noShowTickets, 0);
  const peakPoint = points.reduce<HourlyTrafficPoint | null>(
    (best, p) => (best === null || p.totalTickets > best.totalTickets ? p : best),
    null
  );
  const summary =
    points.length === 0
      ? 'Chưa có dữ liệu lưu lượng vé theo giờ.'
      : `Tổng ${totalTickets} vé (${totalCompleted} hoàn thành, ${totalNoShow} vắng mặt) trên ${points.length} khung giờ; cao điểm lúc ${hourLabel(peakPoint!.hourSlot)} với ${peakPoint!.totalTickets} vé.`;

  return (
    <AccessibleChartFrame
      title="Biểu đồ cột chồng lưu lượng vé theo giờ"
      summary={summary}
      columns={[
        { key: 'hour', label: 'Giờ' },
        { key: 'total', label: 'Tổng vé', align: 'right' },
        { key: 'completed', label: 'Hoàn thành', align: 'right' },
        { key: 'noShow', label: 'Vắng mặt', align: 'right' },
        { key: 'other', label: 'Khác', align: 'right' },
        { key: 'avgWait', label: 'Chờ TB (phút)', align: 'right' },
      ]}
      rows={chartData.map((p) => ({
        key: `traffic-hour-${p.hourSlot}`,
        cells: [
          hourLabel(p.hourSlot),
          p.totalTickets,
          p.completedTickets,
          p.noShowTickets,
          p.otherTickets,
          p.avgWaitMinutes,
        ],
      }))}
      emptyMessage="Chưa có dữ liệu lưu lượng vé theo giờ."
    >
      {({ isTableExpanded, summaryId }) => (
        <div className="space-y-2">
          <AdminChartCanvas
            testId="hourly-stacked-bar"
            ariaLabel="Biểu đồ cột chồng lưu lượng vé theo giờ"
            summaryId={summaryId}
            isTableExpanded={isTableExpanded}
          >
            {(tooltipActive) => (
              <BarChart
                data={chartData}
                accessibilityLayer={!isTableExpanded}
                margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
              >
                <defs>
                  <pattern
                    id={noShowPatternId}
                    patternUnits="userSpaceOnUse"
                    width="6"
                    height="6"
                    patternTransform="rotate(45)"
                  >
                    <rect width="6" height="6" fill="var(--nt-crimson-ink)" />
                    <line
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="6"
                      stroke="var(--nt-surface)"
                      strokeWidth="2.2"
                    />
                  </pattern>
                  <pattern id={otherPatternId} patternUnits="userSpaceOnUse" width="6" height="6">
                    <rect width="6" height="6" fill="var(--nt-ink-subtle)" />
                    <circle cx="3" cy="3" r="1.2" fill="var(--nt-surface)" />
                  </pattern>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke={ADMIN_CHART_GRID_STROKE}
                />
                <XAxis dataKey="hourTick" interval={2} {...ADMIN_X_AXIS_PROPS} />
                <YAxis allowDecimals={false} width={36} {...ADMIN_Y_AXIS_PROPS} />
                <Tooltip
                  active={tooltipActive}
                  wrapperStyle={ADMIN_CHART_TOOLTIP_WRAPPER_STYLE}
                  content={renderTrafficTooltip}
                />
                <Bar
                  stackId="traffic"
                  dataKey="completedTickets"
                  name="Hoàn thành"
                  fill="var(--nt-brand)"
                  stroke="var(--nt-brand)"
                  isAnimationActive={false}
                  shape={(props: BarShapeProps) => (
                    <SegmentBarShape {...props} segment="completed" />
                  )}
                />
                <Bar
                  stackId="traffic"
                  dataKey="noShowTickets"
                  name="Vắng mặt"
                  fill={`url(#${noShowPatternId})`}
                  stroke="var(--nt-crimson-ink)"
                  isAnimationActive={false}
                  shape={(props: BarShapeProps) => <SegmentBarShape {...props} segment="no-show" />}
                />
                <Bar
                  stackId="traffic"
                  dataKey="otherTickets"
                  name="Khác"
                  fill={`url(#${otherPatternId})`}
                  stroke="var(--nt-ink-subtle)"
                  isAnimationActive={false}
                  shape={(props: BarShapeProps) => <SegmentBarShape {...props} segment="other" />}
                />
              </BarChart>
            )}
          </AdminChartCanvas>
          <AdminChartLegend
            items={[
              { key: 'completed', label: 'Hoàn thành', kind: 'box', stroke: 'var(--nt-brand)' },
              {
                key: 'no-show',
                label: 'Vắng mặt',
                kind: 'box',
                stroke: 'var(--nt-crimson-ink)',
                fill: `url(#${noShowPatternId})`,
              },
              {
                key: 'other',
                label: 'Khác',
                kind: 'box',
                stroke: 'var(--nt-ink-subtle)',
                fill: `url(#${otherPatternId})`,
              },
            ]}
          />
        </div>
      )}
    </AccessibleChartFrame>
  );
}

export interface HourlyServeTrendChartProps {
  points: ReadonlyArray<HourlyServeTrendPoint>;
}

/** Zero-filled 0..23 hourly serve trend chart: completed bars and average serve minutes line. */
export function HourlyServeTrendChart({ points }: HourlyServeTrendChartProps) {
  const chartData: ServeChartDatum[] = points.map((p) => ({
    ...p,
    hourTick: shortHourLabel(p.hourSlot),
  }));
  const totalCompleted = points.reduce((sum, p) => sum + p.completedCount, 0);
  const peakPoint = points.reduce<HourlyServeTrendPoint | null>(
    (best, p) => (best === null || p.completedCount > best.completedCount ? p : best),
    null
  );
  const summary =
    points.length === 0
      ? 'Chưa có dữ liệu xu hướng phục vụ theo giờ.'
      : `Tổng ${totalCompleted} vé hoàn thành trên ${points.length} khung giờ; cao điểm lúc ${hourLabel(peakPoint!.hourSlot)} (${peakPoint!.completedCount} vé, phục vụ trung bình ${peakPoint!.avgServeMinutes} phút).`;

  return (
    <AccessibleChartFrame
      title="Biểu đồ xu hướng phục vụ theo giờ"
      summary={summary}
      columns={[
        { key: 'hour', label: 'Giờ' },
        { key: 'completed', label: 'Vé hoàn thành', align: 'right' },
        { key: 'avgServe', label: 'Phục vụ TB (phút)', align: 'right' },
        { key: 'avgWait', label: 'Chờ TB (phút)', align: 'right' },
      ]}
      rows={points.map((p) => ({
        key: `serve-hour-${p.hourSlot}`,
        cells: [hourLabel(p.hourSlot), p.completedCount, p.avgServeMinutes, p.avgWaitMinutes],
      }))}
      emptyMessage="Chưa có dữ liệu xu hướng phục vụ theo giờ."
    >
      {({ isTableExpanded, summaryId }) => (
        <AdminChartCanvas
          testId="hourly-serve-chart"
          ariaLabel="Biểu đồ xu hướng phục vụ theo giờ"
          summaryId={summaryId}
          isTableExpanded={isTableExpanded}
        >
          {(tooltipActive) => (
            <ComposedChart
              data={chartData}
              accessibilityLayer={!isTableExpanded}
              margin={{ top: 8, right: 8, left: 0, bottom: 4 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke={ADMIN_CHART_GRID_STROKE}
              />
              <XAxis dataKey="hourTick" interval={2} {...ADMIN_X_AXIS_PROPS} />
              <YAxis yAxisId="tickets" allowDecimals={false} width={36} {...ADMIN_Y_AXIS_PROPS} />
              <YAxis
                yAxisId="minutes"
                orientation="right"
                width={40}
                tickFormatter={(value: number) => `${value}p`}
                {...ADMIN_Y_AXIS_PROPS}
              />
              <Tooltip
                active={tooltipActive}
                wrapperStyle={ADMIN_CHART_TOOLTIP_WRAPPER_STYLE}
                content={renderServeTooltip}
              />
              <Bar
                yAxisId="tickets"
                dataKey="completedCount"
                name="Vé hoàn thành"
                fill="var(--nt-rule-strong)"
                stroke="var(--nt-ink-muted)"
                isAnimationActive={false}
                shape={(props: BarShapeProps) => (
                  <SegmentBarShape
                    {...props}
                    segment="completed-count"
                    barClassName="fill-nt-rule-strong stroke-nt-ink-muted"
                  />
                )}
              />
              <Line
                yAxisId="minutes"
                type="monotone"
                dataKey="avgServeMinutes"
                name="Phục vụ TB"
                stroke="var(--nt-brand)"
                strokeWidth={2}
                isAnimationActive={false}
                dot={(dotProps) => {
                  const { cx, cy, payload, index } = dotProps;
                  if (typeof cx !== 'number' || typeof cy !== 'number') {
                    return <g key={`serve-empty-${index}`} />;
                  }
                  const hourSlot = (payload as ServeChartDatum | undefined)?.hourSlot ?? index;
                  return (
                    <circle
                      key={`serve-point-${hourSlot}`}
                      data-testid="hourly-serve-avg-point"
                      data-hour-slot={hourSlot}
                      cx={cx}
                      cy={cy}
                      r={2.5}
                      fill="var(--nt-surface)"
                      stroke="var(--nt-brand)"
                      strokeWidth={1.5}
                    />
                  );
                }}
              />
            </ComposedChart>
          )}
        </AdminChartCanvas>
      )}
    </AccessibleChartFrame>
  );
}

export interface AvgWaitChartProps {
  points: ReadonlyArray<HourlyTrafficPoint>;
}

/** Recharts line chart of average wait minutes by hour across 0..23 buckets. */
export function AvgWaitChart({ points }: AvgWaitChartProps) {
  const chartData: TrafficChartDatum[] = points.map((p) => ({
    ...p,
    hourTick: shortHourLabel(p.hourSlot),
    otherTickets: Math.max(0, p.totalTickets - p.completedTickets - p.noShowTickets),
  }));
  const peakWaitPoint = points.reduce<HourlyTrafficPoint | null>(
    (best, p) => (best === null || p.avgWaitMinutes > best.avgWaitMinutes ? p : best),
    null
  );
  const summary =
    points.length === 0
      ? 'Chưa có dữ liệu thời gian chờ trung bình theo giờ.'
      : `Thời gian chờ trung bình theo giờ trên ${points.length} khung giờ; cao nhất lúc ${hourLabel(peakWaitPoint!.hourSlot)} với ${peakWaitPoint!.avgWaitMinutes} phút.`;

  return (
    <AccessibleChartFrame
      title="Biểu đồ thời gian chờ trung bình theo giờ"
      summary={summary}
      columns={[
        { key: 'hour', label: 'Giờ' },
        { key: 'avgWait', label: 'Thời gian chờ TB (phút)', align: 'right' },
      ]}
      rows={points.map((p) => ({
        key: `wait-hour-${p.hourSlot}`,
        cells: [hourLabel(p.hourSlot), p.avgWaitMinutes],
      }))}
      emptyMessage="Chưa có dữ liệu thời gian chờ trung bình theo giờ."
    >
      {({ isTableExpanded, summaryId }) => (
        <AdminChartCanvas
          testId="avg-wait-chart"
          ariaLabel="Biểu đồ thời gian chờ trung bình theo giờ"
          summaryId={summaryId}
          isTableExpanded={isTableExpanded}
        >
          {(tooltipActive) => (
            <LineChart
              data={chartData}
              accessibilityLayer={!isTableExpanded}
              margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke={ADMIN_CHART_GRID_STROKE}
              />
              <XAxis dataKey="hourTick" interval={2} {...ADMIN_X_AXIS_PROPS} />
              <YAxis
                width={40}
                tickFormatter={(value: number) => `${value}p`}
                {...ADMIN_Y_AXIS_PROPS}
              />
              <Tooltip
                active={tooltipActive}
                wrapperStyle={ADMIN_CHART_TOOLTIP_WRAPPER_STYLE}
                content={renderAvgWaitTooltip}
              />
              <Line
                type="monotone"
                dataKey="avgWaitMinutes"
                name="Chờ TB"
                stroke="var(--nt-brand)"
                strokeWidth={2}
                isAnimationActive={false}
                dot={(dotProps) => {
                  const { cx, cy, payload, index } = dotProps;
                  if (typeof cx !== 'number' || typeof cy !== 'number') {
                    return <g key={`wait-empty-${index}`} />;
                  }
                  const hourSlot = (payload as TrafficChartDatum | undefined)?.hourSlot ?? index;
                  return (
                    <circle
                      key={`wait-point-${hourSlot}`}
                      data-testid="avg-wait-point"
                      data-hour-slot={hourSlot}
                      cx={cx}
                      cy={cy}
                      r={2.5}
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
