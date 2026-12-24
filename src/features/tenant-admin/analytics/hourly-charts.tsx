'use client';

import { useId } from 'react';

import { AccessibleChartFrame } from '@/components/ui/accessible-chart-frame';
import type { HourlyTrafficPoint } from '@/features/tenant-admin/analytics/analytics.schema';
import type { HourlyServeTrendPoint } from '@/features/tenant-admin/overview/overview.schema';

const CHART_WIDTH = 960;
const CHART_HEIGHT = 220;
const PADDING_LEFT = 32;
const PADDING_RIGHT = 12;
const PADDING_TOP = 12;
const PADDING_BOTTOM = 28;

function hourLabel(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`;
}

function sanitizeSvgId(rawId: string): string {
  return rawId.replace(/[^a-zA-Z0-9_-]/g, '');
}

export interface HourlyTrafficChartProps {
  points: ReadonlyArray<HourlyTrafficPoint>;
}

/**
 * Zero-filled hourly stacked bar chart for total, completed, no-show, and
 * remaining ticket states across hours 0..23.
 */
export function HourlyTrafficChart({ points }: HourlyTrafficChartProps) {
  const safeId = sanitizeSvgId(useId());
  const noShowPatternId = `hourly-traffic-noshow-${safeId}`;
  const otherPatternId = `hourly-traffic-other-${safeId}`;

  const plotWidth = CHART_WIDTH - PADDING_LEFT - PADDING_RIGHT;
  const plotHeight = CHART_HEIGHT - PADDING_TOP - PADDING_BOTTOM;
  const maxTotal = Math.max(
    1,
    ...points.map((point) =>
      Math.max(point.totalTickets, point.completedTickets + point.noShowTickets)
    )
  );
  const slotWidth = plotWidth / 24;
  const barWidth = Math.max(4, slotWidth - 5);
  const toY = (value: number) => PADDING_TOP + plotHeight - (value / maxTotal) * plotHeight;

  const totalTickets = points.reduce((sum, point) => sum + point.totalTickets, 0);
  const totalCompleted = points.reduce((sum, point) => sum + point.completedTickets, 0);
  const totalNoShow = points.reduce((sum, point) => sum + point.noShowTickets, 0);
  const peakPoint = points.reduce<HourlyTrafficPoint | null>(
    (best, point) => (best === null || point.totalTickets > best.totalTickets ? point : best),
    null
  );

  const summary =
    points.length === 0
      ? 'Chưa có dữ liệu lưu lượng vé theo giờ.'
      : `Tổng ${totalTickets} vé (${totalCompleted} hoàn thành, ${totalNoShow} vắng mặt) trên ${points.length} khung giờ; cao điểm lúc ${hourLabel(peakPoint!.hourSlot)} với ${peakPoint!.totalTickets} vé.`;

  const tableRows = points.map((point) => {
    const otherCount = Math.max(
      0,
      point.totalTickets - point.completedTickets - point.noShowTickets
    );
    return {
      key: `traffic-hour-${point.hourSlot}`,
      cells: [
        hourLabel(point.hourSlot),
        point.totalTickets,
        point.completedTickets,
        point.noShowTickets,
        otherCount,
        point.avgWaitMinutes,
      ],
    };
  });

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
      rows={tableRows}
      emptyMessage="Chưa có dữ liệu lưu lượng vé theo giờ."
    >
      {({ isTableExpanded, summaryId }) => (
        <svg
          data-testid="hourly-stacked-bar"
          role="img"
          aria-label="Biểu đồ cột chồng lưu lượng vé theo giờ"
          aria-describedby={isTableExpanded ? undefined : summaryId}
          aria-hidden={isTableExpanded || undefined}
          viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
          className="h-56 w-full"
        >
          <defs>
            <pattern
              id={noShowPatternId}
              patternUnits="userSpaceOnUse"
              width="6"
              height="6"
              patternTransform="rotate(45)"
            >
              <rect width="6" height="6" className="fill-nt-crimson-ink" />
              <line x1="0" y1="0" x2="0" y2="6" className="stroke-nt-surface" strokeWidth="2.2" />
            </pattern>
            <pattern id={otherPatternId} patternUnits="userSpaceOnUse" width="6" height="6">
              <rect width="6" height="6" className="fill-nt-ink-subtle" />
              <circle cx="3" cy="3" r="1.2" className="fill-nt-surface" />
            </pattern>
          </defs>
          <line
            x1={PADDING_LEFT}
            y1={PADDING_TOP + plotHeight}
            x2={CHART_WIDTH - PADDING_RIGHT}
            y2={PADDING_TOP + plotHeight}
            className="stroke-nt-rule"
          />
          {points.map((point) => {
            const x = PADDING_LEFT + point.hourSlot * slotWidth + (slotWidth - barWidth) / 2;
            const completedHeight = (point.completedTickets / maxTotal) * plotHeight;
            const noShowHeight = (point.noShowTickets / maxTotal) * plotHeight;
            const otherCount = Math.max(
              0,
              point.totalTickets - point.completedTickets - point.noShowTickets
            );
            const otherHeight = (otherCount / maxTotal) * plotHeight;
            const completedY = toY(point.completedTickets);
            const noShowY = toY(point.completedTickets + point.noShowTickets);
            const otherY = toY(point.completedTickets + point.noShowTickets + otherCount);

            return (
              <g
                key={point.hourSlot}
                data-testid="hourly-bar-group"
                data-hour-slot={point.hourSlot}
              >
                <title>
                  {`${hourLabel(point.hourSlot)}: ${point.totalTickets} vé (${point.completedTickets} hoàn thành, ${point.noShowTickets} vắng mặt, ${point.avgWaitMinutes} phút chờ)`}
                </title>
                {completedHeight > 0 && (
                  <rect
                    data-segment="completed"
                    x={x}
                    y={completedY}
                    width={barWidth}
                    height={completedHeight}
                    strokeWidth={0.75}
                    className="fill-nt-brand stroke-nt-brand"
                  />
                )}
                {noShowHeight > 0 && (
                  <rect
                    data-segment="no-show"
                    x={x}
                    y={noShowY}
                    width={barWidth}
                    height={noShowHeight}
                    fill={`url(#${noShowPatternId})`}
                    strokeWidth={0.75}
                    className="stroke-nt-crimson-ink"
                  />
                )}
                {otherHeight > 0 && (
                  <rect
                    data-segment="other"
                    x={x}
                    y={otherY}
                    width={barWidth}
                    height={otherHeight}
                    fill={`url(#${otherPatternId})`}
                    strokeWidth={0.75}
                    className="stroke-nt-ink-subtle"
                  />
                )}
              </g>
            );
          })}
          {points
            .filter((point) => point.hourSlot % 3 === 0)
            .map((point) => (
              <text
                key={`label-${point.hourSlot}`}
                x={PADDING_LEFT + point.hourSlot * slotWidth + slotWidth / 2}
                y={CHART_HEIGHT - 8}
                textAnchor="middle"
                className="fill-nt-ink-muted text-[10px]"
              >
                {String(point.hourSlot).padStart(2, '0')}
              </text>
            ))}
        </svg>
      )}
    </AccessibleChartFrame>
  );
}

export interface HourlyServeTrendChartProps {
  points: ReadonlyArray<HourlyServeTrendPoint>;
}

/**
 * Zero-filled 0..23 hourly serve trend chart: bars for completed tickets and a
 * line for average serve minutes.
 */
export function HourlyServeTrendChart({ points }: HourlyServeTrendChartProps) {
  const plotWidth = CHART_WIDTH - PADDING_LEFT - PADDING_RIGHT;
  const plotHeight = CHART_HEIGHT - PADDING_TOP - PADDING_BOTTOM;
  const maxCompleted = Math.max(1, ...points.map((point) => point.completedCount));
  const maxServe = Math.max(1, ...points.map((point) => point.avgServeMinutes));
  const slotWidth = plotWidth / 24;
  const barWidth = Math.max(4, slotWidth - 5);
  const baselineY = PADDING_TOP + plotHeight;

  const lineCoordinates = points.map((point) => {
    const x = PADDING_LEFT + point.hourSlot * slotWidth + slotWidth / 2;
    const y = baselineY - (point.avgServeMinutes / maxServe) * plotHeight;
    return { point, x, y };
  });
  const polyline = lineCoordinates.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

  const totalCompleted = points.reduce((sum, point) => sum + point.completedCount, 0);
  const peakPoint = points.reduce<HourlyServeTrendPoint | null>(
    (best, point) => (best === null || point.completedCount > best.completedCount ? point : best),
    null
  );

  const summary =
    points.length === 0
      ? 'Chưa có dữ liệu xu hướng phục vụ theo giờ.'
      : `Tổng ${totalCompleted} vé hoàn thành trên ${points.length} khung giờ; cao điểm lúc ${hourLabel(peakPoint!.hourSlot)} (${peakPoint!.completedCount} vé, phục vụ trung bình ${peakPoint!.avgServeMinutes} phút).`;

  const tableRows = points.map((point) => ({
    key: `serve-hour-${point.hourSlot}`,
    cells: [
      hourLabel(point.hourSlot),
      point.completedCount,
      point.avgServeMinutes,
      point.avgWaitMinutes,
    ],
  }));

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
      rows={tableRows}
      emptyMessage="Chưa có dữ liệu xu hướng phục vụ theo giờ."
    >
      {({ isTableExpanded, summaryId }) => (
        <svg
          data-testid="hourly-serve-chart"
          role="img"
          aria-label="Biểu đồ xu hướng phục vụ theo giờ"
          aria-describedby={isTableExpanded ? undefined : summaryId}
          aria-hidden={isTableExpanded || undefined}
          viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
          className="h-56 w-full"
        >
          <line
            x1={PADDING_LEFT}
            y1={baselineY}
            x2={CHART_WIDTH - PADDING_RIGHT}
            y2={baselineY}
            className="stroke-nt-rule"
          />
          {points.map((point) => {
            const x = PADDING_LEFT + point.hourSlot * slotWidth + (slotWidth - barWidth) / 2;
            const barHeight = (point.completedCount / maxCompleted) * plotHeight;
            return (
              <g
                key={point.hourSlot}
                data-testid="hourly-serve-bar-group"
                data-hour-slot={point.hourSlot}
              >
                <title>
                  {`${hourLabel(point.hourSlot)}: ${point.completedCount} vé hoàn thành, phục vụ TB ${point.avgServeMinutes} phút, chờ TB ${point.avgWaitMinutes} phút`}
                </title>
                {barHeight > 0 && (
                  <rect
                    data-segment="completed-count"
                    x={x}
                    y={baselineY - barHeight}
                    width={barWidth}
                    height={barHeight}
                    strokeWidth={0.75}
                    className="fill-nt-rule-strong stroke-nt-ink-muted"
                  />
                )}
              </g>
            );
          })}
          <polyline
            data-testid="hourly-serve-avg-line"
            points={polyline}
            fill="none"
            strokeWidth={2}
            className="stroke-nt-brand"
            vectorEffect="non-scaling-stroke"
          />
          {lineCoordinates.map(({ point, x, y }) => (
            <circle
              key={`serve-point-${point.hourSlot}`}
              data-testid="hourly-serve-avg-point"
              data-hour-slot={point.hourSlot}
              cx={x}
              cy={y}
              r={2.5}
              className="fill-nt-surface stroke-nt-brand"
              strokeWidth={1.5}
            >
              <title>{`${hourLabel(point.hourSlot)}: ${point.avgServeMinutes} phút`}</title>
            </circle>
          ))}
          {points
            .filter((point) => point.hourSlot % 3 === 0)
            .map((point) => (
              <text
                key={`serve-label-${point.hourSlot}`}
                x={PADDING_LEFT + point.hourSlot * slotWidth + slotWidth / 2}
                y={CHART_HEIGHT - 8}
                textAnchor="middle"
                className="fill-nt-ink-muted text-[10px]"
              >
                {String(point.hourSlot).padStart(2, '0')}
              </text>
            ))}
        </svg>
      )}
    </AccessibleChartFrame>
  );
}

export interface AvgWaitChartProps {
  points: ReadonlyArray<HourlyTrafficPoint>;
}

/**
 * SVG line chart of average wait minutes by hour using the same zero-filled 0..23 buckets.
 */
export function AvgWaitChart({ points }: AvgWaitChartProps) {
  const plotWidth = CHART_WIDTH - PADDING_LEFT - PADDING_RIGHT;
  const plotHeight = CHART_HEIGHT - PADDING_TOP - PADDING_BOTTOM;
  const maxWait = Math.max(1, ...points.map((point) => point.avgWaitMinutes));
  const step = points.length > 1 ? plotWidth / (points.length - 1) : 0;

  const coordinates = points.map((point, index) => {
    const x = PADDING_LEFT + index * step;
    const y = PADDING_TOP + plotHeight - (point.avgWaitMinutes / maxWait) * plotHeight;
    return { point, x, y };
  });
  const polyline = coordinates.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

  const peakWaitPoint = points.reduce<HourlyTrafficPoint | null>(
    (best, point) => (best === null || point.avgWaitMinutes > best.avgWaitMinutes ? point : best),
    null
  );

  const summary =
    points.length === 0
      ? 'Chưa có dữ liệu thời gian chờ trung bình theo giờ.'
      : `Thời gian chờ trung bình theo giờ trên ${points.length} khung giờ; cao nhất lúc ${hourLabel(peakWaitPoint!.hourSlot)} với ${peakWaitPoint!.avgWaitMinutes} phút.`;

  const tableRows = points.map((point) => ({
    key: `wait-hour-${point.hourSlot}`,
    cells: [hourLabel(point.hourSlot), point.avgWaitMinutes],
  }));

  return (
    <AccessibleChartFrame
      title="Biểu đồ thời gian chờ trung bình theo giờ"
      summary={summary}
      columns={[
        { key: 'hour', label: 'Giờ' },
        { key: 'avgWait', label: 'Thời gian chờ TB (phút)', align: 'right' },
      ]}
      rows={tableRows}
      emptyMessage="Chưa có dữ liệu thời gian chờ trung bình theo giờ."
    >
      {({ isTableExpanded, summaryId }) => (
        <svg
          data-testid="avg-wait-chart"
          role="img"
          aria-label="Biểu đồ thời gian chờ trung bình theo giờ"
          aria-describedby={isTableExpanded ? undefined : summaryId}
          aria-hidden={isTableExpanded || undefined}
          viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
          className="h-56 w-full"
        >
          <line
            x1={PADDING_LEFT}
            y1={PADDING_TOP + plotHeight}
            x2={CHART_WIDTH - PADDING_RIGHT}
            y2={PADDING_TOP + plotHeight}
            className="stroke-nt-rule"
          />
          <polyline
            points={polyline}
            fill="none"
            strokeWidth={2}
            className="stroke-nt-brand"
            vectorEffect="non-scaling-stroke"
          />
          {coordinates.map(({ point, x, y }) => (
            <circle
              key={point.hourSlot}
              data-testid="avg-wait-point"
              data-hour-slot={point.hourSlot}
              cx={x}
              cy={y}
              r={2.5}
              className="fill-nt-surface stroke-nt-brand"
              strokeWidth={1.5}
            >
              <title>{`${hourLabel(point.hourSlot)}: ${point.avgWaitMinutes} phút`}</title>
            </circle>
          ))}
          {coordinates
            .filter(({ point }) => point.hourSlot % 3 === 0)
            .map(({ point, x }) => (
              <text
                key={`wait-label-${point.hourSlot}`}
                x={x}
                y={CHART_HEIGHT - 8}
                textAnchor="middle"
                className="fill-nt-ink-muted text-[10px]"
              >
                {String(point.hourSlot).padStart(2, '0')}
              </text>
            ))}
        </svg>
      )}
    </AccessibleChartFrame>
  );
}
