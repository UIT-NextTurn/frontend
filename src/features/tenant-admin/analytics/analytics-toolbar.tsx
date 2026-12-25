'use client';

import { Download } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  ANALYTICS_PRESET_LABELS,
  ANALYTICS_TAB_LABELS,
  STAFF_FILTER_DUAL_MATCH_HELPER,
  STAFF_FILTER_FEEDBACK_HELPER,
} from '@/features/tenant-admin/analytics/analytics-model';
import {
  ANALYTICS_TABS,
  type AnalyticsExportFormat,
  type AnalyticsTab,
} from '@/features/tenant-admin/analytics/analytics.schema';
import {
  DASHBOARD_PRESETS,
  type DashboardPreset,
} from '@/features/tenant-admin/overview/overview.schema';
import {
  SELECT_CLASSNAME,
  type TenantFilterOption,
} from '@/features/tenant-admin/shared/tenant-admin-helpers';

export interface AnalyticsToolbarProps {
  filters: {
    tab: AnalyticsTab;
    preset: DashboardPreset;
    fromDate: string | null;
    toDate: string | null;
    serviceId: string | null;
    staffId: string | null;
  };
  dateError: string | null;
  isExporting: boolean;
  services: TenantFilterOption[];
  staffOptions: TenantFilterOption[];
  onTabChange?: (tab: AnalyticsTab) => void;
  onPresetChange: (preset: DashboardPreset) => void;
  onFromDateChange: (value: string) => void;
  onToDateChange: (value: string) => void;
  onServiceChange: (value: string) => void;
  onStaffChange: (value: string) => void;
  onExport: (format: AnalyticsExportFormat) => void;
}

/**
 * Shared `nuqs`-backed analytics toolbar with report tabs, preset/custom date
 * controls, Service and staff filters, and CSV/XLSX export triggers.
 */
export function AnalyticsToolbar({
  filters,
  dateError,
  isExporting,
  services,
  staffOptions,
  onPresetChange,
  onFromDateChange,
  onToDateChange,
  onServiceChange,
  onStaffChange,
  onExport,
}: AnalyticsToolbarProps) {
  const isStaffFilterDualMatch = filters.tab !== 'feedback';
  const staffFilterLabel = isStaffFilterDualMatch ? 'Nhân sự' : 'Điểm phục vụ';
  const staffFilterHelper = isStaffFilterDualMatch
    ? STAFF_FILTER_DUAL_MATCH_HELPER
    : STAFF_FILTER_FEEDBACK_HELPER;
  const exportDisabled = dateError !== null || isExporting;
  const dateErrorId = 'analytics-custom-date-error';

  return (
    <section aria-label="Bộ lọc và công cụ phân tích" className="space-y-4">
      <TabsList
        aria-label="Phân loại báo cáo"
        className="flex w-full flex-wrap gap-1 border-b border-nt-rule"
      >
        {ANALYTICS_TABS.map((tab) => (
          <TabsTrigger
            key={tab}
            value={tab}
            className="rounded-none rounded-t-nt-control px-3.5 py-2 text-sm font-semibold text-nt-ink-muted hover:bg-nt-well hover:text-nt-ink data-[state=active]:border-b-2 data-[state=active]:border-nt-brand data-[state=active]:text-nt-brand data-[state=active]:hover:bg-transparent"
          >
            {ANALYTICS_TAB_LABELS[tab]}
          </TabsTrigger>
        ))}
      </TabsList>

      <div className="flex flex-wrap items-start gap-3 rounded-nt-pane border border-nt-rule bg-nt-surface p-3.5">
        <label className="flex flex-col gap-1 text-xs font-medium text-nt-ink-muted">
          <span>Khoảng thời gian</span>
          <Select
            aria-label="Khoảng thời gian"
            value={filters.preset}
            onChange={(event) => {
              const value = event.target.value;
              const matched = DASHBOARD_PRESETS.find((preset) => preset === value);
              if (matched) {
                onPresetChange(matched);
              }
            }}
            className={SELECT_CLASSNAME}
          >
            {DASHBOARD_PRESETS.map((preset) => (
              <option key={preset} value={preset}>
                {ANALYTICS_PRESET_LABELS[preset]}
              </option>
            ))}
          </Select>
        </label>

        {filters.preset === 'CUSTOM' && (
          <>
            <FormField
              label="Từ ngày"
              invalid={Boolean(dateError)}
              externalDescribedBy={dateError ? dateErrorId : undefined}
              className="flex flex-col gap-1 space-y-0"
              labelClassName="text-xs font-medium text-nt-ink-muted"
            >
              <Input
                type="date"
                value={filters.fromDate ?? ''}
                onChange={(event) => onFromDateChange(event.target.value)}
                className="w-[160px]"
              />
            </FormField>
            <FormField
              label="Đến ngày"
              invalid={Boolean(dateError)}
              externalDescribedBy={dateError ? dateErrorId : undefined}
              className="flex flex-col gap-1 space-y-0"
              labelClassName="text-xs font-medium text-nt-ink-muted"
            >
              <Input
                type="date"
                value={filters.toDate ?? ''}
                onChange={(event) => onToDateChange(event.target.value)}
                className="w-[160px]"
              />
            </FormField>
          </>
        )}

        <label className="flex flex-col gap-1 text-xs font-medium text-nt-ink-muted">
          <span>Dịch vụ</span>
          <Select
            aria-label="Dịch vụ"
            value={filters.serviceId ?? ''}
            onChange={(event) => onServiceChange(event.target.value)}
            className={SELECT_CLASSNAME}
          >
            <option value="">Tất cả dịch vụ</option>
            {filters.serviceId && !services.some((item) => item.value === filters.serviceId) && (
              <option value={filters.serviceId}>{filters.serviceId}</option>
            )}
            {services.map((service) => (
              <option key={service.value} value={service.value}>
                {service.label}
              </option>
            ))}
          </Select>
        </label>

        <div className="flex flex-col gap-1">
          <label className="flex flex-col gap-1 text-xs font-medium text-nt-ink-muted">
            <span>{staffFilterLabel}</span>
            <Select
              aria-label={staffFilterLabel}
              aria-describedby="analytics-staff-filter-helper"
              value={filters.staffId ?? ''}
              onChange={(event) => onStaffChange(event.target.value)}
              className={SELECT_CLASSNAME}
            >
              <option value="">
                {isStaffFilterDualMatch ? 'Tất cả nhân sự' : 'Tất cả điểm phục vụ'}
              </option>
              {filters.staffId && !staffOptions.some((item) => item.value === filters.staffId) && (
                <option value={filters.staffId}>{filters.staffId}</option>
              )}
              {staffOptions.map((staff) => (
                <option key={staff.value} value={staff.value}>
                  {staff.label}
                </option>
              ))}
            </Select>
          </label>
          <p
            id="analytics-staff-filter-helper"
            className="max-w-[320px] text-[11px] text-nt-ink-muted"
          >
            {staffFilterHelper}
          </p>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={exportDisabled}
            onClick={() => onExport('CSV')}
          >
            <Download className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>Xuất CSV</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={exportDisabled}
            onClick={() => onExport('XLSX')}
          >
            <Download className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>Xuất Excel</span>
          </Button>
        </div>

        {dateError && (
          <p
            id={dateErrorId}
            role="alert"
            data-testid="custom-date-error"
            className="w-full rounded-nt-control border border-nt-crimson-border bg-nt-crimson-wash px-3 py-2 text-sm text-nt-crimson-ink"
          >
            {dateError}
          </p>
        )}
      </div>
    </section>
  );
}
