'use client';

import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  zeroFillHourlyServeTrend,
  sortStaffLeaderboard,
} from '@/features/tenant-admin/analytics/analytics-model';
import { HourlyServeTrendChart } from '@/features/tenant-admin/analytics/hourly-charts';
import {
  OVERTIME_SEVERITY_LABELS,
  OVERTIME_SEVERITY_TONES,
  formatCount,
  formatPercent,
  formatServeMinutes,
  normalizeSeverity,
  type DashboardSeverity,
} from '@/features/tenant-admin/overview/overview-model';
import type {
  CounterOvertimeAlert,
  ServicePerformanceAnalytics,
  StaffLeaderboardRow,
} from '@/features/tenant-admin/overview/overview.schema';
import { cn } from '@/lib/utils';

const BADGE_CLASSNAME =
  'inline-flex items-center rounded-nt-control border px-2 py-0.5 text-xs font-semibold leading-[1.45] whitespace-nowrap';

export interface PerformanceTabProps {
  analytics: ServicePerformanceAnalytics | undefined;
  isLoading: boolean;
  errorMessage: string | null;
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

function OvertimeAlertsSection({ alerts }: { alerts: ReadonlyArray<CounterOvertimeAlert> }) {
  return (
    <section
      aria-label="Cảnh báo vượt định mức tại quầy"
      className="rounded-nt-pane border border-nt-rule bg-nt-surface p-5"
    >
      <div className="space-y-1">
        <h2 className="text-base font-semibold text-nt-ink">Cảnh báo vượt định mức tại quầy</h2>
        <p className="text-xs text-nt-ink-muted">
          Các quầy phục vụ có nhiều vé liên tiếp vượt thời lượng chuẩn.
        </p>
      </div>
      {alerts.length === 0 ? (
        <p className="mt-4 text-sm text-nt-ink-muted">Không có cảnh báo vượt định mức tại quầy.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {alerts.map((alert, index) => (
            <li
              key={
                alert.counterKey?.trim() ||
                alert.lastTicketCode?.trim() ||
                alert.counterLabel?.trim() ||
                `counter-alert-${index}`
              }
            >
              <OvertimeAlertCard alert={alert} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ServiceVariancesTable({ analytics }: { analytics: ServicePerformanceAnalytics }) {
  return (
    <section
      aria-label="Chênh lệch thời lượng dịch vụ"
      className="overflow-hidden rounded-nt-pane border border-nt-rule bg-nt-surface"
    >
      <div className="border-b border-nt-rule px-5 py-4">
        <h2 className="text-base font-semibold text-nt-ink">Chênh lệch thời lượng dịch vụ</h2>
        <p className="mt-1 text-xs text-nt-ink-muted">
          So sánh thời gian phục vụ trung bình thực tế với thời lượng chuẩn của từng dịch vụ.
        </p>
      </div>

      {analytics.serviceVariances.length === 0 ? (
        <p className="px-5 py-6 text-sm text-nt-ink-muted">
          Không có dữ liệu chênh lệch theo dịch vụ.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-nt-rule bg-nt-paper text-xs font-semibold text-nt-ink-muted">
                <th className="px-4 py-3">Dịch vụ</th>
                <th className="px-4 py-3 text-right">Thời lượng chuẩn</th>
                <th className="px-4 py-3 text-right">Phục vụ TB</th>
                <th className="px-4 py-3 text-right">Chênh lệch</th>
                <th className="px-4 py-3 text-right">Đã phục vụ</th>
                <th className="px-4 py-3 text-right">Vượt định mức</th>
                <th className="px-4 py-3 text-right">Tỷ lệ vượt định mức</th>
              </tr>
            </thead>
            <tbody>
              {analytics.serviceVariances.map((row, index) => (
                <tr
                  key={
                    row.serviceId?.trim() || row.serviceCode?.trim() || `service-variance-${index}`
                  }
                  data-testid="service-variance-row"
                  className="border-b border-nt-rule last:border-b-0"
                >
                  <td className="px-4 py-3">
                    <p className="font-mono text-xs text-nt-ink-muted">
                      {row.serviceCode?.trim() || '—'}
                    </p>
                    <p className="font-medium text-nt-ink">{row.serviceName?.trim() || '—'}</p>
                  </td>
                  <td className="font-tabular px-4 py-3 text-right">
                    {formatServeMinutes(row.standardDurationMinutes)}
                  </td>
                  <td className="font-tabular px-4 py-3 text-right">
                    {formatServeMinutes(row.actualAvgServeMinutes)}
                  </td>
                  <td className="font-tabular px-4 py-3 text-right">
                    {formatServeMinutes(row.varianceMinutes)}
                  </td>
                  <td className="font-tabular px-4 py-3 text-right">
                    {formatCount(row.servedCount)}
                  </td>
                  <td className="font-tabular px-4 py-3 text-right">
                    {formatCount(row.overtimeCount)}
                  </td>
                  <td className="font-tabular px-4 py-3 text-right">
                    {formatPercent(row.overtimeRate)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function StaffLeaderboardTable({ rows }: { rows: ReadonlyArray<StaffLeaderboardRow> }) {
  const sortedRows = sortStaffLeaderboard(rows);

  return (
    <section
      aria-label="Bảng xếp hạng nhân sự"
      className="overflow-hidden rounded-nt-pane border border-nt-rule bg-nt-surface"
    >
      <div className="border-b border-nt-rule px-5 py-4">
        <h2 className="text-base font-semibold text-nt-ink">Bảng xếp hạng nhân sự</h2>
        <p className="mt-1 text-xs text-nt-ink-muted">
          Xếp theo số vé đã phục vụ giảm dần, tỷ lệ đánh giá tích cực giảm dần và mã nhân sự tăng
          dần.
        </p>
      </div>

      {sortedRows.length === 0 ? (
        <p className="px-5 py-6 text-sm text-nt-ink-muted">Không có dữ liệu nhân sự.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-nt-rule bg-nt-paper text-xs font-semibold text-nt-ink-muted">
                <th className="px-4 py-3">Nhân sự</th>
                <th className="px-4 py-3 text-right">Đã phục vụ</th>
                <th className="px-4 py-3 text-right">Thời gian phục vụ TB</th>
                <th className="px-4 py-3 text-right">Vượt định mức</th>
                <th className="px-4 py-3 text-right">Đánh giá trải nghiệm</th>
                <th className="px-4 py-3 text-right">Tỷ lệ đánh giá tích cực</th>
              </tr>
            </thead>
            <tbody>
              {sortedRows.map((row, index) => (
                <tr
                  key={row.staffId?.trim() || row.staffCode?.trim() || `staff-row-${index}`}
                  data-testid="staff-leaderboard-row"
                  data-staff-code={row.staffCode ?? ''}
                  className="border-b border-nt-rule last:border-b-0"
                >
                  <td className="px-4 py-3">
                    <p className="font-mono text-xs text-nt-ink-muted">
                      {row.staffCode?.trim() || '—'}
                    </p>
                    <p className="flex flex-wrap items-center gap-2 font-medium text-nt-ink">
                      <span>{row.staffName?.trim() || '—'}</span>
                      {row.servedCount === 0 && (
                        <span
                          className={cn(
                            BADGE_CLASSNAME,
                            'border-nt-rule bg-nt-well text-nt-ink-muted'
                          )}
                        >
                          Chưa phục vụ
                        </span>
                      )}
                    </p>
                  </td>
                  <td className="font-tabular px-4 py-3 text-right">
                    {formatCount(row.servedCount)}
                  </td>
                  <td className="font-tabular px-4 py-3 text-right">
                    {formatServeMinutes(row.avgServeMinutes)}
                  </td>
                  <td className="font-tabular px-4 py-3 text-right">
                    {formatCount(row.overtimeCount)}
                  </td>
                  <td className="font-tabular px-4 py-3 text-right">
                    {formatCount(row.positiveFeedbackCount)}/{formatCount(row.totalFeedbackCount)}
                  </td>
                  <td className="font-tabular px-4 py-3 text-right">
                    {formatPercent(row.positiveFeedbackRate)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/**
 * Tab 2 (`Hiệu suất dịch vụ và nhân sự`) visualising service duration variance,
 * counter overtime alerts, hourly serve trend, and the defensively sorted staff leaderboard.
 */
export function PerformanceTab({ analytics, isLoading, errorMessage }: PerformanceTabProps) {
  if (errorMessage) {
    return (
      <Alert variant="destructive" data-testid="performance-error">
        <AlertDescription>{errorMessage}</AlertDescription>
      </Alert>
    );
  }

  if (isLoading && !analytics) {
    return (
      <p role="status" className="text-sm text-nt-ink-muted">
        Đang tải dữ liệu hiệu suất dịch vụ và nhân sự…
      </p>
    );
  }

  if (!analytics) {
    return null;
  }

  const hourlyPoints = zeroFillHourlyServeTrend(analytics.hourlyServeTrend);

  return (
    <div data-testid="performance-tab-mount" className="space-y-5">
      <section
        aria-label="Chỉ số hiệu suất dịch vụ và nhân sự"
        className="overflow-hidden rounded-nt-pane border border-nt-rule bg-nt-rule"
      >
        <div className="grid grid-cols-1 gap-px sm:grid-cols-2">
          <div className="bg-nt-surface p-4">
            <p className="text-xs font-semibold text-nt-ink-muted">Tổng lượt đã phục vụ</p>
            <p
              data-testid="performance-total-served"
              className="font-tabular mt-2 text-2xl font-bold text-nt-ink"
            >
              {formatCount(analytics.totalCompletedServed)}
            </p>
          </div>
          <div className="bg-nt-surface p-4">
            <p className="text-xs font-semibold text-nt-ink-muted">Thời gian phục vụ trung bình</p>
            <p
              data-testid="performance-avg-serve"
              className="font-tabular mt-2 text-2xl font-bold text-nt-ink"
            >
              {formatServeMinutes(analytics.overallAvgServeMinutes)}
            </p>
          </div>
        </div>
      </section>

      <OvertimeAlertsSection alerts={analytics.counterOvertimeAlerts} />

      <section className="rounded-nt-pane border border-nt-rule bg-nt-surface p-5">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-nt-ink">Xu hướng phục vụ theo giờ</h2>
          <p className="text-xs text-nt-ink-muted">
            Số vé hoàn thành và thời gian phục vụ trung bình theo từng giờ 00:00–23:00.
          </p>
        </div>
        <div className="mt-4">
          <HourlyServeTrendChart points={hourlyPoints} />
        </div>
      </section>

      <ServiceVariancesTable analytics={analytics} />
      <StaffLeaderboardTable rows={analytics.staffLeaderboard} />
    </div>
  );
}
