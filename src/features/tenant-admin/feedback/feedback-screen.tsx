'use client';

import { useQuery } from '@tanstack/react-query';
import { parseAsString, useQueryStates } from 'nuqs';
import { useEffect, useMemo, useRef } from 'react';

import type { ServiceItem } from '@/features/tenant-admin/services/service-catalog.schema';
import type { StaffItem } from '@/features/tenant-admin/staff/staff-directory.schema';
import {
  parseTenantAdminResponse,
  TenantAdminApiError,
} from '@/features/tenant-admin/tenant-admin-api';
import {
  DEFAULT_PAGE_SIZE,
  clampPage,
  type PageSize,
  type PaginatedResult,
} from '@/lib/bff/pagination';

import { FeedbackFilterToolbar } from './feedback-filters';
import {
  FEEDBACK_LIST_ERROR_FALLBACK,
  FEEDBACK_SUMMARY_ERROR_FALLBACK,
  buildFeedbackFilterQueryString,
  buildFeedbackListQueryString,
  buildFeedbackUrlPatch,
  getFeedbackDateRangeError,
  parseFeedbackFilterState,
  type RawFeedbackUrlState,
} from './feedback-model';
import { FeedbackSummaryStrip } from './feedback-summary-strip';
import { FeedbackTable } from './feedback-table';
import type { FeedbackItem, FeedbackSummaryResponse } from './feedback.schema';

const feedbackQueryParsers = {
  ratingScore: parseAsString,
  negativeOnly: parseAsString,
  serviceId: parseAsString,
  providerId: parseAsString,
  fromDate: parseAsString,
  toDate: parseAsString,
  page: parseAsString,
  size: parseAsString,
};

const NUQS_OPTIONS = {
  history: 'replace' as const,
  shallow: true,
  clearOnDefault: true,
};

function readQueryErrorMessage(error: unknown, fallback: string): string | null {
  if (error instanceof TenantAdminApiError) {
    return error.message;
  }
  if (error) {
    return fallback;
  }
  return null;
}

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
  const [rawState, setRawState] = useQueryStates(feedbackQueryParsers, NUQS_OPTIONS);
  const filters = useMemo(() => parseFeedbackFilterState(rawState), [rawState]);
  const urlPatch = useMemo(() => buildFeedbackUrlPatch(rawState, filters), [rawState, filters]);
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

  const dateError = getFeedbackDateRangeError(filters);
  const canQuery = dateError === null;

  const servicesQuery = useQuery({
    queryKey: ['tenant-feedback-service-options', tenantSlug],
    queryFn: async () => {
      const response = await fetch('/api/tenant/services?status=ACTIVE&size=100&page=1', {
        cache: 'no-store',
      });
      return parseTenantAdminResponse<PaginatedResult<ServiceItem>>(response);
    },
    retry: false,
  });

  const providersQuery = useQuery({
    queryKey: ['tenant-feedback-provider-options', tenantSlug],
    queryFn: async () => {
      const response = await fetch('/api/tenant/staff?status=ACTIVE&size=100&page=1', {
        cache: 'no-store',
      });
      return parseTenantAdminResponse<PaginatedResult<StaffItem>>(response);
    },
    retry: false,
  });

  const serviceOptions = useMemo(
    () =>
      (servicesQuery.data?.items ?? []).map((item) => ({
        value: item.id,
        label: `${item.serviceCode} — ${item.serviceName}`,
      })),
    [servicesQuery.data]
  );

  const providerOptions = useMemo(
    () =>
      (providersQuery.data?.items ?? []).map((item) => ({
        value: item.id,
        label: `${item.staffCode} — ${item.fullName}`,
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
      void setRawState({ page: clampedPage <= 1 ? null : String(clampedPage) });
    }
  }, [listQuery.data, filters.page, setRawState]);

  const updateFilters = (patch: Partial<RawFeedbackUrlState>) => {
    void setRawState({ ...patch, page: null });
  };

  const handlePageChange = (nextPage: number) => {
    void setRawState({ page: nextPage <= 1 ? null : String(nextPage) });
  };

  const handleSizeChange = (nextSize: PageSize) => {
    void setRawState({
      size: nextSize === DEFAULT_PAGE_SIZE ? null : String(nextSize),
      page: null,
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
        onRatingScoreChange={(value) =>
          updateFilters({ ratingScore: value === null ? null : String(value) })
        }
        onNegativeOnlyToggle={() =>
          updateFilters({ negativeOnly: filters.negativeOnly ? null : 'true' })
        }
        onServiceChange={(value) => updateFilters({ serviceId: value || null })}
        onProviderChange={(value) => updateFilters({ providerId: value || null })}
        onFromDateChange={(value) => updateFilters({ fromDate: value || null })}
        onToDateChange={(value) => updateFilters({ toDate: value || null })}
      />

      <FeedbackSummaryStrip
        summary={summaryQuery.data}
        isLoading={summaryQuery.isLoading}
        errorMessage={summaryErrorMessage}
      />

      <FeedbackTable
        data={listQuery.data}
        isLoading={listQuery.isLoading}
        errorMessage={listErrorMessage}
        page={filters.page}
        size={filters.size}
        onPageChange={handlePageChange}
        onSizeChange={handleSizeChange}
      />
    </div>
  );
}
