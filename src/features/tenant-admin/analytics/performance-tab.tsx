'use client';

import { DataTable, DataTableCaption, DataTableHead } from '@/components/ui/data-table';
import { QueryErrorBanner } from '@/components/ui/query-error-banner';
import { ScrollableRegion } from '@/components/ui/scrollable-region';
import { KpiGridSkeleton, TableSkeleton } from '@/components/ui/skeleton';
import {
  zeroFillHourlyServeTrend,
  sortStaffLeaderboard,
} from '@/features/tenant-admin/analytics/analytics-model';
import { HourlyServeTrendChart } from '@/features/tenant-admin/analytics/hourly-charts';
import { OvertimeAlertCard } from '@/features/tenant-admin/components/overtime-alert-card';
import {
  formatCount,
  formatPercent,
  formatServeMinutes,
} from '@/features/tenant-admin/overview/overview-model';
import type {
  CounterOvertimeAlert,
  ServicePerformanceAnalytics,
  StaffLeaderboardRow,
} from '@/features/tenant-admin/overview/overview.schema';
import { BADGE_CLASSNAME } from '@/features/tenant-admin/shared/tenant-admin-helpers';
import { cn } from '@/lib/utils';

export interface PerformanceTabProps {
  analytics: ServicePerformanceAnalytics | undefined;
  isLoading: boolean;
  errorMessage: string | null;
  onRetry?: () => void;
  isRetrying?: boolean;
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
      className="overflow-hidden rounded-nt-pane border border-nt-rule bg-nt-surface focus-within:overflow-visible"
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
        <ScrollableRegion
          aria-label="Bảng chênh lệch thời lượng dịch vụ"
          className="rounded-b-nt-pane"
        >
          <DataTable>
            <DataTableCaption>Chênh lệch thời lượng dịch vụ</DataTableCaption>
            <thead>
              <tr className="border-b border-nt-rule bg-nt-paper text-xs font-semibold text-nt-ink-muted">
                <DataTableHead>Dịch vụ</DataTableHead>
                <DataTableHead className="text-right">Thời lượng chuẩn</DataTableHead>
                <DataTableHead className="text-right">Phục vụ TB</DataTableHead>
                <DataTableHead className="text-right">Chênh lệch</DataTableHead>
                <DataTableHead className="text-right">Đã phục vụ</DataTableHead>
                <DataTableHead className="text-right">Vượt định mức</DataTableHead>
                <DataTableHead className="text-right">Tỷ lệ vượt định mức</DataTableHead>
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
          </DataTable>
        </ScrollableRegion>
      )}
    </section>
  );
}

function StaffLeaderboardTable({ rows }: { rows: ReadonlyArray<StaffLeaderboardRow> }) {
  const sortedRows = sortStaffLeaderboard(rows);

  return (
    <section
      aria-label="Bảng xếp hạng nhân sự"
      className="overflow-hidden rounded-nt-pane border border-nt-rule bg-nt-surface focus-within:overflow-visible"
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
        <ScrollableRegion aria-label="Bảng dữ liệu xếp hạng nhân sự" className="rounded-b-nt-pane">
          <DataTable>
            <DataTableCaption>Bảng xếp hạng nhân sự</DataTableCaption>
            <thead>
              <tr className="border-b border-nt-rule bg-nt-paper text-xs font-semibold text-nt-ink-muted">
                <DataTableHead>Nhân sự</DataTableHead>
                <DataTableHead sortDirection="desc" className="text-right">
                  Đã phục vụ
                </DataTableHead>
                <DataTableHead className="text-right">Thời gian phục vụ TB</DataTableHead>
                <DataTableHead className="text-right">Vượt định mức</DataTableHead>
                <DataTableHead className="text-right">Đánh giá trải nghiệm</DataTableHead>
                <DataTableHead className="text-right">Tỷ lệ đánh giá tích cực</DataTableHead>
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
          </DataTable>
        </ScrollableRegion>
      )}
    </section>
  );
}

/**
 * Tab 2 (`Hiệu suất dịch vụ và nhân sự`) visualising service duration variance,
 * counter overtime alerts, hourly serve trend, and the defensively sorted staff leaderboard.
 */
export function PerformanceTab({
  analytics,
  isLoading,
  errorMessage,
  onRetry,
  isRetrying,
}: PerformanceTabProps) {
  if (errorMessage) {
    return (
      <QueryErrorBanner
        message={errorMessage}
        onRetry={onRetry}
        isRetrying={isRetrying}
        data-testid="performance-error"
      />
    );
  }

  if (isLoading && !analytics) {
    return (
      <div className="space-y-5">
        <KpiGridSkeleton
          count={4}
          columns={4}
          label="Đang tải dữ liệu hiệu suất dịch vụ và nhân sự…"
        />
        <TableSkeleton rows={4} columns={5} decorative />
      </div>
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
