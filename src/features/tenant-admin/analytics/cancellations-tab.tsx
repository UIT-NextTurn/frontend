'use client';

import { useId } from 'react';

import { DataTable, DataTableCaption, DataTableHead } from '@/components/ui/data-table';
import { QueryErrorBanner } from '@/components/ui/query-error-banner';
import { ScrollableRegion } from '@/components/ui/scrollable-region';
import { CardListSkeleton, KpiGridSkeleton } from '@/components/ui/skeleton';
import { zeroFillHourlyBreakdown } from '@/features/tenant-admin/analytics/analytics-model';
import type { CancellationNoShowAnalytics } from '@/features/tenant-admin/analytics/analytics.schema';
import { AvgWaitChart, HourlyTrafficChart } from '@/features/tenant-admin/analytics/hourly-charts';
import { formatCount, formatPercent } from '@/features/tenant-admin/overview/overview-model';
import { clampPercentage } from '@/features/tenant-admin/shared/tenant-admin-helpers';

export interface CancellationsTabProps {
  analytics: CancellationNoShowAnalytics | undefined;
  isLoading: boolean;
  errorMessage: string | null;
  onRetry?: () => void;
  isRetrying?: boolean;
}

function CancellationKpis({ analytics }: { analytics: CancellationNoShowAnalytics }) {
  return (
    <section
      aria-label="Chỉ số hủy lịch và vắng mặt"
      className="overflow-hidden rounded-nt-pane border border-nt-rule bg-nt-rule"
    >
      <div className="grid grid-cols-1 gap-px sm:grid-cols-2 lg:grid-cols-5">
        <div className="bg-nt-surface p-4">
          <p className="text-xs font-semibold text-nt-ink-muted">Tổng vé</p>
          <p className="font-tabular mt-2 text-2xl font-bold text-nt-ink">
            {formatCount(analytics.totalTickets)}
          </p>
        </div>
        <div className="bg-nt-surface p-4">
          <p className="text-xs font-semibold text-nt-ink-muted">Hoàn thành</p>
          <p className="font-tabular mt-2 text-2xl font-bold text-nt-ink">
            {formatCount(analytics.completedTickets)}
          </p>
        </div>
        <div className="bg-nt-surface p-4">
          <p className="text-xs font-semibold text-nt-ink-muted">Vắng mặt</p>
          <p className="font-tabular mt-2 text-2xl font-bold text-nt-ink">
            {formatCount(analytics.noShowTickets)}
          </p>
          <p className="font-tabular mt-1 text-xs text-nt-ink-muted">
            Tỷ lệ {formatPercent(analytics.noShowRate)}
          </p>
        </div>
        <div className="bg-nt-surface p-4">
          <p className="text-xs font-semibold text-nt-ink-muted">Tổng lịch hẹn</p>
          <p className="font-tabular mt-2 text-2xl font-bold text-nt-ink">
            {formatCount(analytics.totalAppointments)}
          </p>
        </div>
        <div className="bg-nt-surface p-4">
          <p className="text-xs font-semibold text-nt-ink-muted">Đã hủy</p>
          <p className="font-tabular mt-2 text-2xl font-bold text-nt-ink">
            {formatCount(analytics.cancelledAppointments)}
          </p>
          <p className="font-tabular mt-1 text-xs text-nt-ink-muted">
            Tỷ lệ {formatPercent(analytics.cancellationRate)}
          </p>
        </div>
      </div>
    </section>
  );
}

function AppointmentShareBar({ analytics }: { analytics: CancellationNoShowAnalytics }) {
  const appointmentShare = clampPercentage(analytics.appointmentShareRate);
  const walkInShare = clampPercentage(analytics.walkInShareRate);

  return (
    <section
      aria-label="Tỷ lệ lịch hẹn và khách vãng lai"
      className="rounded-nt-pane border border-nt-rule bg-nt-surface p-5"
    >
      <div className="space-y-1">
        <h2 className="text-base font-semibold text-nt-ink">Tỷ lệ lịch hẹn và vãng lai</h2>
        <p className="text-xs text-nt-ink-muted">
          So sánh số vé phát sinh từ lịch hẹn đặt trước và khách vãng lai.
        </p>
      </div>

      <div
        data-testid="appointment-share-bar"
        role="img"
        aria-label={`Lịch hẹn ${formatPercent(analytics.appointmentShareRate)}, vãng lai ${formatPercent(analytics.walkInShareRate)}`}
        className="mt-4 flex h-3 overflow-hidden rounded-full bg-nt-well"
      >
        <div aria-hidden="true" className="bg-nt-brand" style={{ width: `${appointmentShare}%` }} />
        <div
          aria-hidden="true"
          className="bg-nt-amber-border"
          style={{ width: `${walkInShare}%` }}
        />
      </div>

      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
        <div className="flex items-center justify-between gap-2 rounded-nt-control border border-nt-rule bg-nt-paper px-3 py-2">
          <dt className="font-medium text-nt-ink">Lịch hẹn</dt>
          <dd className="font-tabular text-nt-ink">
            {formatCount(analytics.appointmentTickets)} vé ·{' '}
            {formatPercent(analytics.appointmentShareRate)}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-2 rounded-nt-control border border-nt-rule bg-nt-paper px-3 py-2">
          <dt className="font-medium text-nt-ink">Vãng lai</dt>
          <dd className="font-tabular text-nt-ink">
            {formatCount(analytics.walkInTickets)} vé · {formatPercent(analytics.walkInShareRate)}
          </dd>
        </div>
      </dl>
    </section>
  );
}

function ServiceBreakdownTable({ analytics }: { analytics: CancellationNoShowAnalytics }) {
  return (
    <section
      aria-label="Phân tách theo dịch vụ"
      className="overflow-hidden rounded-nt-pane border border-nt-rule bg-nt-surface focus-within:overflow-visible"
    >
      <div className="border-b border-nt-rule px-5 py-4">
        <h2 className="text-base font-semibold text-nt-ink">Phân tách theo dịch vụ</h2>
        <p className="mt-1 text-xs text-nt-ink-muted">
          Tỷ lệ vắng mặt và hủy lịch của từng dịch vụ trong khoảng thời gian đã chọn.
        </p>
      </div>

      {analytics.serviceBreakdown.length === 0 ? (
        <p className="px-5 py-6 text-sm text-nt-ink-muted">
          Không có dữ liệu phân tách theo dịch vụ.
        </p>
      ) : (
        <ScrollableRegion
          aria-label="Bảng phân tách hủy lịch và vắng mặt theo dịch vụ"
          className="rounded-b-nt-pane"
        >
          <DataTable>
            <DataTableCaption>Phân tách hủy lịch và vắng mặt theo dịch vụ</DataTableCaption>
            <thead>
              <tr className="border-b border-nt-rule bg-nt-paper text-xs font-semibold text-nt-ink-muted">
                <DataTableHead>Dịch vụ</DataTableHead>
                <DataTableHead className="text-right">Tổng vé</DataTableHead>
                <DataTableHead className="text-right">Hoàn thành</DataTableHead>
                <DataTableHead className="text-right">Vắng mặt</DataTableHead>
                <DataTableHead className="text-right">Tỷ lệ vắng mặt</DataTableHead>
                <DataTableHead className="text-right">Lịch hẹn</DataTableHead>
                <DataTableHead className="text-right">Đã hủy</DataTableHead>
                <DataTableHead className="text-right">Tỷ lệ hủy</DataTableHead>
              </tr>
            </thead>
            <tbody>
              {analytics.serviceBreakdown.map((row, index) => (
                <tr
                  key={row.serviceId?.trim() || row.serviceCode?.trim() || `service-row-${index}`}
                  className="border-b border-nt-rule last:border-b-0"
                >
                  <td className="px-4 py-3">
                    <p className="font-mono text-xs text-nt-ink-muted">
                      {row.serviceCode?.trim() || '—'}
                    </p>
                    <p className="font-medium text-nt-ink">{row.serviceName?.trim() || '—'}</p>
                  </td>
                  <td className="font-tabular px-4 py-3 text-right">
                    {formatCount(row.totalTickets)}
                  </td>
                  <td className="font-tabular px-4 py-3 text-right">
                    {formatCount(row.completedTickets)}
                  </td>
                  <td className="font-tabular px-4 py-3 text-right">
                    {formatCount(row.noShowTickets)}
                  </td>
                  <td className="font-tabular px-4 py-3 text-right">
                    {formatPercent(row.noShowRate)}
                  </td>
                  <td className="font-tabular px-4 py-3 text-right">
                    {formatCount(row.totalAppointments)}
                  </td>
                  <td className="font-tabular px-4 py-3 text-right">
                    {formatCount(row.cancelledAppointments)}
                  </td>
                  <td className="font-tabular px-4 py-3 text-right">
                    {formatPercent(row.cancellationRate)}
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
 * Tab 1 (`Hủy lịch và vắng mặt`) visualising cancellation/no-show analytics.
 */
export function CancellationsTab({
  analytics,
  isLoading,
  errorMessage,
  onRetry,
  isRetrying,
}: CancellationsTabProps) {
  const legendId = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  if (errorMessage) {
    return (
      <QueryErrorBanner
        message={errorMessage}
        onRetry={onRetry}
        isRetrying={isRetrying}
        data-testid="cancellations-error"
      />
    );
  }

  if (isLoading && !analytics) {
    return (
      <div className="space-y-5">
        <KpiGridSkeleton count={4} columns={4} label="Đang tải dữ liệu hủy lịch và vắng mặt…" />
        <CardListSkeleton count={2} columns={2} itemHeightClassName="h-44" decorative />
      </div>
    );
  }

  if (!analytics) {
    return null;
  }

  const hourlyPoints = zeroFillHourlyBreakdown(analytics.hourlyBreakdown);

  return (
    <div className="space-y-5">
      <CancellationKpis analytics={analytics} />
      <AppointmentShareBar analytics={analytics} />

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-nt-pane border border-nt-rule bg-nt-surface p-5">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-nt-ink">Lưu lượng vé theo giờ</h2>
            <p className="text-xs text-nt-ink-muted">
              Cột chồng hoàn thành, vắng mặt và trạng thái khác cho từng giờ 00:00–23:00.
            </p>
          </div>
          <div className="mt-4">
            <HourlyTrafficChart points={hourlyPoints} />
          </div>
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-nt-ink-muted">
            <li className="flex items-center gap-1.5">
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                <rect
                  x="0.5"
                  y="0.5"
                  width="11"
                  height="11"
                  rx="2"
                  className="fill-nt-brand stroke-nt-brand"
                  strokeWidth="1"
                />
              </svg>
              Hoàn thành
            </li>
            <li className="flex items-center gap-1.5">
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                <defs>
                  <pattern
                    id={`legend-noshow-${legendId}`}
                    patternUnits="userSpaceOnUse"
                    width="5"
                    height="5"
                    patternTransform="rotate(45)"
                  >
                    <rect width="5" height="5" className="fill-nt-crimson-ink" />
                    <line
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="5"
                      className="stroke-nt-surface"
                      strokeWidth="1.8"
                    />
                  </pattern>
                </defs>
                <rect
                  x="0.5"
                  y="0.5"
                  width="11"
                  height="11"
                  rx="2"
                  fill={`url(#legend-noshow-${legendId})`}
                  className="stroke-nt-crimson-ink"
                  strokeWidth="1"
                />
              </svg>
              Vắng mặt
            </li>
            <li className="flex items-center gap-1.5">
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                <defs>
                  <pattern
                    id={`legend-other-${legendId}`}
                    patternUnits="userSpaceOnUse"
                    width="5"
                    height="5"
                  >
                    <rect width="5" height="5" className="fill-nt-ink-subtle" />
                    <circle cx="2.5" cy="2.5" r="1" className="fill-nt-surface" />
                  </pattern>
                </defs>
                <rect
                  x="0.5"
                  y="0.5"
                  width="11"
                  height="11"
                  rx="2"
                  fill={`url(#legend-other-${legendId})`}
                  className="stroke-nt-ink-subtle"
                  strokeWidth="1"
                />
              </svg>
              Khác
            </li>
          </ul>
        </section>

        <section className="rounded-nt-pane border border-nt-rule bg-nt-surface p-5">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-nt-ink">
              Thời gian chờ trung bình theo giờ
            </h2>
            <p className="text-xs text-nt-ink-muted">
              Thời gian chờ trung bình (phút) của khách hàng theo từng giờ trong ngày.
            </p>
          </div>
          <div className="mt-4">
            <AvgWaitChart points={hourlyPoints} />
          </div>
        </section>
      </div>

      <ServiceBreakdownTable analytics={analytics} />
    </div>
  );
}
