'use client';

import { useQuery } from '@tanstack/react-query';
import { parseAsString, useQueryStates } from 'nuqs';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { notifyPortalSessionExpired } from '@/features/auth/portal-session-guard';
import {
  FEEDBACK_TRENDS_ERROR_FALLBACK,
  PERFORMANCE_ERROR_FALLBACK,
  buildAnalyticsQueryString,
  buildAnalyticsUrlPatch,
  getCustomDateRangeError,
  mapExportError,
  parseAnalyticsFilterState,
  readExportErrorCode,
  resolveAnalyticsDateRange,
  resolveReportFilename,
  sanitizeStaffIdForAnalyticsTab,
  type AnalyticsExportError,
  type AnalyticsFilterState,
} from '@/features/tenant-admin/analytics/analytics-model';
import {
  ANALYTICS_TABS,
  type AnalyticsExportFormat,
  type AnalyticsTab,
  type CancellationNoShowAnalytics,
  type FeedbackTrendAnalytics,
} from '@/features/tenant-admin/analytics/analytics.schema';
import { AnalyticsToolbar } from '@/features/tenant-admin/analytics/analytics-toolbar';
import { CancellationsTab } from '@/features/tenant-admin/analytics/cancellations-tab';
import { FeedbackTab } from '@/features/tenant-admin/analytics/feedback-tab';
import { PerformanceTab } from '@/features/tenant-admin/analytics/performance-tab';
import type { ServiceItem } from '@/features/tenant-admin/services/service-catalog.schema';
import type { StaffItem } from '@/features/tenant-admin/staff/staff-directory.schema';
import {
  NUQS_OPTIONS,
  fetchAllPaginatedOptions,
  formatFilterOptionLabel,
  readQueryErrorMessage,
  type TenantFilterOption,
} from '@/features/tenant-admin/shared/tenant-admin-helpers';
import { parseTenantAdminResponse } from '@/features/tenant-admin/tenant-admin-api';
import { getTenantTodayIso } from '@/features/tenant-admin/schedule/schedule.schema';
import type {
  DashboardPreset,
  ServicePerformanceAnalytics,
} from '@/features/tenant-admin/overview/overview.schema';

const analyticsQueryParsers = {
  tab: parseAsString,
  preset: parseAsString,
  fromDate: parseAsString,
  toDate: parseAsString,
  serviceId: parseAsString,
  staffId: parseAsString,
};

const CANCELLATIONS_ERROR_FALLBACK =
  'Không thể tải dữ liệu hủy lịch và vắng mặt. Vui lòng thử lại.';

async function readResponseBlob(response: Response): Promise<Blob> {
  if (typeof response.blob === 'function') {
    return response.blob();
  }
  const contentType = response.headers.get('content-type') ?? 'application/octet-stream';
  return new Blob([await response.text()], { type: contentType });
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  if (typeof URL.createObjectURL !== 'function') {
    return;
  }
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  if (typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(objectUrl);
  }
}

interface ExportErrorSurfaceProps {
  error: AnalyticsExportError;
  onRetryCsv: () => void;
  onRetry: () => void;
}

function ExportErrorSurface({ error, onRetryCsv, onRetry }: ExportErrorSurfaceProps) {
  if (error.kind === 'date-range') {
    return (
      <p
        role="alert"
        data-testid="export-date-error"
        className="rounded-nt-control border border-nt-crimson-border bg-nt-crimson-wash px-3 py-2 text-sm text-nt-crimson-ink"
      >
        {error.message}
      </p>
    );
  }

  if (error.kind === 'xlsx') {
    return (
      <Alert
        variant="warning"
        data-testid="export-xlsx-alert"
        className="flex flex-wrap items-center justify-between gap-3"
      >
        <AlertDescription>{error.message}</AlertDescription>
        <Button type="button" variant="secondary" size="sm" onClick={onRetryCsv}>
          Thử xuất CSV
        </Button>
      </Alert>
    );
  }

  return (
    <Alert
      variant="destructive"
      data-testid="export-retry-alert"
      className="flex flex-wrap items-center justify-between gap-3"
    >
      <AlertDescription>{error.message}</AlertDescription>
      <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
        Thử lại
      </Button>
    </Alert>
  );
}

export interface TenantAnalyticsScreenProps {
  tenantSlug: string;
}

/**
 * Tenant Administrator Analytics and reports screen at `/<tenantSlug>/tenant/analytics`.
 * Owns the shared `nuqs` filter toolbar, sanitized export triggers, and tab mount points.
 */
export function TenantAnalyticsScreen({ tenantSlug }: TenantAnalyticsScreenProps) {
  const [rawState, setRawState] = useQueryStates(analyticsQueryParsers, NUQS_OPTIONS);
  const filters = useMemo(() => parseAnalyticsFilterState(rawState), [rawState]);

  const servicesQuery = useQuery({
    queryKey: ['tenant-analytics-service-options', tenantSlug],
    queryFn: () => fetchAllPaginatedOptions<ServiceItem>('/api/tenant/services'),
    retry: false,
  });

  const staffQuery = useQuery({
    queryKey: ['tenant-analytics-staff-options', tenantSlug],
    queryFn: () => fetchAllPaginatedOptions<StaffItem>('/api/tenant/staff'),
    retry: false,
  });

  const effectiveFilters = useMemo<AnalyticsFilterState>(() => {
    const staffId = sanitizeStaffIdForAnalyticsTab(filters.staffId, filters.tab, staffQuery.data);
    return staffId === filters.staffId ? filters : { ...filters, staffId };
  }, [filters, staffQuery.data]);

  const urlPatch = useMemo(
    () => buildAnalyticsUrlPatch(rawState, effectiveFilters),
    [rawState, effectiveFilters]
  );
  const lastAppliedPatchKey = useRef('');

  useEffect(() => {
    const patchKey = JSON.stringify(urlPatch);
    if (patchKey === '{}') {
      lastAppliedPatchKey.current = '';
      return;
    }
    if (lastAppliedPatchKey.current === patchKey) {
      return;
    }
    lastAppliedPatchKey.current = patchKey;
    void setRawState(urlPatch);
  }, [urlPatch, setRawState]);

  const customDateError = getCustomDateRangeError(effectiveFilters);
  const canQuery = customDateError === null;

  const services = useMemo<TenantFilterOption[]>(
    () =>
      (servicesQuery.data ?? []).map((item) => ({
        value: item.id,
        label: formatFilterOptionLabel(`${item.serviceCode} — ${item.serviceName}`, item.status),
      })),
    [servicesQuery.data]
  );

  const staffOptions = useMemo<TenantFilterOption[]>(
    () =>
      (staffQuery.data ?? [])
        .filter((item) => effectiveFilters.tab !== 'feedback' || item.role === 'SERVICE_POINT')
        .map((item) => ({
          value: item.id,
          label: formatFilterOptionLabel(`${item.staffCode} — ${item.fullName}`, item.status),
        })),
    [staffQuery.data, effectiveFilters.tab]
  );

  const queryString = useMemo(
    () => buildAnalyticsQueryString(effectiveFilters),
    [effectiveFilters]
  );

  const cancellationsQuery = useQuery({
    queryKey: ['tenant-analytics-cancellations', tenantSlug, queryString],
    enabled: canQuery && effectiveFilters.tab === 'cancellations',
    queryFn: async () => {
      const response = await fetch(`/api/tenant/analytics/cancellations-noshows?${queryString}`, {
        cache: 'no-store',
      });
      return parseTenantAdminResponse<CancellationNoShowAnalytics>(
        response,
        CANCELLATIONS_ERROR_FALLBACK
      );
    },
    retry: false,
  });

  const performanceQuery = useQuery({
    queryKey: ['tenant-analytics-performance', tenantSlug, queryString],
    enabled: canQuery && effectiveFilters.tab === 'performance',
    queryFn: async () => {
      const response = await fetch(`/api/tenant/analytics/service-performance?${queryString}`, {
        cache: 'no-store',
      });
      return parseTenantAdminResponse<ServicePerformanceAnalytics>(
        response,
        PERFORMANCE_ERROR_FALLBACK
      );
    },
    retry: false,
  });

  const feedbackQuery = useQuery({
    queryKey: ['tenant-analytics-feedback', tenantSlug, queryString],
    enabled:
      canQuery &&
      effectiveFilters.tab === 'feedback' &&
      (!effectiveFilters.staffId || !staffQuery.isPending),
    queryFn: async () => {
      const response = await fetch(`/api/tenant/analytics/feedback-trends?${queryString}`, {
        cache: 'no-store',
      });
      return parseTenantAdminResponse<FeedbackTrendAnalytics>(
        response,
        FEEDBACK_TRENDS_ERROR_FALLBACK
      );
    },
    retry: false,
  });

  const [exportState, setExportState] = useState<{
    isExporting: boolean;
    error: AnalyticsExportError | null;
  }>({ isExporting: false, error: null });
  const [lastExportFormat, setLastExportFormat] = useState<AnalyticsExportFormat>('CSV');

  const handleTabChange = (tab: AnalyticsTab) => {
    const nextStaffId = sanitizeStaffIdForAnalyticsTab(
      effectiveFilters.staffId,
      tab,
      staffQuery.data
    );
    if (nextStaffId !== filters.staffId) {
      void setRawState({
        tab: tab === 'cancellations' ? null : tab,
        staffId: nextStaffId,
      });
      return;
    }
    void setRawState({ tab: tab === 'cancellations' ? null : tab });
  };

  const handlePresetChange = (preset: DashboardPreset) => {
    if (preset === 'CUSTOM') {
      void setRawState({ preset: 'CUSTOM' });
      return;
    }
    void setRawState({
      preset: preset === 'TODAY' ? null : preset,
      fromDate: null,
      toDate: null,
    });
  };

  const handleFromDateChange = (value: string) => {
    void setRawState({ fromDate: value || null });
  };

  const handleToDateChange = (value: string) => {
    void setRawState({ toDate: value || null });
  };

  const handleServiceChange = (value: string) => {
    void setRawState({ serviceId: value || null });
  };

  const handleStaffChange = (value: string) => {
    void setRawState({ staffId: value || null });
  };

  const handleExport = useCallback(
    async (format: AnalyticsExportFormat) => {
      if (customDateError !== null) {
        return;
      }

      setLastExportFormat(format);
      setExportState({ isExporting: true, error: null });

      try {
        const exportQuery = buildAnalyticsQueryString(effectiveFilters, format);
        const response = await fetch(`/api/tenant/analytics/export?${exportQuery}`, {
          cache: 'no-store',
        });

        if (response.status === 401) {
          notifyPortalSessionExpired();
          setExportState({ isExporting: false, error: null });
          return;
        }

        if (!response.ok) {
          let payload: unknown = null;
          try {
            payload = await response.json();
          } catch {
            payload = null;
          }
          setExportState({
            isExporting: false,
            error: mapExportError(response.status, readExportErrorCode(payload)),
          });
          return;
        }

        const blob = await readResponseBlob(response);
        const range = resolveAnalyticsDateRange(effectiveFilters, getTenantTodayIso());
        const filename = resolveReportFilename({
          upstreamContentDisposition: response.headers.get('content-disposition'),
          tenantCode: tenantSlug,
          fromDate: range.fromDate,
          toDate: range.toDate,
          format,
        });
        triggerBrowserDownload(blob, filename);
        setExportState({ isExporting: false, error: null });
      } catch {
        setExportState({ isExporting: false, error: mapExportError(0) });
      }
    },
    [customDateError, effectiveFilters, tenantSlug]
  );

  const retryExport = useCallback(() => {
    void handleExport(lastExportFormat);
  }, [handleExport, lastExportFormat]);

  const retryExportCsv = useCallback(() => {
    void handleExport('CSV');
  }, [handleExport]);

  const cancellationsErrorMessage = readQueryErrorMessage(
    cancellationsQuery.error,
    CANCELLATIONS_ERROR_FALLBACK
  );
  const performanceErrorMessage = readQueryErrorMessage(
    performanceQuery.error,
    PERFORMANCE_ERROR_FALLBACK
  );
  const feedbackErrorMessage = readQueryErrorMessage(
    feedbackQuery.error,
    FEEDBACK_TRENDS_ERROR_FALLBACK
  );

  return (
    <Tabs
      value={effectiveFilters.tab}
      activationMode="manual"
      onValueChange={(nextValue) => {
        const matched = ANALYTICS_TABS.find((tab) => tab === nextValue);
        if (matched) {
          handleTabChange(matched);
        }
      }}
      className="space-y-5"
    >
      <AnalyticsToolbar
        filters={effectiveFilters}
        dateError={customDateError}
        isExporting={exportState.isExporting}
        services={services}
        staffOptions={staffOptions}
        onTabChange={handleTabChange}
        onPresetChange={handlePresetChange}
        onFromDateChange={handleFromDateChange}
        onToDateChange={handleToDateChange}
        onServiceChange={handleServiceChange}
        onStaffChange={handleStaffChange}
        onExport={(format) => {
          void handleExport(format);
        }}
      />

      {exportState.error && (
        <ExportErrorSurface
          error={exportState.error}
          onRetryCsv={retryExportCsv}
          onRetry={retryExport}
        />
      )}

      <TabsContent value="cancellations" className="space-y-5">
        <CancellationsTab
          analytics={cancellationsQuery.data}
          isLoading={cancellationsQuery.isLoading}
          errorMessage={cancellationsErrorMessage}
          onRetry={() => void cancellationsQuery.refetch()}
          isRetrying={cancellationsQuery.isFetching}
        />
      </TabsContent>

      <TabsContent value="performance" className="space-y-5">
        <PerformanceTab
          analytics={performanceQuery.data}
          isLoading={performanceQuery.isLoading}
          errorMessage={performanceErrorMessage}
          onRetry={() => void performanceQuery.refetch()}
          isRetrying={performanceQuery.isFetching}
        />
      </TabsContent>

      <TabsContent value="feedback" className="space-y-5">
        <FeedbackTab
          analytics={feedbackQuery.data}
          isLoading={feedbackQuery.isLoading}
          errorMessage={feedbackErrorMessage}
          onRetry={() => void feedbackQuery.refetch()}
          isRetrying={feedbackQuery.isFetching}
        />
      </TabsContent>
    </Tabs>
  );
}
