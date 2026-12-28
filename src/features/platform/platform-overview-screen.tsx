'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Pause, Play, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { parseAsInteger, useQueryState } from 'nuqs';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts';

import { AccessibleChartFrame } from '@/components/ui/accessible-chart-frame';
import { Button } from '@/components/ui/button';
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
  type TenantStatusDonutSlice,
} from '@/features/platform/overview-telemetry';
import {
  ADMIN_CHART_GRID_STROKE,
  ADMIN_CHART_TOOLTIP_WRAPPER_STYLE,
  ADMIN_X_AXIS_PROPS,
  ADMIN_Y_AXIS_PROPS,
  AdminChartCanvas,
  AdminChartLegend,
  AdminChartTooltipCard,
} from '@/features/shared/admin-chart-primitives';
import { cn } from '@/lib/utils';

function normalizeDays(value: number | null): OverviewRangeDays {
  if (value === 30 || value === 90) {
    return value;
  }
  return 7;
}

function formatSharePercentage(count: number, total: number): string {
  if (total <= 0) {
    return '0%';
  }
  const raw = (count / total) * 100;
  const formatted = Number.isInteger(raw) ? String(raw) : raw.toFixed(1).replace(/\.0$/, '');
  return `${formatted}%`;
}

const DONUT_FILL_TOKENS: Record<'ACTIVE' | 'PENDING_APPROVAL' | 'SUSPENDED' | 'REJECTED', string> =
  {
    ACTIVE: 'var(--nt-brand)',
    PENDING_APPROVAL: 'var(--nt-amber-ink)',
    SUSPENDED: 'var(--nt-crimson-ink)',
    REJECTED: 'var(--nt-ink-subtle)',
  };

const DONUT_DOT_CLASSES: Record<'ACTIVE' | 'PENDING_APPROVAL' | 'SUSPENDED' | 'REJECTED', string> =
  {
    ACTIVE: 'bg-nt-brand',
    PENDING_APPROVAL: 'bg-nt-amber-ink',
    SUSPENDED: 'bg-nt-crimson-ink',
    REJECTED: 'bg-nt-ink-subtle',
  };

const TRAFFIC_SERIES_LEGEND = [
  {
    key: 'issued',
    label: 'Phát hành',
    kind: 'line-circle' as const,
    stroke: 'var(--nt-platform-accent)',
    strokeWidth: 2.5,
  },
  {
    key: 'completed',
    label: 'Hoàn thành',
    kind: 'line-square' as const,
    stroke: 'var(--nt-brand)',
    dashArray: '6 4',
    strokeWidth: 2,
  },
  {
    key: 'no-show',
    label: 'Vắng mặt',
    kind: 'line-diamond' as const,
    stroke: 'var(--nt-crimson-ink)',
    dashArray: '2 3',
    strokeWidth: 2,
  },
];

interface DonutChartDatum extends TenantStatusDonutSlice {
  shareLabel: string;
}

function renderPlatformTrafficTooltip({ active, payload }: TooltipContentProps) {
  const point = active ? (payload?.[0]?.payload as FilledTicketSeriesPoint | undefined) : undefined;
  if (!point) return null;
  return (
    <AdminChartTooltipCard
      testId="traffic-chart-tooltip"
      title={point.reportDate}
      rows={[
        { label: 'Phát hành', value: point.ticketsIssued },
        { label: 'Hoàn thành', value: point.ticketsCompleted },
        { label: 'Vắng mặt', value: point.ticketsNoShow },
      ]}
    />
  );
}

function renderDonutTooltip({ active, payload }: TooltipContentProps) {
  const slice = active ? (payload?.[0]?.payload as DonutChartDatum | undefined) : undefined;
  if (!slice?.status) return null;
  return (
    <AdminChartTooltipCard
      testId="donut-chart-tooltip"
      title={slice.label}
      rows={[{ label: 'Số cơ sở', value: `${slice.count} cơ sở (${slice.shareLabel})` }]}
    />
  );
}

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

  const donutData = useMemo<DonutChartDatum[]>(
    () =>
      donutSlices.map((slice) => ({
        ...slice,
        shareLabel: formatSharePercentage(slice.count, totalDonutCount),
      })),
    [donutSlices, totalDonutCount]
  );

  const donutChartSummary = useMemo(() => {
    if (donutData.length === 0) {
      return 'Chưa có dữ liệu phân bố trạng thái cơ sở.';
    }
    const parts = donutData.map((slice) => `${slice.label} ${slice.count} (${slice.shareLabel})`);
    return `Tổng ${totalDonutCount} cơ sở: ${parts.join(', ')}.`;
  }, [donutData, totalDonutCount]);

  const donutTableRows = useMemo(
    () =>
      donutData.map((slice) => ({
        key: slice.status,
        cells: [slice.label, slice.count, slice.shareLabel],
      })),
    [donutData]
  );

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
            <AdminChartLegend items={TRAFFIC_SERIES_LEGEND} className="font-medium" />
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
                <AdminChartCanvas
                  testId="platform-traffic-chart"
                  ariaLabel={`Biểu đồ lưu lượng phiếu thứ tự ${days} ngày`}
                  summaryId={summaryId}
                  isTableExpanded={isTableExpanded}
                  dataSeriesDays={filledSeries.length}
                >
                  {(tooltipActive) => (
                    <LineChart
                      data={filledSeries}
                      accessibilityLayer={!isTableExpanded}
                      margin={{ top: 8, right: 16, left: 0, bottom: 4 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke={ADMIN_CHART_GRID_STROKE}
                      />
                      <XAxis dataKey="reportDate" minTickGap={24} {...ADMIN_X_AXIS_PROPS} />
                      <YAxis allowDecimals={false} width={40} {...ADMIN_Y_AXIS_PROPS} />
                      <Tooltip
                        active={tooltipActive}
                        wrapperStyle={ADMIN_CHART_TOOLTIP_WRAPPER_STYLE}
                        content={renderPlatformTrafficTooltip}
                      />
                      <Line
                        type="linear"
                        dataKey="ticketsIssued"
                        name="Phát hành"
                        stroke="var(--nt-platform-accent)"
                        strokeWidth={2.5}
                        isAnimationActive={false}
                        dot={({ cx, cy, index }) =>
                          typeof cx === 'number' && typeof cy === 'number' ? (
                            <circle
                              key={`issued-${index}`}
                              data-series-marker="issued"
                              cx={cx}
                              cy={cy}
                              r={3}
                              fill="var(--nt-platform-surface)"
                              stroke="var(--nt-platform-accent)"
                              strokeWidth={1.75}
                            />
                          ) : (
                            <g key={`issued-empty-${index}`} />
                          )
                        }
                      />
                      <Line
                        type="linear"
                        dataKey="ticketsCompleted"
                        name="Hoàn thành"
                        stroke="var(--nt-brand)"
                        strokeWidth={2}
                        strokeDasharray="6 4"
                        isAnimationActive={false}
                        dot={({ cx, cy, index }) =>
                          typeof cx === 'number' && typeof cy === 'number' ? (
                            <rect
                              key={`completed-${index}`}
                              data-series-marker="completed"
                              x={cx - 3}
                              y={cy - 3}
                              width={6}
                              height={6}
                              fill="var(--nt-platform-surface)"
                              stroke="var(--nt-brand)"
                              strokeWidth={1.5}
                            />
                          ) : (
                            <g key={`completed-empty-${index}`} />
                          )
                        }
                      />
                      <Line
                        type="linear"
                        dataKey="ticketsNoShow"
                        name="Vắng mặt"
                        stroke="var(--nt-crimson-ink)"
                        strokeWidth={2}
                        strokeDasharray="2 3"
                        isAnimationActive={false}
                        dot={({ cx, cy, index }) =>
                          typeof cx === 'number' && typeof cy === 'number' ? (
                            <polygon
                              key={`no-show-${index}`}
                              data-series-marker="no-show"
                              points={`${cx.toFixed(1)},${(cy - 3.5).toFixed(1)} ${(cx + 3.5).toFixed(1)},${cy.toFixed(1)} ${cx.toFixed(1)},${(cy + 3.5).toFixed(1)} ${(cx - 3.5).toFixed(1)},${cy.toFixed(1)}`}
                              fill="var(--nt-platform-surface)"
                              stroke="var(--nt-crimson-ink)"
                              strokeWidth={1.5}
                            />
                          ) : (
                            <g key={`noshow-empty-${index}`} />
                          )
                        }
                      />
                    </LineChart>
                  )}
                </AdminChartCanvas>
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

          <div className="mt-3">
            <AccessibleChartFrame
              title="Biểu đồ trạng thái cơ sở"
              summary={donutChartSummary}
              columns={[
                { key: 'status', label: 'Trạng thái' },
                { key: 'count', label: 'Số cơ sở', align: 'right' },
                { key: 'share', label: 'Tỷ lệ', align: 'right' },
              ]}
              rows={donutTableRows}
              emptyMessage="Chưa có dữ liệu phân bố trạng thái cơ sở."
            >
              {({ isTableExpanded, summaryId }) => {
                const activeSlices = donutData.filter((slice) => slice.count > 0);
                return (
                  <div className="my-2 flex justify-center">
                    <div className="relative h-36 w-36">
                      <AdminChartCanvas
                        testId="platform-donut-chart"
                        ariaLabel="Biểu đồ trạng thái cơ sở"
                        summaryId={summaryId}
                        isTableExpanded={isTableExpanded}
                        className="h-36 w-36"
                        initialWidth={144}
                        initialHeight={144}
                      >
                        {(tooltipActive) => (
                          <PieChart accessibilityLayer={!isTableExpanded}>
                            {totalDonutCount > 0 ? (
                              <Pie
                                data={activeSlices}
                                dataKey="count"
                                nameKey="label"
                                cx="50%"
                                cy="50%"
                                innerRadius={44}
                                outerRadius={60}
                                startAngle={90}
                                endAngle={-270}
                                stroke="none"
                                isAnimationActive={false}
                              >
                                {activeSlices.map((slice) => (
                                  <Cell
                                    key={slice.status}
                                    data-donut-slice={slice.status}
                                    fill={DONUT_FILL_TOKENS[slice.status]}
                                  />
                                ))}
                              </Pie>
                            ) : (
                              <Pie
                                data={[{ label: 'Trống', count: 1 }]}
                                dataKey="count"
                                cx="50%"
                                cy="50%"
                                innerRadius={44}
                                outerRadius={60}
                                fill="var(--nt-well)"
                                stroke="none"
                                isAnimationActive={false}
                              />
                            )}
                            {totalDonutCount > 0 && (
                              <Tooltip
                                active={tooltipActive}
                                wrapperStyle={ADMIN_CHART_TOOLTIP_WRAPPER_STYLE}
                                content={renderDonutTooltip}
                              />
                            )}
                          </PieChart>
                        )}
                      </AdminChartCanvas>
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 flex items-center justify-center"
                      >
                        <span className="font-tabular text-lg font-bold text-nt-ink">
                          {overview ? overview.totalTenants : '—'}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              }}
            </AccessibleChartFrame>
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
