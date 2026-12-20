'use client';

import Link from 'next/link';

import {
  ArchitecturalPane,
  ArchitecturalPaneContent,
  ArchitecturalPaneDescription,
  ArchitecturalPaneFooter,
  ArchitecturalPaneHeader,
  ArchitecturalPaneTitle,
} from '@/components/ui/architectural-pane';
import { TenantDashboardConnectionStatus } from '@/features/dashboard/tenant-dashboard-connection-status';
import { cn } from '@/lib/utils';

import {
  NO_SHOW_SEVERITY_LABELS,
  NO_SHOW_SEVERITY_TONES,
  OVERTIME_SEVERITY_LABELS,
  OVERTIME_SEVERITY_TONES,
  formatCount,
  formatCsat,
  formatDashboardTimestamp,
  formatPercent,
  formatServeMinutes,
  normalizeSeverity,
  type DashboardSeverity,
} from './overview-model';
import type {
  CounterOvertimeAlert,
  NoShowSeverity,
  TenantDashboardOverview,
} from './overview.schema';
import { useLiveOverview } from './use-live-overview';

const BADGE_CLASSNAME =
  'inline-flex items-center rounded-nt-control border px-2 py-0.5 text-xs font-semibold leading-[1.45] whitespace-nowrap';

const QUICK_LINKS = [
  {
    path: 'services',
    title: 'Danh mục dịch vụ',
    description: 'Quản lý dịch vụ, thời lượng chuẩn, đơn giá và trạng thái hoạt động.',
  },
  {
    path: 'staff',
    title: 'Nhân sự',
    description: 'Quản lý tài khoản cơ sở, điểm phục vụ và phân công dịch vụ.',
  },
  {
    path: 'schedule',
    title: 'Lịch ca làm việc',
    description: 'Lập lịch ca theo điểm phục vụ hoặc dịch vụ và cấu hình chính sách đặt hẹn.',
  },
  {
    path: 'reception-points',
    title: 'Điểm tiếp đón',
    description: 'Tạo điểm tiếp đón, xem mã QR động hoặc in mã QR tĩnh tại quầy.',
  },
  {
    path: 'widget',
    title: 'Tích hợp Widget',
    description: 'Xem cấu hình nhúng tiện ích đặt lịch vào trang web cơ sở.',
  },
  {
    path: 'sso',
    title: 'Đăng nhập doanh nghiệp',
    description: 'Cấu hình nhà cung cấp danh tính cho nhân sự đăng nhập tập trung.',
  },
] as const;

function NoShowSeverityBadge({ severity }: { severity: NoShowSeverity }) {
  return (
    <span
      data-no-show-severity={severity}
      className={cn(BADGE_CLASSNAME, NO_SHOW_SEVERITY_TONES[severity])}
    >
      {NO_SHOW_SEVERITY_LABELS[severity]}
    </span>
  );
}

function OvertimeSeverityBadge({ severity }: { severity: string | null | undefined }) {
  const normalized: DashboardSeverity = normalizeSeverity(severity);
  return (
    <span
      data-overtime-severity={normalized}
      className={cn(BADGE_CLASSNAME, OVERTIME_SEVERITY_TONES[normalized])}
    >
      {OVERTIME_SEVERITY_LABELS[normalized]}
    </span>
  );
}

function OverviewKpiLedger({ overview }: { overview: TenantDashboardOverview | null }) {
  return (
    <section
      aria-label="Chỉ số vận hành hôm nay"
      className="overflow-hidden rounded-nt-pane border border-nt-rule bg-nt-rule"
    >
      <div className="grid grid-cols-1 gap-px sm:grid-cols-2 lg:grid-cols-5">
        <div data-kpi="total-tickets" className="bg-nt-surface p-4">
          <p className="text-xs font-semibold text-nt-ink-muted">Tổng vé hôm nay</p>
          <p className="font-tabular mt-2 text-2xl font-bold text-nt-ink">
            {formatCount(overview?.totalTickets)}
          </p>
          <dl className="mt-2 space-y-1 text-xs text-nt-ink-muted">
            <div className="flex items-center justify-between gap-2">
              <dt>Đặt hẹn</dt>
              <dd className="font-tabular font-semibold text-nt-ink">
                {formatCount(overview?.appointmentTickets)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt>Vãng lai</dt>
              <dd className="font-tabular font-semibold text-nt-ink">
                {formatCount(overview?.walkInTickets)}
              </dd>
            </div>
          </dl>
        </div>

        <div data-kpi="queue-load" className="bg-nt-surface p-4">
          <p className="text-xs font-semibold text-nt-ink-muted">Đang chờ và phục vụ</p>
          <dl className="mt-2 grid grid-cols-2 gap-3">
            <div>
              <dt className="text-xs text-nt-ink-muted">Đang chờ</dt>
              <dd className="font-tabular mt-1 text-2xl font-bold text-nt-ink">
                {formatCount(overview?.waitingTickets)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-nt-ink-muted">Đang phục vụ</dt>
              <dd className="font-tabular mt-1 text-2xl font-bold text-nt-ink">
                {formatCount(overview?.servingTickets)}
              </dd>
            </div>
          </dl>
        </div>

        <div data-kpi="no-show-rate" className="bg-nt-surface p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-nt-ink-muted">Tỷ lệ vắng mặt</p>
            {overview ? <NoShowSeverityBadge severity={overview.noShowSeverity} /> : null}
          </div>
          <p className="font-tabular mt-2 text-2xl font-bold text-nt-ink">
            {overview ? formatPercent(overview.noShowRate) : '—'}
          </p>
        </div>

        <div data-kpi="avg-serve-minutes" className="bg-nt-surface p-4">
          <p className="text-xs font-semibold text-nt-ink-muted">Thời gian phục vụ TB</p>
          <p className="font-tabular mt-2 text-2xl font-bold text-nt-ink">
            {overview ? formatServeMinutes(overview.avgServeMinutes) : '—'}
          </p>
        </div>

        <div data-kpi="csat" className="bg-nt-surface p-4">
          <p className="text-xs font-semibold text-nt-ink-muted">CSAT hôm nay</p>
          <p className="font-tabular mt-2 text-2xl font-bold text-nt-ink">
            {overview ? `${formatCsat(overview.avgCsatRating)}/5` : '—'}
          </p>
          <p className="mt-1 text-xs text-nt-ink-muted">
            {overview ? `${formatCount(overview.totalFeedbacksToday)} đánh giá` : '—'}
          </p>
        </div>
      </div>
    </section>
  );
}

function OvertimeAlertCard({ alert }: { alert: CounterOvertimeAlert }) {
  const counterLabel = alert.counterLabel?.trim() || '—';
  const providerName = alert.providerName?.trim() || '—';
  const serviceName = alert.serviceName?.trim() || '—';
  const ticketCode = alert.lastTicketCode?.trim() || '—';

  return (
    <article
      aria-label={`Cảnh báo vượt định mức tại quầy: ${counterLabel !== '—' ? counterLabel : providerName}`}
      className="rounded-nt-control border border-nt-rule bg-nt-paper p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-nt-ink">Cảnh báo vượt định mức</h3>
        <OvertimeSeverityBadge severity={alert.severity} />
      </div>
      <dl className="mt-3 grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-nt-ink-muted">Quầy phục vụ</dt>
          <dd className="mt-0.5 font-semibold text-nt-ink">{counterLabel}</dd>
        </div>
        <div>
          <dt className="text-nt-ink-muted">Điểm phục vụ</dt>
          <dd className="mt-0.5 font-semibold text-nt-ink">{providerName}</dd>
        </div>
        <div>
          <dt className="text-nt-ink-muted">Dịch vụ</dt>
          <dd className="mt-0.5 font-semibold text-nt-ink">{serviceName}</dd>
        </div>
        <div>
          <dt className="text-nt-ink-muted">Vượt định mức liên tiếp</dt>
          <dd className="font-tabular mt-0.5 font-semibold text-nt-ink">
            {alert.consecutiveOvertimeCount} vé
          </dd>
        </div>
        <div>
          <dt className="text-nt-ink-muted">Vé gần nhất</dt>
          <dd className="mt-0.5 font-mono font-semibold text-nt-ink">{ticketCode}</dd>
        </div>
        <div>
          <dt className="text-nt-ink-muted">Thời gian thực tế</dt>
          <dd className="font-tabular mt-0.5 font-semibold text-nt-ink">
            {formatServeMinutes(alert.lastActualMinutes)}
          </dd>
        </div>
        <div>
          <dt className="text-nt-ink-muted">Thời lượng chuẩn</dt>
          <dd className="font-tabular mt-0.5 font-semibold text-nt-ink">
            {formatServeMinutes(alert.standardDurationMinutes)}
          </dd>
        </div>
        <div>
          <dt className="text-nt-ink-muted">Ngưỡng vượt định mức</dt>
          <dd className="font-tabular mt-0.5 font-semibold text-nt-ink">
            {formatServeMinutes(alert.thresholdMinutes)}
          </dd>
        </div>
      </dl>
    </article>
  );
}

function OvertimeAlertsStrip({
  tenantSlug,
  alerts,
  error,
}: {
  tenantSlug: string;
  alerts: CounterOvertimeAlert[];
  error: string | null;
}) {
  const base = `/${encodeURIComponent(tenantSlug)}/tenant`;

  return (
    <ArchitecturalPane>
      <ArchitecturalPaneHeader>
        <ArchitecturalPaneTitle>Cảnh báo vượt định mức tại quầy</ArchitecturalPaneTitle>
        <ArchitecturalPaneDescription>
          Các quầy phục vụ có nhiều vé liên tiếp vượt thời lượng chuẩn.
        </ArchitecturalPaneDescription>
      </ArchitecturalPaneHeader>
      <ArchitecturalPaneContent className="space-y-3">
        {error ? (
          <div
            role="alert"
            className="rounded-nt-control border border-nt-crimson-border bg-nt-crimson-wash px-3 py-2 text-sm text-nt-crimson-ink"
          >
            {error}
          </div>
        ) : null}

        {alerts.length === 0 ? (
          <p className="text-sm text-nt-ink-muted">Không có cảnh báo vượt định mức tại quầy.</p>
        ) : (
          <ul className="space-y-3">
            {alerts.map((alert, index) => (
              <li
                key={
                  alert.counterKey?.trim() || ticketOrLabelKey(alert) || `counter-alert-${index}`
                }
              >
                <OvertimeAlertCard alert={alert} />
              </li>
            ))}
          </ul>
        )}
      </ArchitecturalPaneContent>
      <ArchitecturalPaneFooter className="flex-wrap justify-between gap-3">
        <span>Điều phối lại nhân sự hoặc điều chỉnh thời lượng chuẩn khi cần.</span>
        <span className="flex flex-wrap items-center gap-3">
          <Link
            href={`${base}/services`}
            className="font-semibold text-nt-brand hover:text-nt-brand-strong"
          >
            Điều chỉnh thời lượng dịch vụ
          </Link>
          <Link
            href={`${base}/schedule`}
            className="font-semibold text-nt-brand hover:text-nt-brand-strong"
          >
            Xem lịch ca làm việc
          </Link>
        </span>
      </ArchitecturalPaneFooter>
    </ArchitecturalPane>
  );
}

function ticketOrLabelKey(alert: CounterOvertimeAlert): string {
  return (
    alert.lastTicketCode?.trim() || alert.counterLabel?.trim() || alert.providerName?.trim() || ''
  );
}

function OverviewQuickLinks({ tenantSlug }: { tenantSlug: string }) {
  const base = `/${encodeURIComponent(tenantSlug)}/tenant`;

  return (
    <section aria-labelledby="overview-quick-links-heading" className="space-y-3">
      <div className="space-y-1">
        <h2 id="overview-quick-links-heading" className="text-base font-semibold text-nt-ink">
          Điều hướng nhanh tài nguyên và cấu hình
        </h2>
        <p className="text-sm text-nt-ink-muted">
          Chọn một phân hệ để thiết lập và theo dõi vận hành cơ sở.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {QUICK_LINKS.map((item) => (
          <Link
            key={item.path}
            href={`${base}/${item.path}`}
            className="group flex flex-col justify-between rounded-nt-control border border-nt-rule bg-nt-surface p-4 transition-colors hover:border-nt-brand-border hover:bg-nt-brand-wash/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nt-brand/30"
          >
            <div className="space-y-1">
              <p className="text-sm font-semibold text-nt-ink group-hover:text-nt-brand">
                {item.title}
              </p>
              <p className="text-xs leading-relaxed text-nt-ink-muted">{item.description}</p>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

export interface TenantAdminOverviewScreenProps {
  tenantSlug: string;
}

/**
 * Tenant Administrator Live Operations Overview at `/<tenantSlug>/tenant`.
 * Hydrates today's KPIs and counter overtime alerts through the BFF, then keeps
 * them in sync solely through the TRK-02 Tenant Dashboard SSE engine.
 */
export function TenantAdminOverviewScreen({ tenantSlug }: TenantAdminOverviewScreenProps) {
  const {
    overview,
    overtimeAlerts,
    overviewError,
    alertsError,
    lastEventOccurredAt,
    isLoading,
    connectionState,
    connectionLabel,
    refresh,
  } = useLiveOverview();

  const generatedAtLabel = overview ? formatDashboardTimestamp(overview.generatedAt) : null;
  const occurredAtLabel = lastEventOccurredAt
    ? formatDashboardTimestamp(lastEventOccurredAt)
    : null;

  return (
    <div className="space-y-6">
      <section
        aria-label="Trạng thái đồng bộ trực tiếp"
        className="flex flex-wrap items-start justify-between gap-3"
      >
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-nt-ink">Vận hành trực tiếp</h2>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-nt-ink-muted">
            {overview && generatedAtLabel ? (
              <span>
                Dữ liệu cập nhật lúc <time dateTime={overview.generatedAt}>{generatedAtLabel}</time>
              </span>
            ) : null}
            {lastEventOccurredAt && occurredAtLabel ? (
              <span>
                Sự kiện gần nhất lúc <time dateTime={lastEventOccurredAt}>{occurredAtLabel}</time>
              </span>
            ) : null}
          </div>
        </div>
        <TenantDashboardConnectionStatus
          state={connectionState}
          label={connectionLabel}
          onRefresh={refresh}
        />
      </section>

      {isLoading && !overview ? (
        <p role="status" className="text-sm text-nt-ink-muted">
          Đang tải dữ liệu tổng quan vận hành…
        </p>
      ) : null}

      {overviewError ? (
        <div
          role="alert"
          className="rounded-nt-pane border border-nt-crimson-border bg-nt-crimson-wash px-4 py-3 text-sm text-nt-crimson-ink"
        >
          {overviewError}
        </div>
      ) : null}

      <OverviewKpiLedger overview={overview} />
      <OvertimeAlertsStrip tenantSlug={tenantSlug} alerts={overtimeAlerts} error={alertsError} />
      <OverviewQuickLinks tenantSlug={tenantSlug} />
    </div>
  );
}
