'use client';

import { useQuery } from '@tanstack/react-query';
import { parseAsBoolean, parseAsNumberLiteral, useQueryStates } from 'nuqs';
import { useEffect, useMemo } from 'react';

import type { ServiceItem } from '@/features/tenant-admin/services/service-catalog.schema';
import type { StaffItem } from '@/features/tenant-admin/staff/staff-directory.schema';
import {
  NUQS_OPTIONS,
  fetchAllPaginatedOptions,
  formatFilterOptionLabel,
  readQueryErrorMessage,
} from '@/features/tenant-admin/shared/tenant-admin-helpers';
import { parseTenantAdminResponse } from '@/features/tenant-admin/tenant-admin-api';
import { tenantAdminQueryKeys } from '@/features/tenant-admin/tenant-admin-query-keys';
import { clampPage, type PageSize, type PaginatedResult } from '@/lib/bff/pagination';
import {
  parseAsIsoDateString,
  parseAsPage,
  parseAsPageSize,
  parseAsTrimmedString,
  useCanonicalizeQueryState,
} from '@/lib/nuqs/admin-parsers';

import { FeedbackFilterToolbar } from './feedback-filters';
import {
  FEEDBACK_LIST_ERROR_FALLBACK,
  FEEDBACK_SUMMARY_ERROR_FALLBACK,
  buildFeedbackFilterQueryString,
  buildFeedbackListQueryString,
  getFeedbackDateRangeError,
  type FeedbackFilterState,
} from './feedback-model';
import { FeedbackSummaryStrip } from './feedback-summary-strip';
import { FeedbackTable } from './feedback-table';
import {
  FEEDBACK_RATING_SCORES,
  type FeedbackItem,
  type FeedbackSummaryResponse,
} from './feedback.schema';

const feedbackQueryParsers = {
  ratingScore: parseAsNumberLiteral(FEEDBACK_RATING_SCORES),
  negativeOnly: parseAsBoolean.withDefault(false),
  serviceId: parseAsTrimmedString,
  providerId: parseAsTrimmedString,
  fromDate: parseAsIsoDateString,
  toDate: parseAsIsoDateString,
  page: parseAsPage,
  size: parseAsPageSize,
};

export interface TenantFeedbackScreenProps {
  tenantSlug: string;
}

/**
 * Tenant Administrator Customer Feedback monitor at `/<tenantSlug>/tenant/feedback`.
 * Synchronizes filter `nuqs` URL state across the summary KPI strip and the
 * paginated feedback table, enforces both-or-none date ranges, and clamps the
 * 1-based page to `[1, totalPages]` after load.
 */
export function TenantFeedbackScreen({ tenantSlug }: TenantFeedbackScreenProps) {
  const [filters, setFilters] = useQueryStates(feedbackQueryParsers, NUQS_OPTIONS);
  useCanonicalizeQueryState(feedbackQueryParsers, filters, setFilters);

  const dateError = getFeedbackDateRangeError(filters);
  const canQuery = dateError === null;

  const servicesQuery = useQuery({
    queryKey: tenantAdminQueryKeys.feedbackServiceOptions(tenantSlug),
    queryFn: () => fetchAllPaginatedOptions<ServiceItem>('/api/tenant/services'),
    retry: false,
  });

  const providersQuery = useQuery({
    queryKey: tenantAdminQueryKeys.feedbackProviderOptions(tenantSlug),
    queryFn: () =>
      fetchAllPaginatedOptions<StaffItem>('/api/tenant/staff', { role: 'SERVICE_POINT' }),
    retry: false,
  });

  const serviceOptions = useMemo(
    () =>
      (servicesQuery.data ?? []).map((item) => ({
        value: item.id,
        label: formatFilterOptionLabel(`${item.serviceCode} — ${item.serviceName}`, item.status),
      })),
    [servicesQuery.data]
  );

  const providerOptions = useMemo(
    () =>
      (providersQuery.data ?? []).map((item) => ({
        value: item.id,
        label: formatFilterOptionLabel(`${item.staffCode} — ${item.fullName}`, item.status),
      })),
    [providersQuery.data]
  );

  const filterQueryString = useMemo(() => buildFeedbackFilterQueryString(filters), [filters]);
  const listQueryString = useMemo(() => buildFeedbackListQueryString(filters), [filters]);

  const summaryQuery = useQuery({
    queryKey: ['tenant-feedback-summary', tenantSlug, filterQueryString],
    enabled: canQuery,
    queryFn: async () => {
      const path = filterQueryString
        ? `/api/tenant/feedbacks/summary?${filterQueryString}`
        : '/api/tenant/feedbacks/summary';
      const response = await fetch(path, { cache: 'no-store' });
      return parseTenantAdminResponse<FeedbackSummaryResponse>(
        response,
        FEEDBACK_SUMMARY_ERROR_FALLBACK
      );
    },
    retry: false,
  });

  const listQuery = useQuery({
    queryKey: ['tenant-feedback-list', tenantSlug, listQueryString],
    enabled: canQuery,
    queryFn: async () => {
      const response = await fetch(`/api/tenant/feedbacks?${listQueryString}`, {
        cache: 'no-store',
      });
      return parseTenantAdminResponse<PaginatedResult<FeedbackItem>>(
        response,
        FEEDBACK_LIST_ERROR_FALLBACK
      );
    },
    retry: false,
  });

  useEffect(() => {
    const result = listQuery.data;
    if (!result) {
      return;
    }
    const clampedPage = clampPage(filters.page, result.totalPages);
    if (clampedPage !== filters.page) {
      void setFilters({ page: clampedPage });
    }
  }, [listQuery.data, filters.page, setFilters]);

  const updateFilters = (patch: Partial<FeedbackFilterState>) => {
    void setFilters({ ...patch, page: 1 });
  };

  const handlePageChange = (nextPage: number) => {
    void setFilters({ page: nextPage });
  };

  const handleSizeChange = (nextSize: PageSize) => {
    void setFilters({
      size: nextSize,
      page: 1,
    });
  };

  const summaryErrorMessage = readQueryErrorMessage(
    summaryQuery.error,
    FEEDBACK_SUMMARY_ERROR_FALLBACK
  );
  const listErrorMessage = readQueryErrorMessage(listQuery.error, FEEDBACK_LIST_ERROR_FALLBACK);

  return (
    <div className="space-y-5">
      <FeedbackFilterToolbar
        filters={filters}
        dateError={dateError}
        services={serviceOptions}
        providers={providerOptions}
        onRatingScoreChange={(value) => updateFilters({ ratingScore: value })}
        onNegativeOnlyToggle={() => updateFilters({ negativeOnly: !filters.negativeOnly })}
        onServiceChange={(value) => updateFilters({ serviceId: value || null })}
        onProviderChange={(value) => updateFilters({ providerId: value || null })}
        onFromDateChange={(value) => updateFilters({ fromDate: value || null })}
        onToDateChange={(value) => updateFilters({ toDate: value || null })}
      />

      <FeedbackSummaryStrip
        summary={summaryQuery.data}
        isLoading={summaryQuery.isLoading}
        errorMessage={summaryErrorMessage}
        onRetry={() => void summaryQuery.refetch()}
        isRetrying={summaryQuery.isFetching}
      />

      <FeedbackTable
        data={listQuery.data}
        isLoading={listQuery.isLoading}
        errorMessage={listErrorMessage}
        onRetry={() => void listQuery.refetch()}
        isRetrying={listQuery.isFetching}
        page={filters.page}
        size={filters.size}
        onPageChange={handlePageChange}
        onSizeChange={handleSizeChange}
      />
    </div>
  );
}
