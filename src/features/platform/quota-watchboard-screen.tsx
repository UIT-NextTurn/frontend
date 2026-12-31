'use client';

import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import Link from 'next/link';
import { parseAsStringLiteral, useQueryStates } from 'nuqs';
import { useEffect, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { DataTable, DataTableCaption, DataTableHead } from '@/components/ui/data-table';
import { QueryErrorBanner } from '@/components/ui/query-error-banner';
import { SemanticStatusBadge } from '@/components/ui/semantic-status-badge';
import { TableSkeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { notifyPortalSessionExpired } from '@/features/auth/portal-session-guard';
import { formatQuotaLimit } from '@/features/platform/quota-preset';
import type { TenantStatus } from '@/features/platform/tenant.types';
import { clampPage, normalizePageSize, PAGE_SIZE_OPTIONS } from '@/lib/bff/pagination';
import {
  NUQS_OPTIONS,
  parseAsPage,
  parseAsPageSize,
  useCanonicalizeQueryState,
} from '@/lib/nuqs/admin-parsers';
import { cn } from '@/lib/utils';

const QUOTA_WATCHBOARD_FILTERS = ['ALL', 'TICKET_EXCEEDED', 'STAFF_WARNING'] as const;
export type QuotaWatchboardFilter = (typeof QUOTA_WATCHBOARD_FILTERS)[number];
export type QuotaAlertLevel = 'UNLIMITED' | 'NORMAL' | 'WARNING' | 'CRITICAL';

const quotaWatchboardQueryParsers = {
  filter: parseAsStringLiteral(QUOTA_WATCHBOARD_FILTERS).withDefault('ALL'),
  page: parseAsPage,
  size: parseAsPageSize,
};

export interface TenantQuotaUsageRow {
  tenantId: string;
  tenantCode: string;
  tenantName: string;
  status: TenantStatus;
  dailyTicketsUsed: number;
  dailyTicketQuota: number;
  ticketUsagePercentage: number;
  activeStaffCount: number;
  maxStaffQuota: number;
  staffUsagePercentage: number;
  activeServicesCount: number;
  maxServicesQuota: number;
  quotaExceeded: boolean;
  alertLevel: QuotaAlertLevel;
}

export interface TenantQuotaMonitoringResponse {
  generatedAt: string;
  filter: QuotaWatchboardFilter;
  totalTenants: number;
  warningCount: number;
  criticalCount: number;
  tenants: TenantQuotaUsageRow[];
}

const FILTER_TABS: ReadonlyArray<{ value: QuotaWatchboardFilter; label: string }> = [
  { value: 'ALL', label: 'Tất cả' },
  { value: 'TICKET_EXCEEDED', label: 'Vượt hạn ngạch vé' },
  { value: 'STAFF_WARNING', label: 'Cảnh báo nhân sự' },
];

type ClientSortKey = 'tenantName' | 'ticketUsagePercentage' | 'staffUsagePercentage';

/** Queue Ticket Quota alert uses the ticket-only `quotaExceeded` flag from the backend. */
function getTicketAlertLevel(row: TenantQuotaUsageRow): QuotaAlertLevel {
  if (row.dailyTicketQuota <= 0) {
    return 'UNLIMITED';
  }
  if (row.quotaExceeded || row.ticketUsagePercentage >= 100) {
    return 'CRITICAL';
  }
  if (row.ticketUsagePercentage >= 85) {
    return 'WARNING';
  }
  return 'NORMAL';
}

/** Tenant Staff Quota alert ignores `quotaExceeded`, which the backend scopes to tickets. */
function getStaffAlertLevel(row: TenantQuotaUsageRow): QuotaAlertLevel {
  if (row.maxStaffQuota <= 0) {
    return 'UNLIMITED';
  }
  if (row.staffUsagePercentage >= 100) {
    return 'CRITICAL';
  }
  if (row.staffUsagePercentage >= 90) {
    return 'WARNING';
  }
  return 'NORMAL';
}

function getBarColorClass(alertLevel: QuotaAlertLevel): string {
  if (alertLevel === 'CRITICAL') {
    return 'bg-nt-crimson-ink';
  }
  if (alertLevel === 'WARNING') {
    return 'bg-nt-amber-ink';
  }
  return 'bg-nt-brand';
}

function getQuotaStatusMeta(alertLevel: QuotaAlertLevel): {
  label: string;
  textClassName: string;
} {
  if (alertLevel === 'CRITICAL') {
    return { label: 'Vượt ngưỡng', textClassName: 'text-nt-crimson-ink' };
  }
  if (alertLevel === 'WARNING') {
    return { label: 'Cảnh báo', textClassName: 'text-nt-amber-ink' };
  }
  if (alertLevel === 'UNLIMITED') {
    return { label: 'Không giới hạn', textClassName: 'text-nt-ink-muted' };
  }
  return { label: 'Bình thường', textClassName: 'text-nt-brand' };
}

/**
 * Platform Quota Watchboard (`/admin/quotas`, Ticket 06) with client-side pagination.
 * Persists `filter=ALL|TICKET_EXCEEDED|STAFF_WARNING`, `page`, and `size` in URL via `nuqs`,
 * performs client-side keyword search, sorting, and pagination over returned rows,
 * renders `-` for non-active rows, renders any non-positive quota limit as
 * `Không giới hạn` with a neutral full bar, evaluates Queue Ticket and Tenant
 * Staff alerts independently per metric, and deep-links `Điều chỉnh` to
 * `/admin/tenants?tenant=<id>&drawer=quotas`.
 */
export function QuotaWatchboardScreen() {
  const [urlState, setUrlState] = useQueryStates(quotaWatchboardQueryParsers, NUQS_OPTIONS);
  const { filter, page: rawPage, size } = urlState;
  useCanonicalizeQueryState(quotaWatchboardQueryParsers, urlState, setUrlState);

  const [keyword, setKeyword] = useState('');
  const [sortKey, setSortKey] = useState<ClientSortKey>('ticketUsagePercentage');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const { data, isLoading, isError, isFetching, refetch } = useQuery<TenantQuotaMonitoringResponse>(
    {
      queryKey: ['platform', 'quotas', filter],
      queryFn: async () => {
        const response = await fetch(`/api/admin/quotas?filter=${encodeURIComponent(filter)}`, {
          cache: 'no-store',
        });
        if (response.status === 401) {
          notifyPortalSessionExpired();
        }
        if (!response.ok) {
          throw new Error('Không thể tải bảng theo dõi hạn ngạch.');
        }
        const payload = (await response.json()) as {
          success: true;
          data: TenantQuotaMonitoringResponse;
        };
        return payload.data;
      },
    }
  );

  const filteredAndSortedRows = useMemo(() => {
    const rows = data?.tenants ?? [];
    const normalizedQuery = keyword.trim().toLowerCase();
    const matched = normalizedQuery
      ? rows.filter(
          (row) =>
            row.tenantName.toLowerCase().includes(normalizedQuery) ||
            row.tenantCode.toLowerCase().includes(normalizedQuery)
        )
      : rows;

    return [...matched].sort((left, right) => {
      const leftActive = left.status === 'ACTIVE';
      const rightActive = right.status === 'ACTIVE';
      if (leftActive !== rightActive) {
        return leftActive ? -1 : 1;
      }
      if (!leftActive && !rightActive) {
        return left.tenantName.localeCompare(right.tenantName, 'vi');
      }
      if (sortKey === 'tenantName') {
        const cmp = left.tenantName.localeCompare(right.tenantName, 'vi');
        return sortDir === 'asc' ? cmp : -cmp;
      }
      const isTicketSort = sortKey === 'ticketUsagePercentage';
      const leftFinite = isTicketSort ? left.dailyTicketQuota !== -1 : left.maxStaffQuota !== -1;
      const rightFinite = isTicketSort ? right.dailyTicketQuota !== -1 : right.maxStaffQuota !== -1;
      if (leftFinite !== rightFinite) {
        return leftFinite ? -1 : 1;
      }
      if (leftFinite && rightFinite) {
        const diff = left[sortKey] - right[sortKey];
        if (diff !== 0) {
          return sortDir === 'asc' ? diff : -diff;
        }
      } else {
        const leftUsed = isTicketSort ? left.dailyTicketsUsed : left.activeStaffCount;
        const rightUsed = isTicketSort ? right.dailyTicketsUsed : right.activeStaffCount;
        const diff = leftUsed - rightUsed;
        if (diff !== 0) {
          return sortDir === 'asc' ? diff : -diff;
        }
      }
      return left.tenantName.localeCompare(right.tenantName, 'vi');
    });
  }, [data, keyword, sortKey, sortDir]);

  const totalElements = filteredAndSortedRows.length;
  const totalPages = Math.max(1, Math.ceil(totalElements / size));
  const page = clampPage(rawPage, totalPages);

  useEffect(() => {
    if (data && rawPage !== page) {
      void setUrlState({ page });
    }
  }, [data, rawPage, page, setUrlState]);

  const startIndex = (page - 1) * size;
  const paginatedRows = useMemo(
    () => filteredAndSortedRows.slice(startIndex, startIndex + size),
    [filteredAndSortedRows, startIndex, size]
  );

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-nt-ink">Giám sát hạn ngạch toàn nền tảng</h1>
        <p className="text-sm text-nt-ink-muted">
          Theo dõi mức sử dụng phiếu thứ tự trong ngày, nhân sự và dịch vụ theo từng cơ sở.
        </p>
      </div>

      {/* Platform-wide pre-filter alert summary */}
      <section
        aria-label="Tổng hợp cảnh báo toàn nền tảng"
        className="grid grid-cols-1 divide-y divide-nt-rule rounded-nt-pane border border-nt-rule bg-nt-platform-surface sm:grid-cols-3 sm:divide-x sm:divide-y-0"
      >
        <div className="p-4">
          <p className="text-xs font-semibold text-nt-ink-muted">Tổng cơ sở theo dõi</p>
          <p className="font-tabular mt-1 text-xl font-bold text-nt-ink">
            {data ? data.totalTenants : '—'}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs font-semibold text-nt-ink-muted">Cảnh báo toàn nền tảng</p>
          <p className="font-tabular mt-1 text-xl font-bold text-nt-amber-ink">
            {data ? data.warningCount : '—'}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs font-semibold text-nt-ink-muted">Vượt ngưỡng toàn nền tảng</p>
          <p className="font-tabular mt-1 text-xl font-bold text-nt-crimson-ink">
            {data ? data.criticalCount : '—'}
          </p>
        </div>
      </section>

      {/* Filter Tabs + Client Search & Sort */}
      <Tabs
        value={filter}
        activationMode="manual"
        onValueChange={(nextValue) => {
          void setUrlState({
            filter: nextValue as QuotaWatchboardFilter,
            page: 1,
          });
        }}
        className="space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList aria-label="Lọc bảng hạn ngạch" className="flex flex-wrap gap-2">
            {FILTER_TABS.map((tab) => (
              <TabsTrigger
                key={tab.value}
                value={tab.value}
                className="border border-nt-rule-strong bg-nt-platform-surface px-3 py-2 text-xs text-nt-ink-muted hover:bg-nt-well hover:text-nt-ink focus-visible:outline-nt-focus-ring-platform data-[state=active]:border-nt-platform-accent data-[state=active]:bg-nt-platform-accent data-[state=active]:text-nt-on-brand data-[state=active]:hover:bg-nt-platform-accent-strong"
              >
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-nt-ink-subtle"
                aria-hidden="true"
              />
              <input
                type="search"
                value={keyword}
                onChange={(e) => {
                  setKeyword(e.target.value);
                  void setUrlState({ page: 1 });
                }}
                placeholder="Lọc nhanh tên hoặc mã cơ sở..."
                aria-label="Lọc nhanh cơ sở"
                className="h-9 rounded-nt-control border border-nt-rule-strong bg-nt-platform-surface pr-3 pl-9 text-xs placeholder:text-nt-ink-subtle"
              />
            </div>

            <select
              aria-label="Sắp xếp hạn ngạch"
              value={sortKey}
              onChange={(e) => {
                setSortKey(e.target.value as ClientSortKey);
                void setUrlState({ page: 1 });
              }}
              className="h-9 rounded-nt-control border border-nt-rule-strong bg-nt-platform-surface px-2.5 text-xs font-semibold"
            >
              <option value="ticketUsagePercentage">% sử dụng vé</option>
              <option value="staffUsagePercentage">% sử dụng nhân sự</option>
              <option value="tenantName">Tên cơ sở</option>
            </select>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
                void setUrlState({ page: 1 });
              }}
              className="h-9 min-h-0 bg-nt-platform-surface text-xs"
            >
              {sortDir === 'asc' ? 'Tăng dần' : 'Giảm dần'}
            </Button>

            <select
              aria-label="Số dòng mỗi trang"
              value={size}
              onChange={(e) => {
                void setUrlState({
                  size: normalizePageSize(Number(e.target.value)),
                  page: 1,
                });
              }}
              className="font-tabular h-9 rounded-nt-control border border-nt-rule-strong bg-nt-platform-surface px-2.5 text-xs font-semibold text-nt-ink"
            >
              {PAGE_SIZE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt} / trang
                </option>
              ))}
            </select>
          </div>
        </div>

        <TabsContent value={filter} className="space-y-5">
          <p className="font-tabular text-xs text-nt-ink-muted">
            {totalPages > 1 && paginatedRows.length > 0
              ? `Đang hiển thị ${startIndex + 1}–${startIndex + paginatedRows.length} / ${totalElements} cơ sở (Trang ${page}/${totalPages})`
              : `Đang hiển thị ${totalElements} cơ sở`}
          </p>

          {isError ? (
            <QueryErrorBanner
              message="Không thể tải bảng giám sát hạn ngạch. Vui lòng thử lại sau."
              onRetry={() => void refetch()}
              isRetrying={isFetching}
            />
          ) : null}

          {/* Paginated Table */}
          <div className="overflow-x-auto rounded-nt-pane border border-nt-rule bg-nt-platform-surface">
            <DataTable>
              <DataTableCaption>Bảng giám sát hạn ngạch cơ sở toàn nền tảng</DataTableCaption>
              <thead>
                <tr className="border-b border-nt-rule bg-nt-well text-xs font-semibold text-nt-ink-muted">
                  <DataTableHead sortDirection={sortKey === 'tenantName' ? sortDir : 'none'}>
                    Cơ sở
                  </DataTableHead>
                  <DataTableHead>Trạng thái</DataTableHead>
                  <DataTableHead
                    sortDirection={sortKey === 'ticketUsagePercentage' ? sortDir : 'none'}
                  >
                    Vé trong ngày
                  </DataTableHead>
                  <DataTableHead
                    sortDirection={sortKey === 'staffUsagePercentage' ? sortDir : 'none'}
                  >
                    Nhân sự
                  </DataTableHead>
                  <DataTableHead className="text-right">Dịch vụ</DataTableHead>
                  <DataTableHead className="text-right">Thao tác</DataTableHead>
                </tr>
              </thead>
              <tbody className="divide-y divide-nt-rule">
                {isLoading ? (
                  <tr>
                    <td colSpan={6} className="p-0">
                      <TableSkeleton
                        rows={5}
                        columns={6}
                        showHeader={false}
                        surface="bare"
                        label="Đang tải dữ liệu hạn ngạch..."
                      />
                    </td>
                  </tr>
                ) : paginatedRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-nt-ink-muted">
                      Không có cơ sở nào phù hợp.
                    </td>
                  </tr>
                ) : (
                  paginatedRows.map((row) => {
                    const isActive = row.status === 'ACTIVE';
                    const ticketAlertLevel = getTicketAlertLevel(row);
                    const staffAlertLevel = getStaffAlertLevel(row);
                    const isUnlimitedTickets = ticketAlertLevel === 'UNLIMITED';
                    const isUnlimitedStaff = staffAlertLevel === 'UNLIMITED';
                    const clampedTicketPct = Math.min(100, Math.max(0, row.ticketUsagePercentage));
                    const clampedStaffPct = Math.min(100, Math.max(0, row.staffUsagePercentage));
                    const roundedTicketPct = Math.round(row.ticketUsagePercentage);
                    const roundedStaffPct = Math.round(row.staffUsagePercentage);
                    const ticketBarColor = getBarColorClass(ticketAlertLevel);
                    const ticketStatusMeta = getQuotaStatusMeta(ticketAlertLevel);
                    const staffBarColor = getBarColorClass(staffAlertLevel);
                    const staffStatusMeta = getQuotaStatusMeta(staffAlertLevel);

                    return (
                      <tr key={row.tenantId} data-quota-row={row.tenantCode}>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-nt-ink">{row.tenantName}</p>
                          <p className="font-mono text-xs text-nt-ink-muted">{row.tenantCode}</p>
                        </td>
                        <td className="px-4 py-3">
                          <SemanticStatusBadge status={row.status} />
                        </td>
                        <td className="px-4 py-3 align-top">
                          {!isActive ? (
                            <span className="font-tabular text-nt-ink-subtle">-</span>
                          ) : isUnlimitedTickets ? (
                            <div className="w-44 space-y-1">
                              <div className="flex justify-between text-xs">
                                <span className="font-tabular">{row.dailyTicketsUsed}</span>
                                <span className="font-semibold text-nt-ink-muted">
                                  Không giới hạn
                                </span>
                              </div>
                              <div
                                role="progressbar"
                                aria-label={`Hạn ngạch vé trong ngày của ${row.tenantName}`}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={0}
                                aria-valuetext={`${row.dailyTicketsUsed} vé — Không giới hạn`}
                                className="h-2 w-full overflow-hidden rounded-full bg-nt-well"
                              >
                                <div
                                  data-unlimited-bar="true"
                                  className="h-full w-full bg-nt-rule-strong"
                                />
                              </div>
                            </div>
                          ) : (
                            <div className="w-44 space-y-1">
                              <div className="flex justify-between text-xs">
                                <span className="font-tabular">
                                  {row.dailyTicketsUsed} / {formatQuotaLimit(row.dailyTicketQuota)}
                                </span>
                                <span className="font-tabular font-semibold">
                                  {roundedTicketPct}%
                                </span>
                              </div>
                              <div
                                role="progressbar"
                                aria-label={`Hạn ngạch vé trong ngày của ${row.tenantName}`}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={Math.round(clampedTicketPct)}
                                aria-valuetext={`${row.dailyTicketsUsed} / ${formatQuotaLimit(row.dailyTicketQuota)} (${roundedTicketPct}%) — ${ticketStatusMeta.label}`}
                                className="h-2 w-full overflow-hidden rounded-full bg-nt-well"
                              >
                                <div
                                  className={cn('h-full rounded-full', ticketBarColor)}
                                  style={{ width: `${clampedTicketPct}%` }}
                                />
                              </div>
                              <p
                                className={cn(
                                  'text-[11px] font-semibold',
                                  ticketStatusMeta.textClassName
                                )}
                              >
                                {ticketStatusMeta.label}
                              </p>
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 align-top">
                          {!isActive ? (
                            <span className="font-tabular text-nt-ink-subtle">-</span>
                          ) : isUnlimitedStaff ? (
                            <div className="w-40 space-y-1">
                              <div className="flex justify-between text-xs">
                                <span className="font-tabular">{row.activeStaffCount}</span>
                                <span className="font-semibold text-nt-ink-muted">
                                  Không giới hạn
                                </span>
                              </div>
                              <div
                                role="progressbar"
                                aria-label={`Hạn ngạch nhân sự của ${row.tenantName}`}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={0}
                                aria-valuetext={`${row.activeStaffCount} nhân sự — Không giới hạn`}
                                className="h-2 w-full overflow-hidden rounded-full bg-nt-well"
                              >
                                <div
                                  data-unlimited-bar="true"
                                  className="h-full w-full bg-nt-rule-strong"
                                />
                              </div>
                            </div>
                          ) : (
                            <div className="w-40 space-y-1">
                              <div className="flex justify-between text-xs">
                                <span className="font-tabular">
                                  {row.activeStaffCount} / {formatQuotaLimit(row.maxStaffQuota)}
                                </span>
                                <span className="font-tabular font-semibold">
                                  {roundedStaffPct}%
                                </span>
                              </div>
                              <div
                                role="progressbar"
                                aria-label={`Hạn ngạch nhân sự của ${row.tenantName}`}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={Math.round(clampedStaffPct)}
                                aria-valuetext={`${row.activeStaffCount} / ${formatQuotaLimit(row.maxStaffQuota)} (${roundedStaffPct}%) — ${staffStatusMeta.label}`}
                                className="h-2 w-full overflow-hidden rounded-full bg-nt-well"
                              >
                                <div
                                  className={cn('h-full rounded-full', staffBarColor)}
                                  style={{ width: `${clampedStaffPct}%` }}
                                />
                              </div>
                              <p
                                className={cn(
                                  'text-[11px] font-semibold',
                                  staffStatusMeta.textClassName
                                )}
                              >
                                {staffStatusMeta.label}
                              </p>
                            </div>
                          )}
                        </td>
                        <td className="font-tabular px-4 py-3 text-right">
                          {!isActive
                            ? '-'
                            : `${row.activeServicesCount} / ${formatQuotaLimit(row.maxServicesQuota)}`}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {isActive ? (
                            <Link
                              href={`/admin/tenants?tenant=${encodeURIComponent(row.tenantId)}&drawer=quotas`}
                              className="inline-flex min-h-8 items-center rounded-nt-control border border-nt-platform-accent px-3 text-xs font-semibold text-nt-platform-accent hover:bg-nt-platform-accent-wash"
                            >
                              Điều chỉnh
                            </Link>
                          ) : (
                            <span className="text-xs text-nt-ink-subtle">-</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </DataTable>
          </div>

          {/* Pagination Footer */}
          <div className="flex items-center justify-between text-xs text-nt-ink-muted">
            <span className="font-tabular">
              Tổng số: {totalElements} cơ sở · Trang {page}/{totalPages}
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => void setUrlState({ page: Math.max(1, page - 1) })}
                className="bg-nt-platform-surface text-xs"
              >
                Trang trước
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => void setUrlState({ page: Math.min(totalPages, page + 1) })}
                className="bg-nt-platform-surface text-xs"
              >
                Trang sau
              </Button>
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
