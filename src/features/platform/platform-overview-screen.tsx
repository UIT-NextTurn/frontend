'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Pause, Play, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { parseAsInteger, useQueryState } from 'nuqs';
import { useEffect, useMemo, useRef, useState } from 'react';

import { AccessibleChartFrame } from '@/components/ui/accessible-chart-frame';
import { Button } from '@/components/ui/button';
import { ChartTooltip, useChartTooltip } from '@/components/ui/chart-tooltip';
import { useLiveAnnouncer } from '@/components/ui/live-announcer';
import { QueryErrorBanner } from '@/components/ui/query-error-banner';
import { notifyPortalSessionExpired } from '@/features/auth/portal-session-guard';
import {
  OVERVIEW_RANGE_OPTIONS,
  OVERVIEW_REFRESH_INTERVAL_SECONDS,
  buildTenantStatusDonutSlices,
  fillPlatformTrafficSeries,
  type FilledTicketSeriesPoint,
  type OverviewRangeDays,
  type PlatformOverviewData,
} from '@/features/platform/overview-telemetry';
import { cn } from '@/lib/utils';

function normalizeDays(value: number | null): OverviewRangeDays {
  if (value === 30 || value === 90) {
    return value;
  }
  return 7;
}

function buildSeriesCoordinates(
  points: readonly FilledTicketSeriesPoint[],
  accessor: (point: FilledTicketSeriesPoint) => number,
  maxValue: number,
  width: number,
  height: number,
  padding: number
): Array<{ point: FilledTicketSeriesPoint; x: number; y: number; value: number }> {
  if (points.length === 0) {
    return [];
  }
  const innerWidth = width - padding * 2;
  const innerHeight = height - padding * 2;
  const safeMax = Math.max(1, maxValue);

  return points.map((point, index) => {
    const value = accessor(point);
    const x =
      points.length === 1
        ? padding + innerWidth / 2
        : padding + (index / (points.length - 1)) * innerWidth;
    const y = padding + innerHeight - (value / safeMax) * innerHeight;
    return { point, x, y, value };
  });
}

function toPolylinePoints(coords: ReadonlyArray<{ x: number; y: number }>): string {
  return coords.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
}

function formatSharePercentage(count: number, total: number): string {
  if (total <= 0) {
    return '0%';
  }
  const raw = (count / total) * 100;
  const formatted = Number.isInteger(raw) ? String(raw) : raw.toFixed(1).replace(/\.0$/, '');
  return `${formatted}%`;
}

const DONUT_STROKE_CLASSES: Record<
  'ACTIVE' | 'PENDING_APPROVAL' | 'SUSPENDED' | 'REJECTED',
  string
> = {
  ACTIVE: 'stroke-nt-brand',
  PENDING_APPROVAL: 'stroke-nt-amber-ink',
  SUSPENDED: 'stroke-nt-crimson-ink',
  REJECTED: 'stroke-nt-ink-subtle',
};

const DONUT_DOT_CLASSES: Record<'ACTIVE' | 'PENDING_APPROVAL' | 'SUSPENDED' | 'REJECTED', string> =
  {
    ACTIVE: 'bg-nt-brand',
    PENDING_APPROVAL: 'bg-nt-amber-ink',
    SUSPENDED: 'bg-nt-crimson-ink',
    REJECTED: 'bg-nt-ink-subtle',
  };

async function fetchPlatformOverview(
  targetDays: OverviewRangeDays,
  signal?: AbortSignal
): Promise<PlatformOverviewData> {
  let response: Response;
  try {
    response = await fetch(`/api/admin/overview?days=${targetDays}`, {
      method: 'GET',
      cache: 'no-store',
      signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw error;
    }
    throw new Error('Không thể kết nối đến nền tảng tổng quan.');
  }

  let payload: {
    success?: boolean;
    data?: PlatformOverviewData;
    message?: string;
  };
  try {
    payload = (await response.json()) as {
      success?: boolean;
      data?: PlatformOverviewData;
      message?: string;
    };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw error;
    }
    throw new Error('Không thể tải dữ liệu tổng quan nền tảng. Vui lòng thử lại.');
  }

  if (response.status === 401) {
    notifyPortalSessionExpired();
  }

  if (!response.ok || !payload.data) {
    throw new Error(
      payload.message ?? 'Không thể tải dữ liệu tổng quan nền tảng. Vui lòng thử lại.'
    );
  }

  return payload.data;
}

/**
 * Platform Overview dashboard (`/admin`).
 * Uses `useQuery(['platform', 'overview', days])` so mutations on
 * `/admin/tenants` invalidate the cache and range switches cancel superseded
 * requests automatically. Uses a 60-second visible-tab refetch
 * (`Làm mới sau <N>s`, paused when hidden) and manual `Làm mới` — zero
 * platform SSE subscriptions (ISS-009 §7).
 */
export function PlatformOverviewScreen() {
  const [rawDays, setRawDays] = useQueryState(
    'days',
    parseAsInteger.withDefault(7).withOptions({
      history: 'replace',
      shallow: true,
      clearOnDefault: true,
    })
  );

  const days = normalizeDays(rawDays);

  const { announce } = useLiveAnnouncer();
  const [isAutoRefreshPaused, setIsAutoRefreshPaused] = useState(false);
  const [secondsRemaining, setSecondsRemaining] = useState(OVERVIEW_REFRESH_INTERVAL_SECONDS);
  const secondsRef = useRef(OVERVIEW_REFRESH_INTERVAL_SECONDS);
  const lineTooltip = useChartTooltip<FilledTicketSeriesPoint>();
  const donutTooltip = useChartTooltip<{
    status: 'ACTIVE' | 'PENDING_APPROVAL' | 'SUSPENDED' | 'REJECTED';
    label: string;
    count: number;
    shareLabel: string;
  }>();

  const {
    data: overview = null,
    isFetching,
    error,
    refetch,
  } = useQuery<PlatformOverviewData, Error>({
    queryKey: ['platform', 'overview', days],
    queryFn: ({ signal }) => fetchPlatformOverview(days, signal),
    retry: false,
  });

  const errorMessage = error ? error.message : null;

  // 60-second visible-tab countdown and auto-refresh (pauses when tab is hidden or user pauses).
  useEffect(() => {
    if (isAutoRefreshPaused) {
      return;
    }

    const tick = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        return;
      }

      if (secondsRef.current <= 1) {
        secondsRef.current = OVERVIEW_REFRESH_INTERVAL_SECONDS;
        setSecondsRemaining(OVERVIEW_REFRESH_INTERVAL_SECONDS);
        void refetch();
      } else {
        secondsRef.current -= 1;
        setSecondsRemaining(secondsRef.current);
      }
    }, 1_000);

    return () => window.clearInterval(tick);
  }, [isAutoRefreshPaused, refetch]);

  const handleToggleAutoRefresh = () => {
    const nextPaused = !isAutoRefreshPaused;
    setIsAutoRefreshPaused(nextPaused);
    announce(
      nextPaused
        ? 'Đã tạm dừng tự động làm mới dữ liệu tổng quan.'
        : `Đã tiếp tục tự động làm mới dữ liệu tổng quan sau ${secondsRef.current} giây.`,
      'polite'
    );
  };

  const handleManualRefresh = () => {
    secondsRef.current = OVERVIEW_REFRESH_INTERVAL_SECONDS;
    setSecondsRemaining(OVERVIEW_REFRESH_INTERVAL_SECONDS);
    void refetch();
  };

  const handleSelectDays = (option: OverviewRangeDays) => {
    if (option === days) {
      return;
    }
    lineTooltip.close();
    secondsRef.current = OVERVIEW_REFRESH_INTERVAL_SECONDS;
    setSecondsRemaining(OVERVIEW_REFRESH_INTERVAL_SECONDS);
    void setRawDays(option);
  };

  const filledSeries = useMemo(() => {
    if (!overview) {
      return [];
    }
    return fillPlatformTrafficSeries(overview.trafficSeries ?? [], overview.generatedAt, days);
  }, [overview, days]);

  const donutSlices = useMemo(() => {
    if (!overview) {
      return [];
    }
    return buildTenantStatusDonutSlices(overview);
  }, [overview]);

  const maxTicketValue = useMemo(() => {
    let max = 1;
    for (const point of filledSeries) {
      max = Math.max(max, point.ticketsIssued, point.ticketsCompleted, point.ticketsNoShow);
    }
    return max;
  }, [filledSeries]);

  const issuedCoords = useMemo(
    () =>
      buildSeriesCoordinates(filledSeries, (p) => p.ticketsIssued, maxTicketValue, 640, 220, 24),
    [filledSeries, maxTicketValue]
  );

  const completedCoords = useMemo(
    () =>
      buildSeriesCoordinates(filledSeries, (p) => p.ticketsCompleted, maxTicketValue, 640, 220, 24),
    [filledSeries, maxTicketValue]
  );

  const noShowCoords = useMemo(
    () =>
      buildSeriesCoordinates(filledSeries, (p) => p.ticketsNoShow, maxTicketValue, 640, 220, 24),
    [filledSeries, maxTicketValue]
  );

  const trafficChartSummary = useMemo(() => {
    if (filledSeries.length === 0) {
      return `Chưa có dữ liệu lưu lượng phiếu thứ tự trong ${days} ngày.`;
    }
    const totalIssued = filledSeries.reduce((sum, p) => sum + p.ticketsIssued, 0);
    const totalCompleted = filledSeries.reduce((sum, p) => sum + p.ticketsCompleted, 0);
    const totalNoShow = filledSeries.reduce((sum, p) => sum + p.ticketsNoShow, 0);
    return `Lưu lượng ${days} ngày từ ${filledSeries[0].reportDate} đến ${filledSeries[filledSeries.length - 1].reportDate}: tổng ${totalIssued} phiếu phát hành, ${totalCompleted} hoàn thành và ${totalNoShow} vắng mặt.`;
  }, [filledSeries, days]);

  const trafficTableRows = useMemo(
    () =>
      filledSeries.map((point) => ({
        key: point.reportDate,
        cells: [point.reportDate, point.ticketsIssued, point.ticketsCompleted, point.ticketsNoShow],
      })),
    [filledSeries]
  );

  const totalDonutCount = useMemo(
    () => donutSlices.reduce((sum, slice) => sum + slice.count, 0),
    [donutSlices]
  );

  const donutSegments = useMemo(() => {
    const radius = 52;
    const circumference = 2 * Math.PI * radius;
    const safeTotal = Math.max(1, totalDonutCount);
    const segments: Array<
      (typeof donutSlices)[number] & {
        dashArray: string;
        dashOffset: number;
        xPercent: number;
        yPercent: number;
        shareLabel: string;
      }
    > = [];
    let runningOffset = 0;

    for (const slice of donutSlices) {
      const length = (slice.count / safeTotal) * circumference;
      const startFraction = runningOffset / circumference;
      const sliceFraction = length / circumference;
      const midAngle = -Math.PI / 2 + (startFraction + sliceFraction / 2) * 2 * Math.PI;
      const centroidX = 70 + radius * Math.cos(midAngle);
      const centroidY = 70 + radius * Math.sin(midAngle);

      segments.push({
        ...slice,
        dashArray: `${length} ${Math.max(0, circumference - length)}`,
        dashOffset: -runningOffset,
        xPercent: (centroidX / 140) * 100,
        yPercent: (centroidY / 140) * 100,
        shareLabel: formatSharePercentage(slice.count, totalDonutCount),
      });
      runningOffset += length;
    }

    return segments;
  }, [donutSlices, totalDonutCount]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header + Range Switcher + 60s Refresh Countdown */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-nt-ink">Tổng quan nền tảng</h1>
          <p className="text-sm text-nt-ink-muted">
            Theo dõi trạng thái cơ sở, lưu lượng phiếu thứ tự và tài khoản khách hàng toàn nền tảng.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="Khoảng thời gian biểu đồ"
            className="inline-flex rounded-nt-control border border-nt-rule bg-nt-platform-surface p-0.5"
          >
            {OVERVIEW_RANGE_OPTIONS.map((option) => (
              <Button
                key={option}
                type="button"
                variant={days === option ? 'platform' : 'ghost'}
                size="sm"
                aria-pressed={days === option}
                onClick={() => handleSelectDays(option)}
                className={cn(
                  'rounded-nt-instrument text-xs',
                  days === option ? '' : 'text-nt-ink-muted hover:text-nt-ink'
                )}
              >
                {option} ngày
              </Button>
            ))}
          </div>

          <span
            data-refresh-countdown="true"
            className="font-mono font-tabular rounded-nt-control border border-nt-rule bg-nt-platform-surface px-3 py-1.5 text-xs font-medium text-nt-ink-muted"
          >
            Làm mới sau {secondsRemaining}s
          </span>

          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-pressed={isAutoRefreshPaused}
            aria-label={
              isAutoRefreshPaused ? 'Tiếp tục tự động làm mới' : 'Tạm dừng tự động làm mới'
            }
            onClick={handleToggleAutoRefresh}
            className="gap-1.5 bg-nt-platform-surface text-xs"
          >
            {isAutoRefreshPaused ? (
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{isAutoRefreshPaused ? 'Tiếp tục' : 'Tạm dừng'}</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleManualRefresh}
            disabled={isFetching}
            className="gap-1.5 bg-nt-platform-surface text-xs"
          >
            <RefreshCw
              className={cn('h-3.5 w-3.5', isFetching && 'animate-spin')}
              aria-hidden="true"
            />
            <span>Làm mới</span>
          </Button>
        </div>
      </div>

      {errorMessage ? (
        <QueryErrorBanner
          message={errorMessage}
          onRetry={handleManualRefresh}
          isRetrying={isFetching}
        />
      ) : null}

      {/* Unified KPI Strip */}
      <section
        aria-label="Chỉ số tổng quan"
        className="grid grid-cols-2 divide-x divide-nt-rule rounded-nt-pane border border-nt-rule bg-nt-platform-surface lg:grid-cols-4"
      >
        <div className="p-5">
          <p className="text-xs font-semibold text-nt-ink-muted">Cơ sở đang hoạt động</p>
          <p className="font-tabular mt-2 text-2xl font-bold text-nt-ink">
            {overview ? overview.activeTenants : '—'}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-semibold text-nt-ink-muted">Chờ phê duyệt</p>
          <p className="font-tabular mt-2 text-2xl font-bold text-nt-amber-ink">
            {overview ? overview.pendingApprovalTenants : '—'}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-semibold text-nt-ink-muted">Phiếu thứ tự phát hành hôm nay</p>
          <p className="font-tabular mt-2 text-2xl font-bold text-nt-platform-accent">
            {overview ? overview.totalPlatformTicketsToday : '—'}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-semibold text-nt-ink-muted">Tài khoản khách hàng</p>
          <p className="font-tabular mt-2 text-2xl font-bold text-nt-ink">
            {overview ? overview.totalActiveUsers : '—'}
          </p>
        </div>
      </section>

      {/* Main Telemetry Grid: 3-Series Ticket Chart + Tenant Status Donut */}
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <section className="rounded-nt-pane border border-nt-rule bg-nt-platform-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-nt-ink">
                Lưu lượng phiếu thứ tự ({days} ngày)
              </h2>
              <p className="text-xs text-nt-ink-muted">
                Số phiếu thứ tự phát hành, hoàn thành và vắng mặt theo từng ngày.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-nt-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <svg width="24" height="12" viewBox="0 0 24 12" aria-hidden="true">
                  <line
                    x1="1"
                    y1="6"
                    x2="23"
                    y2="6"
                    className="stroke-nt-platform-accent"
                    strokeWidth="2.5"
                  />
                  <circle
                    cx="12"
                    cy="6"
                    r="3"
                    className="fill-nt-platform-surface stroke-nt-platform-accent"
                    strokeWidth="1.75"
                  />
                </svg>
                Phát hành
              </span>
              <span className="inline-flex items-center gap-1.5">
                <svg width="24" height="12" viewBox="0 0 24 12" aria-hidden="true">
                  <line
                    x1="1"
                    y1="6"
                    x2="23"
                    y2="6"
                    className="stroke-nt-brand"
                    strokeWidth="2"
                    strokeDasharray="6 4"
                  />
                  <rect
                    x="9"
                    y="3"
                    width="6"
                    height="6"
                    className="fill-nt-platform-surface stroke-nt-brand"
                    strokeWidth="1.5"
                  />
                </svg>
                Hoàn thành
              </span>
              <span className="inline-flex items-center gap-1.5">
                <svg width="24" height="12" viewBox="0 0 24 12" aria-hidden="true">
                  <line
                    x1="1"
                    y1="6"
                    x2="23"
                    y2="6"
                    className="stroke-nt-crimson-ink"
                    strokeWidth="2"
                    strokeDasharray="2 3"
                  />
                  <polygon
                    points="12,2.5 15.5,6 12,9.5 8.5,6"
                    className="fill-nt-platform-surface stroke-nt-crimson-ink"
                    strokeWidth="1.5"
                  />
                </svg>
                Vắng mặt
              </span>
            </div>
          </div>

          <div className="mt-4">
            <AccessibleChartFrame
              title={`Biểu đồ lưu lượng phiếu thứ tự ${days} ngày`}
              summary={trafficChartSummary}
              columns={[
                { key: 'date', label: 'Ngày' },
                { key: 'issued', label: 'Phát hành', align: 'right' },
                { key: 'completed', label: 'Hoàn thành', align: 'right' },
                { key: 'noShow', label: 'Vắng mặt', align: 'right' },
              ]}
              rows={trafficTableRows}
              emptyMessage={`Chưa có dữ liệu lưu lượng phiếu thứ tự ${days} ngày.`}
            >
              {({ isTableExpanded, summaryId }) => (
                <>
                  <div className="relative">
                    <svg
                      viewBox="0 0 640 220"
                      role="img"
                      aria-label={`Biểu đồ lưu lượng phiếu thứ tự ${days} ngày`}
                      aria-describedby={isTableExpanded ? undefined : summaryId}
                      aria-hidden={isTableExpanded || undefined}
                      data-series-days={filledSeries.length}
                      className="h-56 w-full"
                    >
                      <line
                        x1="24"
                        y1="196"
                        x2="616"
                        y2="196"
                        className="stroke-nt-rule"
                        strokeWidth="1"
                      />
                      <line
                        x1="24"
                        y1="110"
                        x2="616"
                        y2="110"
                        className="stroke-nt-well"
                        strokeWidth="1"
                      />
                      <line
                        x1="24"
                        y1="24"
                        x2="616"
                        y2="24"
                        className="stroke-nt-well"
                        strokeWidth="1"
                      />

                      {filledSeries.length > 0 ? (
                        <>
                          {issuedCoords.map(({ point, x }) =>
                            lineTooltip.activeItem?.id === point.reportDate ? (
                              <line
                                key={`guide-${point.reportDate}`}
                                x1={x}
                                y1="24"
                                x2={x}
                                y2="196"
                                className="stroke-nt-rule-strong"
                                strokeWidth="1"
                                strokeDasharray="3 3"
                                aria-hidden="true"
                              />
                            ) : null
                          )}

                          <polyline
                            data-series-line="issued"
                            fill="none"
                            className="stroke-nt-platform-accent"
                            strokeWidth="2.5"
                            points={toPolylinePoints(issuedCoords)}
                          />
                          <polyline
                            data-series-line="completed"
                            fill="none"
                            className="stroke-nt-brand"
                            strokeWidth="2"
                            strokeDasharray="6 4"
                            points={toPolylinePoints(completedCoords)}
                          />
                          <polyline
                            data-series-line="no-show"
                            fill="none"
                            className="stroke-nt-crimson-ink"
                            strokeWidth="2"
                            strokeDasharray="2 3"
                            points={toPolylinePoints(noShowCoords)}
                          />

                          {issuedCoords.map(({ point, x, y }) => (
                            <circle
                              key={`issued-${point.reportDate}`}
                              data-series-marker="issued"
                              cx={x}
                              cy={y}
                              r="3"
                              className="fill-nt-platform-surface stroke-nt-platform-accent"
                              strokeWidth="1.75"
                            />
                          ))}

                          {completedCoords.map(({ point, x, y }) => (
                            <rect
                              key={`completed-${point.reportDate}`}
                              data-series-marker="completed"
                              x={x - 3}
                              y={y - 3}
                              width="6"
                              height="6"
                              className="fill-nt-platform-surface stroke-nt-brand"
                              strokeWidth="1.5"
                            />
                          ))}

                          {noShowCoords.map(({ point, x, y }) => (
                            <polygon
                              key={`no-show-${point.reportDate}`}
                              data-series-marker="no-show"
                              points={`${x.toFixed(1)},${(y - 3.5).toFixed(1)} ${(x + 3.5).toFixed(1)},${y.toFixed(1)} ${x.toFixed(1)},${(y + 3.5).toFixed(1)} ${(x - 3.5).toFixed(1)},${y.toFixed(1)}`}
                              className="fill-nt-platform-surface stroke-nt-crimson-ink"
                              strokeWidth="1.5"
                            />
                          ))}

                          {filledSeries.map((point, index) => {
                            const issuedCoord = issuedCoords[index];
                            const completedCoord = completedCoords[index];
                            const noShowCoord = noShowCoords[index];
                            if (!issuedCoord || !completedCoord || !noShowCoord) {
                              return null;
                            }
                            const x = issuedCoord.x;
                            const topY = Math.min(issuedCoord.y, completedCoord.y, noShowCoord.y);
                            const step =
                              filledSeries.length === 1 ? 592 : 592 / (filledSeries.length - 1);
                            const colX = filledSeries.length === 1 ? 24 : Math.max(0, x - step / 2);
                            const colWidth =
                              filledSeries.length === 1 ? 592 : Math.min(640 - colX, step);

                            return (
                              <rect
                                key={`hit-${point.reportDate}`}
                                data-series-hit-target={point.reportDate}
                                x={colX}
                                y={16}
                                width={colWidth}
                                height={188}
                                fill="transparent"
                                role="graphics-symbol"
                                aria-label={`Ngày ${point.reportDate}: Phát hành ${point.ticketsIssued}, Hoàn thành ${point.ticketsCompleted}, Vắng mặt ${point.ticketsNoShow}`}
                                className="cursor-pointer outline-none focus-visible:stroke-nt-focus-ring focus-visible:stroke-2"
                                {...lineTooltip.getTriggerProps(
                                  {
                                    id: point.reportDate,
                                    data: point,
                                    xPercent: (x / 640) * 100,
                                    yPercent: (topY / 220) * 100,
                                  },
                                  { disabled: isTableExpanded }
                                )}
                              />
                            );
                          })}
                        </>
                      ) : null}
                    </svg>

                    <ChartTooltip {...lineTooltip.tooltipProps} testId="traffic-chart-tooltip">
                      {lineTooltip.activeItem ? (
                        <div className="space-y-1">
                          <p className="font-mono font-semibold text-nt-surface">
                            {lineTooltip.activeItem.data.reportDate}
                          </p>
                          <dl className="space-y-0.5 text-xs">
                            <div className="flex items-center justify-between gap-4">
                              <dt className="text-nt-surface/80">Phát hành</dt>
                              <dd className="font-tabular font-semibold">
                                {lineTooltip.activeItem.data.ticketsIssued}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between gap-4">
                              <dt className="text-nt-surface/80">Hoàn thành</dt>
                              <dd className="font-tabular font-semibold">
                                {lineTooltip.activeItem.data.ticketsCompleted}
                              </dd>
                            </div>
                            <div className="flex items-center justify-between gap-4">
                              <dt className="text-nt-surface/80">Vắng mặt</dt>
                              <dd className="font-tabular font-semibold">
                                {lineTooltip.activeItem.data.ticketsNoShow}
                              </dd>
                            </div>
                          </dl>
                        </div>
                      ) : null}
                    </ChartTooltip>
                  </div>
                  {filledSeries.length > 0 ? (
                    <div className="flex items-center justify-between px-6 font-mono text-xs text-nt-ink-subtle">
                      <span>{filledSeries[0]?.reportDate}</span>
                      <span>{filledSeries[filledSeries.length - 1]?.reportDate}</span>
                    </div>
                  ) : null}
                </>
              )}
            </AccessibleChartFrame>
          </div>
        </section>

        {/* Tenant Status Donut */}
        <section className="rounded-nt-pane border border-nt-rule bg-nt-platform-surface p-5">
          <h2 className="text-base font-semibold text-nt-ink">Phân bố trạng thái cơ sở</h2>
          <p className="text-xs text-nt-ink-muted">
            Tổng số cơ sở trên nền tảng: {overview ? overview.totalTenants : '—'}
          </p>

          <div className="my-4 flex justify-center">
            <div className="relative h-36 w-36">
              <svg
                viewBox="0 0 140 140"
                className="h-36 w-36"
                role="img"
                aria-label="Biểu đồ trạng thái cơ sở"
              >
                <circle
                  cx="70"
                  cy="70"
                  r="52"
                  fill="none"
                  strokeWidth="16"
                  className="stroke-nt-well"
                />
                {donutSegments.map((segment) => (
                  <circle
                    key={segment.status}
                    data-donut-slice={segment.status}
                    cx="70"
                    cy="70"
                    r="52"
                    fill="none"
                    strokeWidth="16"
                    strokeDasharray={segment.dashArray}
                    strokeDashoffset={segment.dashOffset}
                    transform="rotate(-90 70 70)"
                    role="graphics-symbol"
                    aria-label={`${segment.label}: ${segment.count} cơ sở (${segment.shareLabel})`}
                    className={cn(
                      DONUT_STROKE_CLASSES[segment.status],
                      segment.count > 0 && 'cursor-pointer outline-none focus-visible:opacity-80'
                    )}
                    {...donutTooltip.getTriggerProps(
                      {
                        id: segment.status,
                        data: {
                          status: segment.status,
                          label: segment.label,
                          count: segment.count,
                          shareLabel: segment.shareLabel,
                        },
                        xPercent: segment.xPercent,
                        yPercent: segment.yPercent,
                      },
                      { disabled: segment.count === 0 }
                    )}
                  />
                ))}
                <text x="70" y="74" textAnchor="middle" className="fill-nt-ink text-lg font-bold">
                  {overview ? overview.totalTenants : '—'}
                </text>
              </svg>

              <ChartTooltip {...donutTooltip.tooltipProps} testId="donut-chart-tooltip">
                {donutTooltip.activeItem ? (
                  <div className="space-y-0.5">
                    <p className="font-semibold text-nt-surface">
                      {donutTooltip.activeItem.data.label}
                    </p>
                    <p className="font-tabular text-nt-surface/90">
                      {donutTooltip.activeItem.data.count} cơ sở (
                      {donutTooltip.activeItem.data.shareLabel})
                    </p>
                  </div>
                ) : null}
              </ChartTooltip>
            </div>
          </div>

          <ul className="space-y-2 text-sm" data-donut-legend="true">
            {donutSlices.map((slice) => (
              <li
                key={slice.status}
                data-legend-status={slice.status}
                className="flex items-center justify-between"
              >
                <span className="flex items-center gap-2 text-nt-ink-muted">
                  <span
                    className={cn('h-2.5 w-2.5 rounded-full', DONUT_DOT_CLASSES[slice.status])}
                  />
                  <span>{slice.label}</span>
                </span>
                <span className="font-tabular font-semibold text-nt-ink">{slice.count}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Quick Action Links */}
      <div className="grid gap-4 sm:grid-cols-2">
        <Link
          href="/admin/tenants?status=PENDING_APPROVAL"
          className="flex items-center justify-between rounded-nt-pane border border-nt-rule-strong bg-nt-platform-surface p-4 transition-colors hover:border-nt-platform-accent"
        >
          <div>
            <p className="text-sm font-semibold text-nt-ink">Duyệt hồ sơ cơ sở chờ phê duyệt</p>
            <p className="text-xs text-nt-ink-muted">
              Xem danh sách hồ sơ đăng ký mới và áp dụng hạn ngạch chuẩn.
            </p>
          </div>
          <ArrowRight className="h-4 w-4 shrink-0 text-nt-platform-accent" aria-hidden="true" />
        </Link>

        <Link
          href="/admin/quotas"
          className="flex items-center justify-between rounded-nt-pane border border-nt-rule-strong bg-nt-platform-surface p-4 transition-colors hover:border-nt-platform-accent"
        >
          <div>
            <p className="text-sm font-semibold text-nt-ink">Giám sát hạn ngạch toàn nền tảng</p>
            <p className="text-xs text-nt-ink-muted">
              Kiểm tra các cơ sở chạm ngưỡng phiếu thứ tự trong ngày hoặc nhân sự.
            </p>
          </div>
          <ArrowRight className="h-4 w-4 shrink-0 text-nt-platform-accent" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
