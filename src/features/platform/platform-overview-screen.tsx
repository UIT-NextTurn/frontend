'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowRight, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { parseAsInteger, useQueryState } from 'nuqs';
import { useEffect, useMemo, useRef, useState } from 'react';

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

function buildPolylinePoints(
  points: readonly FilledTicketSeriesPoint[],
  accessor: (point: FilledTicketSeriesPoint) => number,
  maxValue: number,
  width: number,
  height: number,
  padding: number
): string {
  if (points.length === 0) {
    return '';
  }
  const innerWidth = width - padding * 2;
  const innerHeight = height - padding * 2;
  const safeMax = Math.max(1, maxValue);

  return points
    .map((point, index) => {
      const x =
        points.length === 1
          ? padding + innerWidth / 2
          : padding + (index / (points.length - 1)) * innerWidth;
      const y = padding + innerHeight - (accessor(point) / safeMax) * innerHeight;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

const DONUT_STROKE_CLASSES: Record<
  'ACTIVE' | 'PENDING_APPROVAL' | 'SUSPENDED' | 'REJECTED',
  string
> = {
  ACTIVE: 'stroke-nt-brand',
  PENDING_APPROVAL: 'stroke-nt-amber-border',
  SUSPENDED: 'stroke-nt-crimson-ink',
  REJECTED: 'stroke-nt-ink-subtle',
};

const DONUT_DOT_CLASSES: Record<'ACTIVE' | 'PENDING_APPROVAL' | 'SUSPENDED' | 'REJECTED', string> =
  {
    ACTIVE: 'bg-nt-brand',
    PENDING_APPROVAL: 'bg-nt-amber-border',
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
    throw new Error('Không thể kết nối đến hệ thống tổng quan nền tảng.');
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

  // 60-second visible-tab countdown and auto-refresh (pauses when tab is hidden).
  useEffect(() => {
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
  }, [refetch]);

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

  const maxTicketValue = useMemo(() => {
    let max = 1;
    for (const point of filledSeries) {
      max = Math.max(max, point.ticketsIssued, point.ticketsCompleted, point.ticketsNoShow);
    }
    return max;
  }, [filledSeries]);

  const totalDonutCount = useMemo(
    () => donutSlices.reduce((sum, slice) => sum + slice.count, 0),
    [donutSlices]
  );

  const donutSegments = useMemo(() => {
    const radius = 52;
    const circumference = 2 * Math.PI * radius;
    const safeTotal = Math.max(1, totalDonutCount);
    const segments: Array<
      (typeof donutSlices)[number] & { dashArray: string; dashOffset: number }
    > = [];
    let runningOffset = 0;

    for (const slice of donutSlices) {
      const length = (slice.count / safeTotal) * circumference;
      segments.push({
        ...slice,
        dashArray: `${length} ${Math.max(0, circumference - length)}`,
        dashOffset: -runningOffset,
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
            Theo dõi trạng thái cơ sở, lưu lượng vé và tài khoản khách hàng toàn nền tảng.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="Khoảng thời gian biểu đồ"
            className="inline-flex rounded-nt-control border border-nt-rule bg-nt-platform-surface p-0.5"
          >
            {OVERVIEW_RANGE_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={days === option}
                onClick={() => handleSelectDays(option)}
                className={cn(
                  'rounded-nt-instrument px-3 py-1.5 text-xs font-semibold transition-colors',
                  days === option
                    ? 'bg-nt-platform-accent text-nt-on-brand'
                    : 'text-nt-ink-muted hover:text-nt-ink'
                )}
              >
                {option} ngày
              </button>
            ))}
          </div>

          <span
            data-refresh-countdown="true"
            className="font-mono font-tabular rounded-nt-control border border-nt-rule bg-nt-platform-surface px-3 py-1.5 text-xs font-medium text-nt-ink-muted"
          >
            Làm mới sau {secondsRemaining}s
          </span>

          <button
            type="button"
            onClick={handleManualRefresh}
            disabled={isFetching}
            className="inline-flex items-center gap-1.5 rounded-nt-control border border-nt-rule-strong bg-nt-platform-surface px-3 py-1.5 text-xs font-semibold text-nt-ink hover:bg-nt-well disabled:opacity-60"
          >
            <RefreshCw
              className={cn('h-3.5 w-3.5', isFetching && 'animate-spin')}
              aria-hidden="true"
            />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="rounded-nt-pane border border-nt-crimson-border bg-nt-crimson-wash p-4 text-sm text-nt-crimson-ink"
        >
          {errorMessage}
        </div>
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
          <p className="text-xs font-semibold text-nt-ink-muted">Vé phát hành hôm nay</p>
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
                Số vé phát hành, hoàn thành và vắng mặt theo từng ngày.
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs font-medium text-nt-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-nt-platform-accent" />
                Phát hành
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-nt-brand" />
                Hoàn thành
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-nt-crimson-ink" />
                Vắng mặt
              </span>
            </div>
          </div>

          <div className="mt-4">
            <svg
              viewBox="0 0 640 220"
              role="img"
              aria-label={`Biểu đồ lưu lượng vé ${days} ngày`}
              data-series-days={filledSeries.length}
              className="h-56 w-full"
            >
              <line x1="24" y1="196" x2="616" y2="196" className="stroke-nt-rule" strokeWidth="1" />
              <line x1="24" y1="110" x2="616" y2="110" className="stroke-nt-well" strokeWidth="1" />
              <line x1="24" y1="24" x2="616" y2="24" className="stroke-nt-well" strokeWidth="1" />

              {filledSeries.length > 0 ? (
                <>
                  <polyline
                    fill="none"
                    className="stroke-nt-platform-accent"
                    strokeWidth="2.5"
                    points={buildPolylinePoints(
                      filledSeries,
                      (p) => p.ticketsIssued,
                      maxTicketValue,
                      640,
                      220,
                      24
                    )}
                  />
                  <polyline
                    fill="none"
                    className="stroke-nt-brand"
                    strokeWidth="2"
                    points={buildPolylinePoints(
                      filledSeries,
                      (p) => p.ticketsCompleted,
                      maxTicketValue,
                      640,
                      220,
                      24
                    )}
                  />
                  <polyline
                    fill="none"
                    className="stroke-nt-crimson-ink"
                    strokeWidth="2"
                    points={buildPolylinePoints(
                      filledSeries,
                      (p) => p.ticketsNoShow,
                      maxTicketValue,
                      640,
                      220,
                      24
                    )}
                  />
                </>
              ) : null}
            </svg>
            {filledSeries.length > 0 ? (
              <div className="flex items-center justify-between px-6 font-mono text-xs text-nt-ink-subtle">
                <span>{filledSeries[0]?.reportDate}</span>
                <span>{filledSeries[filledSeries.length - 1]?.reportDate}</span>
              </div>
            ) : null}
          </div>
        </section>

        {/* Tenant Status Donut */}
        <section className="rounded-nt-pane border border-nt-rule bg-nt-platform-surface p-5">
          <h2 className="text-base font-semibold text-nt-ink">Phân bố trạng thái cơ sở</h2>
          <p className="text-xs text-nt-ink-muted">
            Tổng số cơ sở trên nền tảng: {overview ? overview.totalTenants : '—'}
          </p>

          <div className="my-4 flex justify-center">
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
                  className={DONUT_STROKE_CLASSES[segment.status]}
                />
              ))}
              <text x="70" y="74" textAnchor="middle" className="fill-nt-ink text-lg font-bold">
                {overview ? overview.totalTenants : '—'}
              </text>
            </svg>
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
              Kiểm tra các cơ sở chạm ngưỡng vé trong ngày hoặc nhân sự.
            </p>
          </div>
          <ArrowRight className="h-4 w-4 shrink-0 text-nt-platform-accent" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
