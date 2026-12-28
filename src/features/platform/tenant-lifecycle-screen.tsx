'use client';

import { useQuery } from '@tanstack/react-query';
import { Plus, RefreshCw, Search } from 'lucide-react';
import { parseAsStringLiteral, useQueryStates } from 'nuqs';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  DataTable,
  DataTableCaption,
  DataTableHead,
  type DataTableSortDirection,
} from '@/components/ui/data-table';
import { useLiveAnnouncer } from '@/components/ui/live-announcer';
import { QueryErrorBanner } from '@/components/ui/query-error-banner';
import { SemanticStatusBadge } from '@/components/ui/semantic-status-badge';
import { TableSkeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { notifyPortalSessionExpired } from '@/features/auth/portal-session-guard';
import { formatQuotaLimit } from '@/features/platform/quota-preset';
import {
  ConfirmStatusDialog,
  DeleteTenantDialog,
  RejectTenantDialog,
  TenantDetailDrawer,
} from '@/features/platform/tenant-lifecycle-dialogs';
import { TenantProvisioningModal } from '@/features/platform/tenant-provisioning-modal';
import { TenantQuotaDrawer } from '@/features/platform/tenant-quota-drawer';
import type { TenantMonitoringRow } from '@/features/platform/tenant.types';
import { useTenantLifecycleMutations } from '@/features/platform/use-tenant-lifecycle-mutations';
import { normalizePageSize, PAGE_SIZE_OPTIONS, type PaginatedResult } from '@/lib/bff/pagination';
import {
  NUQS_OPTIONS,
  SEARCH_DEBOUNCE_LIMIT,
  parseAsPage,
  parseAsPageSize,
  parseAsSortDirection,
  parseAsTrimmedString,
  useCanonicalizeQueryState,
} from '@/lib/nuqs/admin-parsers';

const STATUS_VALUES = ['', 'PENDING_APPROVAL', 'ACTIVE', 'SUSPENDED', 'REJECTED'] as const;
type StatusTabValue = (typeof STATUS_VALUES)[number];

const DRAWER_MODES = ['', 'detail', 'quotas', 'provision', 'reject', 'delete'] as const;
type DrawerMode = (typeof DRAWER_MODES)[number];

const TENANT_SORT_FIELDS = ['createdAt', 'tenantName', 'tenantCode', 'status'] as const;
type TenantSortField = (typeof TENANT_SORT_FIELDS)[number];

const tenantLifecycleQueryParsers = {
  keyword: parseAsTrimmedString.withDefault(''),
  status: parseAsStringLiteral(STATUS_VALUES).withDefault(''),
  page: parseAsPage,
  size: parseAsPageSize,
  sort: parseAsStringLiteral(TENANT_SORT_FIELDS).withDefault('createdAt'),
  dir: parseAsSortDirection.withDefault('desc'),
  tenant: parseAsTrimmedString.withDefault(''),
  drawer: parseAsStringLiteral(DRAWER_MODES).withDefault(''),
};

const STATUS_TABS: ReadonlyArray<{ value: StatusTabValue; label: string }> = [
  { value: '', label: 'Tất cả' },
  { value: 'PENDING_APPROVAL', label: 'Chờ phê duyệt' },
  { value: 'ACTIVE', label: 'Hoạt động' },
  { value: 'SUSPENDED', label: 'Tạm ngưng' },
  { value: 'REJECTED', label: 'Đã từ chối' },
];

const SORT_OPTIONS: ReadonlyArray<{ value: TenantSortField; label: string }> = [
  { value: 'createdAt', label: 'Ngày tạo' },
  { value: 'tenantName', label: 'Tên cơ sở' },
  { value: 'tenantCode', label: 'Mã cơ sở' },
  { value: 'status', label: 'Trạng thái' },
];

/**
 * Tenant Lifecycle, Provisioning, Approval Orchestration, and Quota Drawer
 * screen (`/admin/tenants`, Tickets 03–05).
 */
export function TenantLifecycleScreen() {
  const [urlState, setUrlState] = useQueryStates(tenantLifecycleQueryParsers, NUQS_OPTIONS);
  const { keyword, status, page, size, sort, dir, tenant: selectedTenantId, drawer } = urlState;
  const [settledKeyword, setSettledKeyword] = useState(keyword);

  const canonicalState = useMemo(
    () => ({ ...urlState, keyword: settledKeyword }),
    [urlState, settledKeyword]
  );
  useCanonicalizeQueryState(tenantLifecycleQueryParsers, canonicalState, setUrlState);

  const handleKeywordChange = useCallback(
    (nextValue: string) => {
      void setUrlState(
        { keyword: nextValue, page: 1 },
        { limitUrlUpdates: SEARCH_DEBOUNCE_LIMIT }
      ).then((searchParams) => {
        setSettledKeyword(parseAsTrimmedString.parse(searchParams.get('keyword') ?? '') ?? '');
      });
    },
    [setUrlState]
  );

  const {
    data: listResult,
    isLoading,
    isError: isListError,
    error: listError,
    isFetching: isListFetching,
    refetch: refetchList,
  } = useQuery<PaginatedResult<TenantMonitoringRow>>({
    queryKey: ['platform', 'tenants', { keyword: settledKeyword, status, page, size, sort, dir }],
    queryFn: async () => {
      const search = new URLSearchParams({
        page: String(page),
        size: String(size),
        sort,
        dir,
      });
      if (settledKeyword) {
        search.set('keyword', settledKeyword);
      }
      if (status) {
        search.set('status', status);
      }
      const response = await fetch(`/api/admin/tenants?${search.toString()}`, {
        cache: 'no-store',
      });
      if (response.status === 401) {
        notifyPortalSessionExpired();
      }
      if (!response.ok) {
        throw new Error('Không thể tải danh sách cơ sở.');
      }
      const payload = (await response.json()) as {
        success: true;
        data: PaginatedResult<TenantMonitoringRow>;
      };
      return payload.data;
    },
  });

  // Clamp page when backend reports out-of-range page.
  useEffect(() => {
    if (listResult?.clamped && listResult.page !== page) {
      void setUrlState({ page: listResult.page });
    }
  }, [listResult, page, setUrlState]);

  // Pending badge count from limit=1 pagination total.
  const { data: pendingTotal = 0 } = useQuery<number>({
    queryKey: ['platform', 'pending-badge'],
    queryFn: async () => {
      const response = await fetch(
        '/api/admin/tenants?status=PENDING_APPROVAL&page=1&size=20&limit=1',
        { cache: 'no-store' }
      );
      if (response.status === 401) {
        notifyPortalSessionExpired();
        return 0;
      }
      if (!response.ok) {
        return 0;
      }
      const payload = (await response.json()) as {
        data?: { totalElements?: number };
      };
      return payload.data?.totalElements ?? 0;
    },
  });

  // Fetch individual tenant when deep-linked (`?tenant=<id>&drawer=...`) and not in current page.
  const tenantFromList = listResult?.items.find((item) => item.id === selectedTenantId) ?? null;

  const { data: fetchedTenant, refetch: refetchSelectedTenant } =
    useQuery<TenantMonitoringRow | null>({
      queryKey: ['platform', 'tenant', selectedTenantId],
      enabled: Boolean(selectedTenantId),
      queryFn: async () => {
        const response = await fetch(`/api/admin/tenants/${encodeURIComponent(selectedTenantId)}`, {
          cache: 'no-store',
        });
        if (response.status === 401) {
          notifyPortalSessionExpired();
          return null;
        }
        if (!response.ok) {
          return null;
        }
        const payload = (await response.json()) as { data?: TenantMonitoringRow };
        return payload.data ?? null;
      },
    });

  const activeTenant = fetchedTenant ?? tenantFromList;

  const clearDrawerQuery = useCallback(() => {
    void setUrlState({ tenant: '', drawer: '' });
  }, [setUrlState]);

  const { announce } = useLiveAnnouncer();

  const mutations = useTenantLifecycleMutations({
    selectedTenantId,
    activeTenant,
    onCloseDrawer: clearDrawerQuery,
  });

  useEffect(() => {
    if (mutations.toastMessage) {
      announce(mutations.toastMessage, 'polite');
    }
  }, [announce, mutations.toastMessage]);

  useEffect(() => {
    if (mutations.quotaWarningBanner?.message) {
      announce(mutations.quotaWarningBanner.message, 'assertive');
    }
  }, [announce, mutations.quotaWarningBanner?.message]);

  const closeDrawer = useCallback(() => {
    mutations.resetMutationErrors();
    clearDrawerQuery();
  }, [clearDrawerQuery, mutations]);

  const openTenantDrawer = useCallback(
    (tenant: TenantMonitoringRow, mode: DrawerMode) => {
      mutations.resetMutationErrors();
      void setUrlState({ tenant: tenant.id, drawer: mode });
    },
    [mutations, setUrlState]
  );

  const items = listResult?.items ?? [];
  const totalPages = Math.max(1, listResult?.totalPages ?? 1);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-nt-ink">Quản lý cơ sở</h1>
          <p className="text-sm text-nt-ink-muted">
            Phê duyệt hồ sơ đăng ký, tạo cơ sở mới, quản lý trạng thái vòng đời và hạn ngạch.
          </p>
        </div>

        <Button
          type="button"
          variant="platform"
          onClick={() => void setUrlState({ tenant: '', drawer: 'provision' })}
        >
          <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Tạo cơ sở mới</span>
        </Button>
      </div>

      {/* Outcome Toast Banner */}
      {mutations.toastMessage ? (
        <div
          role="status"
          aria-live="off"
          className="flex items-center justify-between gap-3 rounded-nt-control border border-nt-brand-border bg-nt-brand-wash px-4 py-3 text-sm font-medium text-nt-brand"
        >
          <span>{mutations.toastMessage}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => mutations.setToastMessage(null)}
            className="text-xs text-nt-brand underline hover:bg-nt-brand/10"
          >
            Đóng
          </Button>
        </div>
      ) : null}

      {/* Partial Quota Elevation Failure Warning Banner */}
      {mutations.quotaWarningBanner ? (
        <div
          role="alert"
          aria-live="off"
          data-quota-elevation-warning="true"
          className="flex flex-wrap items-center justify-between gap-3 rounded-nt-pane border border-nt-amber-border bg-nt-amber-wash p-4 text-sm text-nt-amber-ink"
        >
          <p>{mutations.quotaWarningBanner.message}</p>
          <div className="flex items-center gap-2">
            {mutations.quotaWarningBanner.retryFailed ? (
              <Button
                type="button"
                variant="platform"
                size="sm"
                onClick={() => {
                  if (!mutations.quotaWarningBanner) {
                    return;
                  }
                  void setUrlState({
                    tenant: mutations.quotaWarningBanner.tenantId,
                    drawer: 'quotas',
                  });
                }}
                className="text-xs"
              >
                Mở ngăn hạn ngạch
              </Button>
            ) : (
              <Button
                type="button"
                variant="platform"
                size="sm"
                disabled={mutations.isMutating}
                onClick={() => void mutations.handleRetryStandardQuota()}
                className="gap-1.5 text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Áp dụng hạn ngạch chuẩn</span>
              </Button>
            )}
          </div>
        </div>
      ) : null}

      {/* Page-level Action Error Banner (e.g. direct row approval failures when no modal is open) */}
      {mutations.actionError &&
      drawer !== 'reject' &&
      drawer !== 'delete' &&
      mutations.statusConfirmMode === null ? (
        <QueryErrorBanner
          message={mutations.actionError}
          onDismiss={mutations.resetMutationErrors}
          data-testid="tenant-action-error"
        />
      ) : null}

      {/* Status Tabs */}
      <Tabs
        value={status || 'ALL'}
        activationMode="manual"
        onValueChange={(nextValue) => {
          void setUrlState({
            status: (nextValue === 'ALL' ? '' : nextValue) as StatusTabValue,
            page: 1,
          });
        }}
        className="space-y-5"
      >
        <TabsList
          aria-label="Lọc cơ sở theo trạng thái"
          className="flex w-full flex-wrap items-center gap-2 border-b border-nt-rule pb-3"
        >
          {STATUS_TABS.map((tab) => {
            const tabValue = tab.value || 'ALL';
            return (
              <TabsTrigger
                key={tabValue}
                value={tabValue}
                className="border border-nt-rule-strong bg-nt-platform-surface px-3 py-2 text-xs text-nt-ink-muted hover:bg-nt-well hover:text-nt-ink focus-visible:outline-nt-focus-ring-platform data-[state=active]:border-nt-platform-accent data-[state=active]:bg-nt-platform-accent data-[state=active]:text-nt-on-brand data-[state=active]:hover:bg-nt-platform-accent-strong"
              >
                <span>{tab.label}</span>
                {tab.value === 'PENDING_APPROVAL' && pendingTotal > 0 ? (
                  <span
                    data-tab-pending-count="true"
                    className="font-tabular rounded-full bg-nt-amber-border px-1.5 py-0.5 text-[11px] font-bold text-nt-ink"
                  >
                    {pendingTotal}
                  </span>
                ) : null}
              </TabsTrigger>
            );
          })}
        </TabsList>

        <TabsContent value={status || 'ALL'} className="space-y-5">
          {/* Search & Sort Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full max-w-sm">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-nt-ink-subtle"
                aria-hidden="true"
              />
              <input
                type="search"
                value={keyword}
                onChange={(e) => handleKeywordChange(e.target.value)}
                placeholder="Tìm theo tên hoặc mã cơ sở..."
                aria-label="Tìm kiếm cơ sở"
                className="min-h-10 w-full rounded-nt-control border border-nt-rule-strong bg-nt-platform-surface pr-3 pl-9 text-sm placeholder:text-nt-ink-subtle"
              />
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label="Sắp xếp theo"
                value={sort}
                onChange={(e) => {
                  void setUrlState({
                    sort: e.target.value as TenantSortField,
                    page: 1,
                  });
                }}
                className="min-h-10 rounded-nt-control border border-nt-rule-strong bg-nt-platform-surface px-3 text-xs font-semibold text-nt-ink"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void setUrlState({ dir: dir === 'asc' ? 'desc' : 'asc' })}
                className="bg-nt-platform-surface text-xs"
              >
                {dir === 'asc' ? 'Tăng dần' : 'Giảm dần'}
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
                className="font-tabular min-h-10 rounded-nt-control border border-nt-rule-strong bg-nt-platform-surface px-2.5 text-xs font-semibold text-nt-ink"
              >
                {PAGE_SIZE_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt} / trang
                  </option>
                ))}
              </select>
            </div>
          </div>

          {isListError ? (
            <QueryErrorBanner
              message={
                listError instanceof Error && listError.message.trim().length > 0
                  ? listError.message
                  : 'Không thể tải danh sách cơ sở.'
              }
              onRetry={() => void refetchList()}
              isRetrying={isListFetching}
              data-testid="tenant-list-error"
            />
          ) : null}

          {/* Table */}
          <div className="overflow-x-auto rounded-nt-pane border border-nt-rule bg-nt-platform-surface">
            <DataTable>
              <DataTableCaption>Danh sách cơ sở trên nền tảng</DataTableCaption>
              <thead>
                <tr className="border-b border-nt-rule bg-nt-well text-xs font-semibold text-nt-ink-muted">
                  <DataTableHead
                    sortDirection={
                      sort === 'tenantName' || sort === 'tenantCode'
                        ? ((dir === 'asc' ? 'asc' : 'desc') as DataTableSortDirection)
                        : 'none'
                    }
                  >
                    Cơ sở
                  </DataTableHead>
                  <DataTableHead
                    sortDirection={
                      sort === 'status'
                        ? ((dir === 'asc' ? 'asc' : 'desc') as DataTableSortDirection)
                        : 'none'
                    }
                  >
                    Trạng thái
                  </DataTableHead>
                  <DataTableHead className="text-right">Vé hôm nay</DataTableHead>
                  <DataTableHead className="text-right">Nhân sự</DataTableHead>
                  <DataTableHead className="text-right">Hạn ngạch vé</DataTableHead>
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
                        label="Đang tải danh sách cơ sở..."
                      />
                    </td>
                  </tr>
                ) : isListError && items.length === 0 ? null : items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-nt-ink-muted">
                      Không có cơ sở nào phù hợp với bộ lọc hiện tại.
                    </td>
                  </tr>
                ) : (
                  items.map((tenant) => {
                    const hideQuotaMetrics =
                      tenant.status === 'PENDING_APPROVAL' || tenant.status === 'REJECTED';
                    return (
                      <tr key={tenant.id} className="hover:bg-nt-platform-accent-wash/40">
                        <td className="px-4 py-3">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => openTenantDrawer(tenant, 'detail')}
                            className="h-auto flex-col items-start gap-0.5 px-2 py-1.5 text-left font-normal hover:bg-nt-platform-accent-wash/60"
                          >
                            <span className="block font-semibold text-nt-ink hover:text-nt-platform-accent">
                              {tenant.tenantName}
                            </span>
                            <span className="font-mono text-xs text-nt-ink-muted">
                              {tenant.tenantCode}
                            </span>
                          </Button>
                        </td>
                        <td className="px-4 py-3">
                          <SemanticStatusBadge status={tenant.status} />
                        </td>
                        <td className="font-tabular px-4 py-3 text-right">
                          {hideQuotaMetrics ? '-' : (tenant.todayTicketsCount ?? 0)}
                        </td>
                        <td className="font-tabular px-4 py-3 text-right">
                          {hideQuotaMetrics
                            ? '-'
                            : `${tenant.activeStaffCount ?? 0} / ${formatQuotaLimit(tenant.quotas?.maxStaffs)}`}
                        </td>
                        <td className="font-tabular px-4 py-3 text-right">
                          {hideQuotaMetrics
                            ? '-'
                            : formatQuotaLimit(tenant.quotas?.dailyTicketQuota)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            {tenant.status === 'PENDING_APPROVAL' ? (
                              <>
                                <Button
                                  type="button"
                                  variant="platform"
                                  size="sm"
                                  disabled={mutations.isMutating}
                                  onClick={() => void mutations.handleApprove(tenant)}
                                  className="text-xs"
                                >
                                  Phê duyệt
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={mutations.isMutating}
                                  onClick={() => openTenantDrawer(tenant, 'reject')}
                                  className="border-nt-crimson-ink text-xs text-nt-crimson-ink hover:bg-nt-crimson-wash focus-visible:outline-nt-focus-ring-danger"
                                >
                                  Từ chối
                                </Button>
                              </>
                            ) : null}

                            {tenant.status === 'ACTIVE' ? (
                              <>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => openTenantDrawer(tenant, 'quotas')}
                                  className="border-nt-platform-accent text-xs text-nt-platform-accent hover:bg-nt-platform-accent-wash focus-visible:outline-nt-focus-ring-platform"
                                >
                                  Điều chỉnh hạn ngạch
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => mutations.openStatusConfirm(tenant, 'suspend')}
                                  className="border-nt-amber-ink text-xs text-nt-amber-ink hover:bg-nt-amber-wash"
                                >
                                  Tạm ngưng
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => openTenantDrawer(tenant, 'delete')}
                                  className="border-nt-crimson-ink text-xs text-nt-crimson-ink hover:bg-nt-crimson-wash focus-visible:outline-nt-focus-ring-danger"
                                >
                                  Xóa
                                </Button>
                              </>
                            ) : null}

                            {tenant.status === 'SUSPENDED' ? (
                              <>
                                <Button
                                  type="button"
                                  variant="platform"
                                  size="sm"
                                  onClick={() => mutations.openStatusConfirm(tenant, 'activate')}
                                  className="text-xs"
                                >
                                  Kích hoạt
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => openTenantDrawer(tenant, 'delete')}
                                  className="border-nt-crimson-ink text-xs text-nt-crimson-ink hover:bg-nt-crimson-wash focus-visible:outline-nt-focus-ring-danger"
                                >
                                  Xóa
                                </Button>
                              </>
                            ) : null}

                            {tenant.status === 'REJECTED' ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => openTenantDrawer(tenant, 'delete')}
                                className="border-nt-crimson-ink text-xs text-nt-crimson-ink hover:bg-nt-crimson-wash focus-visible:outline-nt-focus-ring-danger"
                              >
                                Xóa
                              </Button>
                            ) : null}
                          </div>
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
              Tổng số: {listResult?.totalElements ?? 0} cơ sở · Trang {page}/{totalPages}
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

      {/* Drawers & Modals */}
      {drawer === 'provision' ? (
        <TenantProvisioningModal
          onClose={closeDrawer}
          onSuccess={(code) => {
            mutations.setToastMessage(`Đã tạo cơ sở ${code}.`);
            closeDrawer();
            void mutations.invalidatePlatformQueries();
          }}
        />
      ) : null}

      {drawer === 'detail' && activeTenant ? (
        <TenantDetailDrawer
          tenant={activeTenant}
          isBusy={mutations.isMutating}
          onClose={closeDrawer}
          onApprove={(t) => void mutations.handleApprove(t)}
          onOpenReject={(t) => openTenantDrawer(t, 'reject')}
          onOpenQuotas={(t) => openTenantDrawer(t, 'quotas')}
          onOpenSuspend={(t) => mutations.openStatusConfirm(t, 'suspend')}
          onOpenActivate={(t) => mutations.openStatusConfirm(t, 'activate')}
          onOpenDelete={(t) => openTenantDrawer(t, 'delete')}
        />
      ) : null}

      {drawer === 'quotas' && activeTenant ? (
        <TenantQuotaDrawer
          key={`${activeTenant.id}:${JSON.stringify(activeTenant.quotas ?? null)}`}
          tenant={activeTenant}
          onClose={closeDrawer}
          onUpdated={() => {
            mutations.setToastMessage('Đã cập nhật hạn ngạch.');
            closeDrawer();
            void mutations.invalidatePlatformQueries();
          }}
          onRefetchTenant={async () => {
            const result = await refetchSelectedTenant();
            await refetchList();
            return result.data ?? null;
          }}
          onApproveTenant={(t) => void mutations.handleApprove(t)}
          onActivateTenant={(t) => mutations.openStatusConfirm(t, 'activate')}
        />
      ) : null}

      {drawer === 'reject' && activeTenant ? (
        <RejectTenantDialog
          tenant={activeTenant}
          isBusy={mutations.isMutating}
          serverError={mutations.actionError}
          onClose={closeDrawer}
          onConfirm={(reason) => void mutations.handleRejectConfirm(reason)}
        />
      ) : null}

      {drawer === 'delete' && activeTenant ? (
        <DeleteTenantDialog
          tenant={activeTenant}
          isBusy={mutations.isMutating}
          conflictTenants016={mutations.deleteConflict016}
          errorMessage={mutations.actionError}
          onClose={closeDrawer}
          onConfirmDelete={() => void mutations.handleDeleteConfirm()}
          onSwitchToSuspend={() => {
            const target = activeTenant;
            closeDrawer();
            mutations.openStatusConfirm(target, 'suspend');
          }}
        />
      ) : null}

      {mutations.statusConfirmMode && mutations.statusConfirmTenant ? (
        <ConfirmStatusDialog
          mode={mutations.statusConfirmMode}
          tenant={mutations.statusConfirmTenant}
          isBusy={mutations.isMutating}
          errorMessage={mutations.actionError}
          onClose={mutations.closeStatusConfirm}
          onConfirm={() => void mutations.handleStatusTransitionConfirm()}
        />
      ) : null}
    </div>
  );
}
