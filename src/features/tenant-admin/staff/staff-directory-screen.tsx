'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Briefcase, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs';
import { useEffect, useId, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  DataTable,
  DataTableCaption,
  DataTableHead,
  DataTableSortableHead,
  type DataTableSortDirection,
} from '@/components/ui/data-table';
import { FormErrorSummary } from '@/components/ui/form-error-summary';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { QueryErrorBanner } from '@/components/ui/query-error-banner';
import { Select } from '@/components/ui/select';
import { CardListSkeleton, TableSkeleton } from '@/components/ui/skeleton';
import { useFormValidationAnnouncement } from '@/components/ui/use-form-validation-announcement';
import { ConfirmDialog } from '@/features/tenant-admin/components/confirm-dialog';
import { SlideOverDrawer } from '@/features/tenant-admin/components/slide-over-drawer';
import { TenantQueryErrorAlert } from '@/features/tenant-admin/components/tenant-query-error-alert';
import { TablePagination } from '@/features/tenant-admin/components/table-pagination';
import { TenantStatusBadge } from '@/features/tenant-admin/components/tenant-status-badge';
import type { ServiceItem } from '@/features/tenant-admin/services/service-catalog.schema';
import {
  createStaffSchema,
  SERVICE_POINT_NO_LOGIN_CAPTION,
  STAFF_ROLE_LABELS,
  STAFF_ROLES,
  STAFF_STATUSES,
  type StaffItem,
  type StaffRole,
  type StaffStatus,
  updateStaffSchema,
} from '@/features/tenant-admin/staff/staff-directory.schema';
import {
  parseTenantAdminResponse,
  TenantAdminApiError,
} from '@/features/tenant-admin/tenant-admin-api';
import {
  DEFAULT_PAGE_SIZE,
  normalizePageNumber,
  normalizePageSize,
  type PageSize,
  type PaginatedResult,
} from '@/lib/bff/pagination';
import { sanitizeSort, STAFF_SORT_CONFIG, type SortDirection } from '@/lib/bff/sort';

type StaffSortField = 'staffCode' | 'fullName' | 'role' | 'status' | 'createdAt';

interface StaffFormValues {
  fullName: string;
  email: string;
  phoneNumber: string;
  role: StaffRole;
  status: StaffStatus;
  initialPassword?: string;
}

const staffQueryParsers = {
  keyword: parseAsString.withDefault(''),
  role: parseAsStringLiteral(STAFF_ROLES),
  status: parseAsStringLiteral(STAFF_STATUSES),
  page: parseAsString,
  size: parseAsString,
  sort: parseAsString,
  dir: parseAsString,
};

const NUQS_OPTIONS = {
  history: 'replace' as const,
  shallow: true,
  clearOnDefault: true,
};

export interface StaffDirectoryScreenProps {
  tenantSlug: string;
}

/**
 * Tenant Staff directory and Service assignment screen at `/<tenantSlug>/tenant/staff`.
 */
export function StaffDirectoryScreen({ tenantSlug }: StaffDirectoryScreenProps) {
  const queryClient = useQueryClient();
  const assignErrorId = useId();
  const [urlState, setUrlState] = useQueryStates(staffQueryParsers, NUQS_OPTIONS);

  const normalizedPage = normalizePageNumber(urlState.page);
  const normalizedSize: PageSize = normalizePageSize(urlState.size);
  const sanitizedSort = useMemo(
    () =>
      sanitizeSort({ sort: urlState.sort, dir: urlState.dir }, STAFF_SORT_CONFIG) ?? {
        sort: 'staffCode',
        direction: 'asc' as SortDirection,
      },
    [urlState.sort, urlState.dir]
  );

  // Silent URL normalization when raw page/size/sort/dir params are invalid or out-of-range.
  useEffect(() => {
    const pageDirty = urlState.page !== null && urlState.page !== String(normalizedPage);
    const sizeDirty = urlState.size !== null && urlState.size !== String(normalizedSize);
    const sortDirty = urlState.sort !== null && urlState.sort !== sanitizedSort.sort;
    const dirDirty = urlState.dir !== null && urlState.dir !== sanitizedSort.direction;
    if (pageDirty || sizeDirty || sortDirty || dirDirty) {
      void setUrlState({
        page: normalizedPage === 1 ? null : String(normalizedPage),
        size: normalizedSize === DEFAULT_PAGE_SIZE ? null : String(normalizedSize),
        sort: sanitizedSort.sort === 'staffCode' ? null : sanitizedSort.sort,
        dir: sanitizedSort.direction === 'asc' ? null : sanitizedSort.direction,
      });
    }
  }, [
    urlState.page,
    urlState.size,
    urlState.sort,
    urlState.dir,
    normalizedPage,
    normalizedSize,
    sanitizedSort,
    setUrlState,
  ]);

  const [searchInput, setSearchInput] = useState(urlState.keyword);

  useEffect(() => {
    setSearchInput(urlState.keyword);
  }, [urlState.keyword]);

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === urlState.keyword) {
      return;
    }
    const timer = window.setTimeout(() => {
      void setUrlState({ keyword: trimmed || null, page: null });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, urlState.keyword, setUrlState]);

  const queryParams = useMemo(() => {
    const params = new URLSearchParams();
    params.set('page', String(normalizedPage));
    params.set('size', String(normalizedSize));
    params.set('sort', sanitizedSort.sort);
    params.set('dir', sanitizedSort.direction);
    if (urlState.keyword) {
      params.set('keyword', urlState.keyword);
    }
    if (urlState.role) {
      params.set('role', urlState.role);
    }
    if (urlState.status) {
      params.set('status', urlState.status);
    }
    return params.toString();
  }, [
    normalizedPage,
    normalizedSize,
    sanitizedSort,
    urlState.keyword,
    urlState.role,
    urlState.status,
  ]);

  const staffQuery = useQuery({
    queryKey: ['tenant-staff', tenantSlug, queryParams],
    queryFn: async () => {
      const response = await fetch(`/api/tenant/staff?${queryParams}`, { cache: 'no-store' });
      return parseTenantAdminResponse<PaginatedResult<StaffItem>>(response);
    },
  });

  useEffect(() => {
    if (staffQuery.data?.clamped && staffQuery.data.page !== normalizedPage) {
      void setUrlState({
        page: staffQuery.data.page === 1 ? null : String(staffQuery.data.page),
      });
    }
  }, [staffQuery.data, normalizedPage, setUrlState]);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffItem | null>(null);
  const [drawerError, setDrawerError] = useState<string | null>(null);

  const [deletingStaff, setDeletingStaff] = useState<StaffItem | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [assigningStaff, setAssigningStaff] = useState<StaffItem | null>(null);
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);
  const [assignError, setAssignError] = useState<string | null>(null);

  const activeServicesQuery = useQuery({
    queryKey: ['tenant-active-services-for-assignment', tenantSlug],
    enabled: assigningStaff !== null,
    queryFn: async () => {
      const response = await fetch('/api/tenant/services?status=ACTIVE&size=100&page=1', {
        cache: 'no-store',
      });
      return parseTenantAdminResponse<PaginatedResult<ServiceItem>>(
        response,
        'Không thể tải danh sách dịch vụ đang hoạt động. Vui lòng thử lại.'
      );
    },
  });

  const form = useForm<StaffFormValues>({
    resolver: zodResolver(editingStaff ? updateStaffSchema : createStaffSchema) as never,
    defaultValues: {
      fullName: '',
      email: '',
      phoneNumber: '',
      role: 'COUNTER',
      status: 'ACTIVE',
      initialPassword: '',
    },
  });

  const watchedRole = form.watch('role');
  const roleChangedOnEdit = editingStaff !== null && watchedRole !== editingStaff.role;

  const handleInvalidSubmit = useFormValidationAnnouncement<StaffFormValues>(() => {
    setDrawerError(null);
  });

  const openCreateDrawer = () => {
    setEditingStaff(null);
    setDrawerError(null);
    form.reset({
      fullName: '',
      email: '',
      phoneNumber: '',
      role: 'COUNTER',
      status: 'ACTIVE',
      initialPassword: '',
    });
    setDrawerOpen(true);
  };

  const openEditDrawer = (staff: StaffItem) => {
    setEditingStaff(staff);
    setDrawerError(null);
    form.reset({
      fullName: staff.fullName,
      email: staff.email ?? '',
      phoneNumber: staff.phoneNumber ?? '',
      role: staff.role,
      status: staff.status,
      initialPassword: '',
    });
    setDrawerOpen(true);
  };

  const openAssignDrawer = (staff: StaffItem) => {
    setAssigningStaff(staff);
    setAssignError(null);
    setSelectedServiceIds(
      Array.from(
        new Set(
          staff.assignedServices.filter((svc) => svc.status === 'ACTIVE').map((svc) => svc.id)
        )
      )
    );
  };

  const saveMutation = useMutation({
    mutationFn: async (values: StaffFormValues) => {
      const isEdit = editingStaff !== null;
      const endpoint = isEdit
        ? `/api/tenant/staff/${encodeURIComponent(editingStaff.id)}`
        : '/api/tenant/staff';

      const body = isEdit
        ? {
            fullName: values.fullName,
            phoneNumber: values.phoneNumber,
            role: values.role,
            status: values.status,
          }
        : {
            fullName: values.fullName,
            email: values.email,
            phoneNumber: values.phoneNumber,
            role: values.role,
            ...(values.initialPassword ? { initialPassword: values.initialPassword } : {}),
          };

      const response = await fetch(endpoint, {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return parseTenantAdminResponse<StaffItem>(response);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['tenant-staff', tenantSlug] });
      setDrawerOpen(false);
      setEditingStaff(null);
      setDrawerError(null);
    },
    onError: (error) => {
      if (error instanceof TenantAdminApiError) {
        if (error.fieldErrors) {
          for (const [field, message] of Object.entries(error.fieldErrors)) {
            if (
              field === 'fullName' ||
              field === 'email' ||
              field === 'phoneNumber' ||
              field === 'role' ||
              field === 'status'
            ) {
              form.setError(field, { type: 'server', message });
            }
          }
        }
        setDrawerError(error.message);
      } else {
        setDrawerError('Không thể lưu thông tin nhân sự. Vui lòng thử lại.');
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (staffId: string) => {
      const response = await fetch(`/api/tenant/staff/${encodeURIComponent(staffId)}`, {
        method: 'DELETE',
      });
      await parseTenantAdminResponse<unknown>(response);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['tenant-staff', tenantSlug] });
      setDeletingStaff(null);
      setDeleteError(null);
    },
    onError: (error) => {
      setDeleteError(
        error instanceof TenantAdminApiError
          ? error.message
          : 'Không thể xóa nhân sự. Vui lòng thử lại.'
      );
    },
  });

  const assignMutation = useMutation({
    mutationFn: async ({ staffId, serviceIds }: { staffId: string; serviceIds: string[] }) => {
      const uniqueIds = Array.from(new Set(serviceIds));
      const response = await fetch(`/api/tenant/staff/${encodeURIComponent(staffId)}/services`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serviceIds: uniqueIds }),
      });
      return parseTenantAdminResponse<StaffItem>(response);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['tenant-staff', tenantSlug] });
      setAssigningStaff(null);
      setAssignError(null);
    },
    onError: (error) => {
      setAssignError(
        error instanceof TenantAdminApiError
          ? error.message
          : 'Không thể cập nhật phân công dịch vụ. Vui lòng thử lại.'
      );
    },
  });

  const handleSortToggle = (field: StaffSortField) => {
    const nextDir: SortDirection =
      sanitizedSort.sort === field && sanitizedSort.direction === 'asc' ? 'desc' : 'asc';
    void setUrlState({
      sort: field === 'staffCode' && nextDir === 'asc' ? null : field,
      dir: field === 'staffCode' && nextDir === 'asc' ? null : nextDir,
      page: null,
    });
  };

  const getSortDirection = (field: StaffSortField): DataTableSortDirection =>
    sanitizedSort.sort === field ? sanitizedSort.direction : 'none';

  const items = staffQuery.data?.items ?? [];
  const activeServices = activeServicesQuery.data?.items ?? [];
  const canSaveAssignment =
    !assignMutation.isPending &&
    !activeServicesQuery.isLoading &&
    !activeServicesQuery.isError &&
    Boolean(activeServicesQuery.data);

  const isAssignDirty = useMemo(() => {
    if (!assigningStaff) {
      return false;
    }
    const initialIds = new Set(
      assigningStaff.assignedServices.filter((svc) => svc.status === 'ACTIVE').map((svc) => svc.id)
    );
    const currentIds = new Set(selectedServiceIds);
    if (initialIds.size !== currentIds.size) {
      return true;
    }
    for (const id of currentIds) {
      if (!initialIds.has(id)) {
        return true;
      }
    }
    return false;
  }, [assigningStaff, selectedServiceIds]);

  return (
    <div data-mode="operational" className="flex-1 bg-nt-paper px-4 py-6 text-nt-ink sm:px-6">
      <div className="mx-auto max-w-[1240px] space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-nt-rule pb-4">
          <div className="space-y-1">
            <h1 className="text-xl font-semibold tracking-tight text-nt-ink">Nhân sự</h1>
            <p className="text-sm text-nt-ink-muted">
              Quản lý quản trị viên cơ sở, nhân viên quầy, điểm phục vụ và phân công dịch vụ.
            </p>
          </div>
          <Button type="button" onClick={openCreateDrawer}>
            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>Thêm nhân sự</span>
          </Button>
        </header>

        <section
          aria-label="Bộ lọc danh sách nhân sự"
          className="flex flex-wrap items-center gap-3 rounded-nt-pane border border-nt-rule bg-nt-surface p-3.5"
        >
          <div className="relative min-w-[220px] flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-nt-ink-subtle"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <Input
              aria-label="Tìm kiếm nhân sự"
              placeholder="Tìm theo mã, họ tên hoặc email…"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              className="pl-9"
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-nt-ink-muted">
            <span>Vai trò</span>
            <Select
              aria-label="Lọc theo vai trò"
              value={urlState.role ?? ''}
              onChange={(event) => {
                const value = event.target.value as StaffRole | '';
                void setUrlState({ role: value === '' ? null : value, page: null });
              }}
              className="h-11 min-h-0 w-auto px-3 py-0"
            >
              <option value="">Tất cả vai trò</option>
              {STAFF_ROLES.map((role) => (
                <option key={role} value={role}>
                  {STAFF_ROLE_LABELS[role]}
                </option>
              ))}
            </Select>
          </label>

          <label className="flex items-center gap-2 text-xs font-medium text-nt-ink-muted">
            <span>Trạng thái</span>
            <Select
              aria-label="Lọc theo trạng thái nhân sự"
              value={urlState.status ?? ''}
              onChange={(event) => {
                const value = event.target.value as StaffStatus | '';
                void setUrlState({ status: value === '' ? null : value, page: null });
              }}
              className="h-11 min-h-0 w-auto px-3 py-0"
            >
              <option value="">Tất cả trạng thái</option>
              <option value="ACTIVE">Hoạt động</option>
              <option value="INACTIVE">Ngừng hoạt động</option>
            </Select>
          </label>
        </section>

        {staffQuery.isError && (
          <QueryErrorBanner
            message={
              staffQuery.error instanceof TenantAdminApiError
                ? staffQuery.error.message
                : 'Không thể tải danh sách nhân sự. Vui lòng thử lại.'
            }
            onRetry={() => void staffQuery.refetch()}
            isRetrying={staffQuery.isFetching}
          />
        )}

        <section className="overflow-hidden rounded-nt-pane border border-nt-rule bg-nt-surface">
          <div className="overflow-x-auto">
            <DataTable>
              <DataTableCaption>Danh sách nhân sự</DataTableCaption>
              <thead>
                <tr className="border-b border-nt-rule bg-nt-paper text-xs font-semibold text-nt-ink-muted">
                  <DataTableSortableHead
                    label="Mã nhân sự"
                    sortDirection={getSortDirection('staffCode')}
                    onSort={() => handleSortToggle('staffCode')}
                  />
                  <DataTableSortableHead
                    label="Họ tên & liên hệ"
                    sortDirection={getSortDirection('fullName')}
                    onSort={() => handleSortToggle('fullName')}
                  />
                  <DataTableSortableHead
                    label="Vai trò"
                    sortDirection={getSortDirection('role')}
                    onSort={() => handleSortToggle('role')}
                  />
                  <DataTableHead>Dịch vụ phụ trách</DataTableHead>
                  <DataTableSortableHead
                    label="Trạng thái"
                    sortDirection={getSortDirection('status')}
                    onSort={() => handleSortToggle('status')}
                  />
                  <DataTableHead className="text-right">Thao tác</DataTableHead>
                </tr>
              </thead>
              <tbody className="divide-y divide-nt-rule">
                {staffQuery.isLoading ? (
                  <tr>
                    <td colSpan={6} className="p-0">
                      <TableSkeleton
                        rows={5}
                        columns={6}
                        showHeader={false}
                        surface="bare"
                        label="Đang tải danh sách nhân sự…"
                      />
                    </td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-sm text-nt-ink-muted">
                      Không tìm thấy nhân sự phù hợp.
                    </td>
                  </tr>
                ) : (
                  items.map((staff) => (
                    <tr key={staff.id} className="hover:bg-nt-paper/60">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-nt-ink">
                        {staff.staffCode}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-nt-ink">{staff.fullName}</p>
                        <p className="text-xs text-nt-ink-muted">
                          {staff.email ?? '—'} · {staff.phoneNumber ?? '—'}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-xs font-semibold text-nt-ink">
                          {STAFF_ROLE_LABELS[staff.role]}
                        </p>
                        {staff.role === 'SERVICE_POINT' && (
                          <p className="mt-0.5 text-[11px] text-nt-ink-muted">
                            {SERVICE_POINT_NO_LOGIN_CAPTION}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {staff.assignedServices.length === 0 ? (
                          <span className="text-xs text-nt-ink-subtle">Chưa phân công</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {staff.assignedServices.map((svc) => (
                              <span
                                key={svc.id}
                                className="inline-flex items-center rounded-nt-instrument border border-nt-rule bg-nt-paper px-2 py-0.5 text-[11px] text-nt-ink"
                              >
                                {svc.serviceName}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <TenantStatusBadge status={staff.status} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="min-h-[34px] px-2.5 text-xs"
                            aria-label={`Phân công dịch vụ cho ${staff.fullName}`}
                            disabled={staff.status !== 'ACTIVE'}
                            onClick={() => openAssignDrawer(staff)}
                          >
                            <Briefcase
                              className="h-3.5 w-3.5"
                              strokeWidth={1.5}
                              aria-hidden="true"
                            />
                            <span>Phân công dịch vụ</span>
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="min-h-[34px] px-2.5 text-xs"
                            aria-label={`Chỉnh sửa ${staff.fullName}`}
                            onClick={() => openEditDrawer(staff)}
                          >
                            <Pencil className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                            <span>Sửa</span>
                          </Button>
                          {staff.status === 'ACTIVE' && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="min-h-[34px] px-2.5 text-xs text-nt-crimson-ink hover:bg-nt-crimson-wash"
                              aria-label={`Xóa ${staff.fullName}`}
                              onClick={() => {
                                setDeleteError(null);
                                setDeletingStaff(staff);
                              }}
                            >
                              <Trash2
                                className="h-3.5 w-3.5"
                                strokeWidth={1.5}
                                aria-hidden="true"
                              />
                              <span>Xóa</span>
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </DataTable>
          </div>

          {staffQuery.data && (
            <TablePagination
              page={staffQuery.data.page}
              size={normalizedSize}
              totalElements={staffQuery.data.totalElements}
              totalPages={staffQuery.data.totalPages}
              onPageChange={(nextPage) =>
                void setUrlState({ page: nextPage === 1 ? null : String(nextPage) })
              }
              onSizeChange={(nextSize) =>
                void setUrlState({
                  size: nextSize === DEFAULT_PAGE_SIZE ? null : String(nextSize),
                  page: null,
                })
              }
            />
          )}
        </section>
      </div>

      <SlideOverDrawer
        open={drawerOpen}
        onClose={() => {
          setDrawerOpen(false);
          setEditingStaff(null);
          setDrawerError(null);
        }}
        preventClose={saveMutation.isPending}
        isDirty={form.formState.isDirty}
        title={editingStaff ? 'Chỉnh sửa nhân sự' : 'Thêm nhân sự mới'}
        description={
          editingStaff
            ? `Mã nhân sự: ${editingStaff.staffCode}`
            : 'Điền thông tin liên hệ và vai trò hoạt động tại cơ sở.'
        }
        footer={({ requestClose }) => (
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={saveMutation.isPending}
              onClick={requestClose}
            >
              Hủy
            </Button>
            <Button type="submit" form="staff-directory-form" disabled={saveMutation.isPending}>
              {saveMutation.isPending ? 'Đang lưu…' : editingStaff ? 'Lưu thay đổi' : 'Tạo nhân sự'}
            </Button>
          </>
        )}
      >
        <form
          id="staff-directory-form"
          className="space-y-4"
          noValidate
          onSubmit={form.handleSubmit((values) => {
            setDrawerError(null);
            saveMutation.mutate(values);
          }, handleInvalidSubmit)}
        >
          {drawerError && (
            <Alert variant="destructive">
              <AlertDescription>{drawerError}</AlertDescription>
            </Alert>
          )}

          <FormErrorSummary
            errors={form.formState.errors}
            show={form.formState.isSubmitted && !drawerError}
          />

          <FormField
            id="staff-fullName"
            label="Họ và tên"
            required
            error={form.formState.errors.fullName?.message}
          >
            <Input autoComplete="name" {...form.register('fullName')} />
          </FormField>

          <FormField
            id="staff-email"
            label="Email"
            required={!editingStaff}
            hint={editingStaff ? 'Email không thể chỉnh sửa sau khi tạo hồ sơ nhân sự.' : undefined}
            hintClassName="text-nt-ink-muted"
            error={form.formState.errors.email?.message}
          >
            <Input
              type="email"
              autoComplete="email"
              {...form.register('email')}
              readOnly={editingStaff !== null}
              disabled={editingStaff !== null}
            />
          </FormField>

          <FormField
            id="staff-phoneNumber"
            label="Số điện thoại"
            error={form.formState.errors.phoneNumber?.message}
          >
            <Input
              type="tel"
              autoComplete="tel"
              {...form.register('phoneNumber')}
              placeholder="0901234567"
            />
          </FormField>

          <FormField
            id="staff-role"
            label="Vai trò"
            required
            hint={watchedRole === 'SERVICE_POINT' ? SERVICE_POINT_NO_LOGIN_CAPTION : undefined}
            hintClassName="text-nt-ink-muted"
            error={form.formState.errors.role?.message}
            afterControl={
              roleChangedOnEdit ? (
                <div
                  role="note"
                  className="rounded-nt-control border border-nt-amber-border bg-nt-amber-wash px-3 py-2 text-xs text-nt-amber-ink"
                >
                  Đổi vai trò không tự động cập nhật quyền đăng nhập tài khoản. Liên hệ Quản trị
                  viên nền tảng nếu cần thu hồi quyền.
                </div>
              ) : null
            }
          >
            <Select {...form.register('role')} className="h-11 min-h-0 px-3 py-0">
              {STAFF_ROLES.map((role) => (
                <option key={role} value={role}>
                  {STAFF_ROLE_LABELS[role]}
                </option>
              ))}
            </Select>
          </FormField>

          {editingStaff && (
            <FormField
              id="staff-status"
              label="Trạng thái"
              error={form.formState.errors.status?.message}
            >
              <Select {...form.register('status')} className="h-11 min-h-0 px-3 py-0">
                <option value="ACTIVE">Hoạt động</option>
                <option value="INACTIVE">Ngừng hoạt động</option>
              </Select>
            </FormField>
          )}
        </form>
      </SlideOverDrawer>

      <SlideOverDrawer
        open={assigningStaff !== null}
        onClose={() => {
          setAssigningStaff(null);
          setAssignError(null);
        }}
        preventClose={assignMutation.isPending}
        isDirty={isAssignDirty}
        title="Phân công dịch vụ"
        description={
          assigningStaff
            ? `Chọn các dịch vụ đang hoạt động mà ${assigningStaff.fullName} phụ trách.`
            : ''
        }
        footer={({ requestClose }) => (
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={assignMutation.isPending}
              onClick={requestClose}
            >
              Hủy
            </Button>
            <Button
              type="button"
              disabled={!canSaveAssignment}
              onClick={() => {
                if (!assigningStaff || !canSaveAssignment) {
                  return;
                }
                const uniqueIds = Array.from(new Set(selectedServiceIds));
                if (uniqueIds.length === 0) {
                  setAssignError('Vui lòng chọn ít nhất một dịch vụ đang hoạt động để phân công.');
                  return;
                }
                setAssignError(null);
                assignMutation.mutate({ staffId: assigningStaff.id, serviceIds: uniqueIds });
              }}
            >
              {assignMutation.isPending ? 'Đang lưu…' : 'Lưu phân công'}
            </Button>
          </>
        )}
      >
        <div className="space-y-4">
          {assignError && (
            <Alert id={assignErrorId} variant="destructive">
              <AlertDescription>{assignError}</AlertDescription>
            </Alert>
          )}

          {activeServicesQuery.isLoading ? (
            <CardListSkeleton
              count={3}
              itemHeightClassName="h-10"
              surface="bare"
              compact
              label="Đang tải danh sách dịch vụ đang hoạt động…"
            />
          ) : activeServicesQuery.isError ? (
            <TenantQueryErrorAlert
              error={activeServicesQuery.error}
              fallbackMessage="Không thể tải danh sách dịch vụ đang hoạt động. Vui lòng thử lại."
              isRetrying={activeServicesQuery.isFetching}
              onRetry={() => {
                void activeServicesQuery.refetch();
              }}
            />
          ) : activeServices.length === 0 ? (
            <div className="space-y-3 rounded-nt-control border border-nt-rule bg-nt-paper p-4">
              <p className="text-sm text-nt-ink-muted">
                Chưa có dịch vụ nào ở trạng thái hoạt động để phân công.
              </p>
              <Button asChild size="sm" variant="default" className="min-h-[38px]">
                <Link href={`/${encodeURIComponent(tenantSlug)}/tenant/services`}>
                  Tạo dịch vụ hoạt động
                </Link>
              </Button>
            </div>
          ) : (
            <fieldset
              className="space-y-2"
              aria-describedby={assignError ? assignErrorId : undefined}
            >
              <legend className="text-sm font-medium text-nt-ink">Dịch vụ đang hoạt động</legend>
              <ul className="space-y-2">
                {activeServices.map((service) => {
                  const checked = selectedServiceIds.includes(service.id);
                  return (
                    <li key={service.id}>
                      <label className="flex cursor-pointer items-center justify-between gap-3 rounded-nt-control border border-nt-rule-strong bg-nt-paper px-3 py-2.5 text-sm hover:border-nt-brand-border">
                        <span className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(event) => {
                              setAssignError(null);
                              if (event.target.checked) {
                                setSelectedServiceIds((prev) =>
                                  Array.from(new Set([...prev, service.id]))
                                );
                              } else {
                                setSelectedServiceIds((prev) =>
                                  prev.filter((id) => id !== service.id)
                                );
                              }
                            }}
                            className="h-4 w-4 accent-nt-brand"
                          />
                          <span className="font-medium text-nt-ink">{service.serviceName}</span>
                        </span>
                        <span className="font-mono text-xs text-nt-ink-muted">
                          {service.serviceCode}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          )}
        </div>
      </SlideOverDrawer>

      <ConfirmDialog
        open={deletingStaff !== null}
        onCancel={() => {
          setDeletingStaff(null);
          setDeleteError(null);
        }}
        onConfirm={() => {
          if (deletingStaff) {
            setDeleteError(null);
            deleteMutation.mutate(deletingStaff.id);
          }
        }}
        title="Xóa nhân sự"
        description={
          deletingStaff
            ? `Hồ sơ nhân sự hoặc điểm phục vụ "${deletingStaff.fullName}" sẽ bị ẩn khỏi tất cả danh sách và bộ lọc (bao gồm cả bộ lọc Ngừng hoạt động), trong khi lịch sử phục vụ vẫn được lưu giữ.`
            : ''
        }
        confirmLabel="Xác nhận xóa"
        variant="destructive"
        isPending={deleteMutation.isPending}
        errorMessage={deleteError}
      />
    </div>
  );
}
