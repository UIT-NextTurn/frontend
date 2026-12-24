'use client';

import { useQuery } from '@tanstack/react-query';
import { Plus, RefreshCw, Search } from 'lucide-react';
import { parseAsInteger, parseAsString, useQueryState, useQueryStates } from 'nuqs';
import { useCallback, useEffect, useState } from 'react';

import { SemanticStatusBadge } from '@/components/ui/semantic-status-badge';
import { TableSkeleton } from '@/components/ui/skeleton';
import { formatQuotaLimit } from '@/features/platform/quota-preset';
import {
  ConfirmStatusDialog,
  DeleteTenantDialog,
  RejectTenantDialog,
  TenantDetailDrawer,
} from '@/features/platform/tenant-lifecycle-dialogs';
import { TenantProvisioningModal } from '@/features/platform/tenant-provisioning-modal';
import { TenantQuotaDrawer } from '@/features/platform/tenant-quota-drawer';
import type { TenantMonitoringRow, TenantStatus } from '@/features/platform/tenant.types';
import { useTenantLifecycleMutations } from '@/features/platform/use-tenant-lifecycle-mutations';
import { PAGE_SIZE_OPTIONS, type PaginatedResult } from '@/lib/bff/pagination';
import { cn } from '@/lib/utils';

type StatusTabValue = '' | TenantStatus;
type DrawerMode = '' | 'detail' | 'quotas' | 'provision' | 'reject' | 'delete';

const STATUS_TABS: ReadonlyArray<{ value: StatusTabValue; label: string }> = [
  { value: '', label: 'Tất cả' },
  { value: 'PENDING_APPROVAL', label: 'Chờ phê duyệt' },
  { value: 'ACTIVE', label: 'Hoạt động' },
  { value: 'SUSPENDED', label: 'Tạm ngưng' },
  { value: 'REJECTED', label: 'Đã từ chối' },
];

const SORT_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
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
  const [keyword, setKeyword] = useQueryState(
    'keyword',
    parseAsString.withDefault('').withOptions({
      history: 'replace',
      shallow: true,
      clearOnDefault: true,
    })
  );
  const [status, setStatus] = useQueryState(
    'status',
    parseAsString.withDefault('').withOptions({
      history: 'replace',
      shallow: true,
      clearOnDefault: true,
    })
  );
  const [page, setPage] = useQueryState(
    'page',
    parseAsInteger.withDefault(1).withOptions({
      history: 'replace',
      shallow: true,
      clearOnDefault: true,
    })
  );
  const [size, setSize] = useQueryState(
    'size',
    parseAsInteger.withDefault(20).withOptions({
      history: 'replace',
      shallow: true,
      clearOnDefault: true,
    })
  );
  const [sort, setSort] = useQueryState(
    'sort',
    parseAsString.withDefault('createdAt').withOptions({
      history: 'replace',
      shallow: true,
      clearOnDefault: true,
    })
  );
  const [dir, setDir] = useQueryState(
    'dir',
    parseAsString.withDefault('desc').withOptions({
      history: 'replace',
      shallow: true,
      clearOnDefault: true,
    })
  );
  const [{ tenant: selectedTenantId, drawer }, setDrawerQuery] = useQueryStates(
    {
      tenant: parseAsString.withDefault(''),
      drawer: parseAsString.withDefault(''),
    },
    {
      history: 'replace',
      shallow: true,
      clearOnDefault: true,
    }
  );

  const [searchInput, setSearchInput] = useState(keyword);

  // 300ms debounce for keyword search -> resets page=1.
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === keyword) {
      return;
    }
    const handle = window.setTimeout(() => {
      void setKeyword(trimmed);
      void setPage(1);
    }, 300);
    return () => window.clearTimeout(handle);
  }, [searchInput, keyword, setKeyword, setPage]);

  const {
    data: listResult,
    isLoading,
    refetch: refetchList,
  } = useQuery<PaginatedResult<TenantMonitoringRow>>({
    queryKey: ['platform', 'tenants', { keyword, status, page, size, sort, dir }],
    queryFn: async () => {
      const search = new URLSearchParams({
        page: String(page),
        size: String(size),
        sort,
        dir,
      });
      if (keyword) {
        search.set('keyword', keyword);
      }
      if (status) {
        search.set('status', status);
      }
      const response = await fetch(`/api/admin/tenants?${search.toString()}`, {
        cache: 'no-store',
      });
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
      void setPage(listResult.page);
    }
  }, [listResult, page, setPage]);

  // Pending badge count from limit=1 pagination total.
  const { data: pendingTotal = 0 } = useQuery<number>({
    queryKey: ['platform', 'pending-badge'],
    queryFn: async () => {
      const response = await fetch(
        '/api/admin/tenants?status=PENDING_APPROVAL&page=1&size=20&limit=1',
        { cache: 'no-store' }
      );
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
        if (!response.ok) {
          return null;
        }
        const payload = (await response.json()) as { data?: TenantMonitoringRow };
        return payload.data ?? null;
      },
    });

  const activeTenant = fetchedTenant ?? tenantFromList;

  const clearDrawerQuery = useCallback(() => {
    void setDrawerQuery({ tenant: '', drawer: '' });
  }, [setDrawerQuery]);

  const mutations = useTenantLifecycleMutations({
    selectedTenantId,
    activeTenant,
    onCloseDrawer: clearDrawerQuery,
  });

  const closeDrawer = useCallback(() => {
    mutations.resetMutationErrors();
    clearDrawerQuery();
  }, [clearDrawerQuery, mutations]);

  const openTenantDrawer = useCallback(
    (tenant: TenantMonitoringRow, mode: DrawerMode) => {
      mutations.resetMutationErrors();
      void setDrawerQuery({ tenant: tenant.id, drawer: mode });
    },
    [mutations, setDrawerQuery]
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

        <button
          type="button"
          onClick={() => void setDrawerQuery({ tenant: '', drawer: 'provision' })}
          className="inline-flex min-h-10 items-center gap-2 rounded-nt-control bg-nt-platform-accent px-4 text-sm font-semibold text-nt-on-brand hover:bg-nt-platform-accent-strong"
        >
          <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Tạo cơ sở mới</span>
        </button>
      </div>

      {/* Outcome Toast Banner */}
      {mutations.toastMessage ? (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-nt-control border border-nt-brand-border bg-nt-brand-wash px-4 py-3 text-sm font-medium text-nt-brand"
        >
          <span>{mutations.toastMessage}</span>
          <button
            type="button"
            onClick={() => mutations.setToastMessage(null)}
            className="text-xs font-semibold underline"
          >
            Đóng
          </button>
        </div>
      ) : null}

      {/* Partial Quota Elevation Failure Warning Banner */}
      {mutations.quotaWarningBanner ? (
        <div
          role="alert"
          data-quota-elevation-warning="true"
          className="flex flex-wrap items-center justify-between gap-3 rounded-nt-pane border border-nt-amber-border bg-nt-amber-wash p-4 text-sm text-nt-amber-ink"
        >
          <p>{mutations.quotaWarningBanner.message}</p>
          <div className="flex items-center gap-2">
            {mutations.quotaWarningBanner.retryFailed ? (
              <button
                type="button"
                onClick={() => {
                  if (!mutations.quotaWarningBanner) {
                    return;
                  }
                  void setDrawerQuery({
                    tenant: mutations.quotaWarningBanner.tenantId,
                    drawer: 'quotas',
                  });
                }}
                className="min-h-9 rounded-nt-control bg-nt-platform-accent px-3 text-xs font-semibold text-nt-on-brand"
              >
                Mở ngăn hạn ngạch
              </button>
            ) : (
              <button
                type="button"
                disabled={mutations.isMutating}
                onClick={() => void mutations.handleRetryStandardQuota()}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-nt-control bg-nt-platform-accent px-3 text-xs font-semibold text-nt-on-brand disabled:opacity-60"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Áp dụng hạn ngạch chuẩn</span>
              </button>
            )}
          </div>
        </div>
      ) : null}

      {/* Status Tabs */}
      <div
        role="tablist"
        aria-label="Lọc cơ sở theo trạng thái"
        className="flex flex-wrap items-center gap-2 border-b border-nt-rule pb-3"
      >
        {STATUS_TABS.map((tab) => {
          const active = status === tab.value;
          return (
            <button
              key={tab.value || 'ALL'}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                void setStatus(tab.value);
                void setPage(1);
              }}
              className={cn(
                'inline-flex min-h-9 items-center gap-2 rounded-nt-control border px-3 text-xs font-semibold transition-colors',
                active
                  ? 'border-nt-platform-accent bg-nt-platform-accent text-nt-on-brand'
                  : 'border-nt-rule-strong bg-nt-platform-surface text-nt-ink-muted hover:text-nt-ink'
              )}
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
            </button>
          );
        })}
      </div>

      {/* Search & Sort Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-sm">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-nt-ink-subtle"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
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
              void setSort(e.target.value);
              void setPage(1);
            }}
            className="min-h-10 rounded-nt-control border border-nt-rule-strong bg-nt-platform-surface px-3 text-xs font-semibold text-nt-ink"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void setDir(dir === 'asc' ? 'desc' : 'asc')}
            className="min-h-10 rounded-nt-control border border-nt-rule-strong bg-nt-platform-surface px-3 text-xs font-semibold text-nt-ink"
          >
            {dir === 'asc' ? 'Tăng dần' : 'Giảm dần'}
          </button>

          <select
            aria-label="Số dòng mỗi trang"
            value={size}
            onChange={(e) => {
              void setSize(Number(e.target.value));
              void setPage(1);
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

      {/* Table */}
      <div className="overflow-x-auto rounded-nt-pane border border-nt-rule bg-nt-platform-surface">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-nt-rule bg-nt-well text-xs font-semibold text-nt-ink-muted">
              <th className="px-4 py-3">Cơ sở</th>
              <th className="px-4 py-3">Trạng thái</th>
              <th className="px-4 py-3 text-right">Vé hôm nay</th>
              <th className="px-4 py-3 text-right">Nhân sự</th>
              <th className="px-4 py-3 text-right">Hạn ngạch vé</th>
              <th className="px-4 py-3 text-right">Thao tác</th>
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
            ) : items.length === 0 ? (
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
                      <button
                        type="button"
                        onClick={() => openTenantDrawer(tenant, 'detail')}
                        className="text-left"
                      >
                        <span className="block font-semibold text-nt-ink hover:text-nt-platform-accent">
                          {tenant.tenantName}
                        </span>
                        <span className="font-mono text-xs text-nt-ink-muted">
                          {tenant.tenantCode}
                        </span>
                      </button>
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
                      {hideQuotaMetrics ? '-' : formatQuotaLimit(tenant.quotas?.dailyTicketQuota)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {tenant.status === 'PENDING_APPROVAL' ? (
                          <>
                            <button
                              type="button"
                              disabled={mutations.isMutating}
                              onClick={() => void mutations.handleApprove(tenant)}
                              className="rounded-nt-control bg-nt-platform-accent px-2.5 py-1 text-xs font-semibold text-nt-on-brand disabled:opacity-60"
                            >
                              Phê duyệt
                            </button>
                            <button
                              type="button"
                              disabled={mutations.isMutating}
                              onClick={() => openTenantDrawer(tenant, 'reject')}
                              className="rounded-nt-control border border-nt-crimson-ink px-2.5 py-1 text-xs font-semibold text-nt-crimson-ink"
                            >
                              Từ chối
                            </button>
                          </>
                        ) : null}

                        {tenant.status === 'ACTIVE' ? (
                          <>
                            <button
                              type="button"
                              onClick={() => openTenantDrawer(tenant, 'quotas')}
                              className="rounded-nt-control border border-nt-platform-accent px-2.5 py-1 text-xs font-semibold text-nt-platform-accent"
                            >
                              Điều chỉnh hạn ngạch
                            </button>
                            <button
                              type="button"
                              onClick={() => mutations.openStatusConfirm(tenant, 'suspend')}
                              className="rounded-nt-control border border-nt-amber-ink px-2.5 py-1 text-xs font-semibold text-nt-amber-ink"
                            >
                              Tạm ngưng
                            </button>
                            <button
                              type="button"
                              onClick={() => openTenantDrawer(tenant, 'delete')}
                              className="rounded-nt-control border border-nt-crimson-ink px-2.5 py-1 text-xs font-semibold text-nt-crimson-ink"
                            >
                              Xóa
                            </button>
                          </>
                        ) : null}

                        {tenant.status === 'SUSPENDED' ? (
                          <>
                            <button
                              type="button"
                              onClick={() => mutations.openStatusConfirm(tenant, 'activate')}
                              className="rounded-nt-control bg-nt-platform-accent px-2.5 py-1 text-xs font-semibold text-nt-on-brand"
                            >
                              Kích hoạt
                            </button>
                            <button
                              type="button"
                              onClick={() => openTenantDrawer(tenant, 'delete')}
                              className="rounded-nt-control border border-nt-crimson-ink px-2.5 py-1 text-xs font-semibold text-nt-crimson-ink"
                            >
                              Xóa
                            </button>
                          </>
                        ) : null}

                        {tenant.status === 'REJECTED' ? (
                          <button
                            type="button"
                            onClick={() => openTenantDrawer(tenant, 'delete')}
                            className="rounded-nt-control border border-nt-crimson-ink px-2.5 py-1 text-xs font-semibold text-nt-crimson-ink"
                          >
                            Xóa
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      <div className="flex items-center justify-between text-xs text-nt-ink-muted">
        <span className="font-tabular">
          Tổng số: {listResult?.totalElements ?? 0} cơ sở · Trang {page}/{totalPages}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => void setPage(Math.max(1, page - 1))}
            className="min-h-9 rounded-nt-control border border-nt-rule-strong bg-nt-platform-surface px-3 font-semibold text-nt-ink disabled:opacity-50"
          >
            Trang trước
          </button>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => void setPage(Math.min(totalPages, page + 1))}
            className="min-h-9 rounded-nt-control border border-nt-rule-strong bg-nt-platform-surface px-3 font-semibold text-nt-ink disabled:opacity-50"
          >
            Trang sau
          </button>
        </div>
      </div>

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
