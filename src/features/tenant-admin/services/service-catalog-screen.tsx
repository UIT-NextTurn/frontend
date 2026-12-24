'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ArrowUpDown, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { TableSkeleton } from '@/components/ui/skeleton';
import { ConfirmDialog } from '@/features/tenant-admin/components/confirm-dialog';
import { SlideOverDrawer } from '@/features/tenant-admin/components/slide-over-drawer';
import { TablePagination } from '@/features/tenant-admin/components/table-pagination';
import { TenantStatusBadge } from '@/features/tenant-admin/components/tenant-status-badge';
import {
  createServiceSchema,
  type ServiceItem,
  type ServiceStatus,
  type UpdateServicePayload,
  updateServiceSchema,
} from '@/features/tenant-admin/services/service-catalog.schema';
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
import { sanitizeSort, SERVICE_SORT_CONFIG, type SortDirection } from '@/lib/bff/sort';
import { formatVnd } from '@/lib/format/vnd';

const SERVICE_STATUS_FILTER = ['ACTIVE', 'INACTIVE'] as const;
type ServiceSortField =
  'serviceCode' | 'serviceName' | 'standardDuration' | 'price' | 'status' | 'createdAt';

const serviceQueryParsers = {
  keyword: parseAsString.withDefault(''),
  status: parseAsStringLiteral(SERVICE_STATUS_FILTER),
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

export interface ServiceCatalogScreenProps {
  tenantSlug: string;
}

/**
 * Tenant Administrator Service Catalog management screen at `/<tenantSlug>/tenant/services`.
 */
export function ServiceCatalogScreen({ tenantSlug }: ServiceCatalogScreenProps) {
  const queryClient = useQueryClient();
  const [urlState, setUrlState] = useQueryStates(serviceQueryParsers, NUQS_OPTIONS);

  const normalizedPage = normalizePageNumber(urlState.page);
  const normalizedSize: PageSize = normalizePageSize(urlState.size);
  const sanitizedSort = useMemo(
    () =>
      sanitizeSort({ sort: urlState.sort, dir: urlState.dir }, SERVICE_SORT_CONFIG) ?? {
        sort: 'serviceCode',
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
        sort: sanitizedSort.sort === 'serviceCode' ? null : sanitizedSort.sort,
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

  // 300ms debounced keyword synchronization; resets page=1 on change.
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === urlState.keyword) {
      return;
    }

    const timer = window.setTimeout(() => {
      void setUrlState({
        keyword: trimmed || null,
        page: null,
      });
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
    if (urlState.status) {
      params.set('status', urlState.status);
    }
    return params.toString();
  }, [normalizedPage, normalizedSize, sanitizedSort, urlState.keyword, urlState.status]);

  const servicesQuery = useQuery({
    queryKey: ['tenant-services', tenantSlug, queryParams],
    queryFn: async () => {
      const response = await fetch(`/api/tenant/services?${queryParams}`, {
        cache: 'no-store',
      });
      return parseTenantAdminResponse<PaginatedResult<ServiceItem>>(response);
    },
  });

  // Clamp out-of-range page after load.
  useEffect(() => {
    if (servicesQuery.data?.clamped && servicesQuery.data.page !== normalizedPage) {
      void setUrlState({
        page: servicesQuery.data.page === 1 ? null : String(servicesQuery.data.page),
      });
    }
  }, [servicesQuery.data, normalizedPage, setUrlState]);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingService, setEditingService] = useState<ServiceItem | null>(null);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [deletingService, setDeletingService] = useState<ServiceItem | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const form = useForm<UpdateServicePayload>({
    resolver: zodResolver(editingService ? updateServiceSchema : createServiceSchema) as never,
    defaultValues: {
      serviceName: '',
      standardDuration: 15,
      price: 0,
      status: 'ACTIVE',
    },
  });

  const watchedDuration = form.watch('standardDuration');
  const durationChangedOnEdit =
    editingService !== null &&
    Number.isFinite(watchedDuration) &&
    Number(watchedDuration) !== editingService.standardDuration;

  const openCreateDrawer = () => {
    setEditingService(null);
    setDrawerError(null);
    form.reset({
      serviceName: '',
      standardDuration: 15,
      price: 0,
      status: 'ACTIVE',
    });
    setDrawerOpen(true);
  };

  const openEditDrawer = (service: ServiceItem) => {
    setEditingService(service);
    setDrawerError(null);
    form.reset({
      serviceName: service.serviceName,
      standardDuration: service.standardDuration,
      price: service.price,
      status: service.status,
    });
    setDrawerOpen(true);
  };

  const closeDrawer = () => {
    setDrawerOpen(false);
    setEditingService(null);
    setDrawerError(null);
  };

  const saveMutation = useMutation({
    mutationFn: async (values: UpdateServicePayload) => {
      const isEdit = editingService !== null;
      const endpoint = isEdit
        ? `/api/tenant/services/${encodeURIComponent(editingService.id)}`
        : '/api/tenant/services';
      const body = isEdit
        ? {
            serviceName: values.serviceName,
            standardDuration: values.standardDuration,
            price: values.price,
            status: values.status,
          }
        : {
            serviceName: values.serviceName,
            standardDuration: values.standardDuration,
            price: values.price,
          };

      const response = await fetch(endpoint, {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return parseTenantAdminResponse<ServiceItem>(response);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['tenant-services', tenantSlug] });
      closeDrawer();
    },
    onError: (error) => {
      if (error instanceof TenantAdminApiError) {
        if (error.fieldErrors) {
          for (const [field, message] of Object.entries(error.fieldErrors)) {
            if (
              field === 'serviceName' ||
              field === 'standardDuration' ||
              field === 'price' ||
              field === 'status'
            ) {
              form.setError(field, { type: 'server', message });
            }
          }
        }
        setDrawerError(error.message);
      } else {
        setDrawerError('Không thể lưu dịch vụ. Vui lòng thử lại.');
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (serviceId: string) => {
      const response = await fetch(`/api/tenant/services/${encodeURIComponent(serviceId)}`, {
        method: 'DELETE',
      });
      await parseTenantAdminResponse<unknown>(response);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['tenant-services', tenantSlug] });
      setDeletingService(null);
      setDeleteError(null);
    },
    onError: (error) => {
      setDeleteError(
        error instanceof TenantAdminApiError
          ? error.message
          : 'Không thể ngừng hoạt động dịch vụ. Vui lòng thử lại.'
      );
    },
  });

  const handleSortToggle = (field: ServiceSortField) => {
    const nextDir: SortDirection =
      sanitizedSort.sort === field && sanitizedSort.direction === 'asc' ? 'desc' : 'asc';
    void setUrlState({
      sort: field === 'serviceCode' && nextDir === 'asc' ? null : field,
      dir: field === 'serviceCode' && nextDir === 'asc' ? null : nextDir,
      page: null,
    });
  };

  const renderSortIcon = (field: ServiceSortField) => {
    if (sanitizedSort.sort !== field) {
      return (
        <ArrowUpDown
          className="h-3.5 w-3.5 text-nt-ink-subtle"
          strokeWidth={1.5}
          aria-hidden="true"
        />
      );
    }
    return sanitizedSort.direction === 'asc' ? (
      <ArrowUp className="h-3.5 w-3.5 text-nt-brand" strokeWidth={1.75} aria-hidden="true" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5 text-nt-brand" strokeWidth={1.75} aria-hidden="true" />
    );
  };

  const items = servicesQuery.data?.items ?? [];
  const hasActiveFilters = Boolean(urlState.keyword.trim() || urlState.status);

  const handleResetFilters = () => {
    setSearchInput('');
    void setUrlState({
      keyword: null,
      status: null,
      page: null,
    });
  };

  return (
    <main data-mode="operational" className="flex-1 bg-nt-paper px-4 py-6 text-nt-ink sm:px-6">
      <div className="mx-auto max-w-[1200px] space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-nt-rule pb-4">
          <div className="space-y-1">
            <h1 className="text-xl font-semibold tracking-tight text-nt-ink">Danh mục dịch vụ</h1>
            <p className="text-sm text-nt-ink-muted">
              Quản lý dịch vụ, thời lượng chuẩn và đơn giá áp dụng cho đặt hẹn và hàng đợi tại cơ
              sở.
            </p>
          </div>
          <Button type="button" onClick={openCreateDrawer}>
            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>Thêm dịch vụ</span>
          </Button>
        </header>

        <section
          aria-label="Bộ lọc danh mục dịch vụ"
          className="flex flex-wrap items-center gap-3 rounded-nt-pane border border-nt-rule bg-nt-surface p-3.5"
        >
          <div className="relative min-w-[240px] flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-nt-ink-subtle"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <Input
              aria-label="Tìm kiếm dịch vụ"
              placeholder="Tìm theo mã hoặc tên dịch vụ…"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              className="pl-9"
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-nt-ink-muted">
            <span>Trạng thái</span>
            <select
              aria-label="Lọc theo trạng thái dịch vụ"
              value={urlState.status ?? ''}
              onChange={(event) => {
                const value = event.target.value as ServiceStatus | '';
                void setUrlState({
                  status: value === '' ? null : value,
                  page: null,
                });
              }}
              className="h-11 rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink focus:border-nt-brand focus:outline-none"
            >
              <option value="">Tất cả trạng thái</option>
              <option value="ACTIVE">Hoạt động</option>
              <option value="INACTIVE">Ngừng hoạt động</option>
            </select>
          </label>
        </section>

        {servicesQuery.isError && (
          <Alert variant="destructive">
            <AlertDescription>
              {servicesQuery.error instanceof TenantAdminApiError
                ? servicesQuery.error.message
                : 'Không thể tải danh mục dịch vụ. Vui lòng thử lại.'}
            </AlertDescription>
          </Alert>
        )}

        <section className="overflow-hidden rounded-nt-pane border border-nt-rule bg-nt-surface">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-nt-rule bg-nt-paper text-xs font-semibold text-nt-ink-muted">
                  <th className="px-2 py-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleSortToggle('serviceCode')}
                      className="px-2 text-xs font-semibold text-nt-ink-muted hover:text-nt-ink"
                    >
                      <span>Mã dịch vụ</span>
                      {renderSortIcon('serviceCode')}
                    </Button>
                  </th>
                  <th className="px-2 py-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleSortToggle('serviceName')}
                      className="px-2 text-xs font-semibold text-nt-ink-muted hover:text-nt-ink"
                    >
                      <span>Tên dịch vụ</span>
                      {renderSortIcon('serviceName')}
                    </Button>
                  </th>
                  <th className="px-2 py-1 text-right">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleSortToggle('standardDuration')}
                      className="px-2 text-xs font-semibold text-nt-ink-muted hover:text-nt-ink"
                    >
                      <span>Thời lượng chuẩn</span>
                      {renderSortIcon('standardDuration')}
                    </Button>
                  </th>
                  <th className="px-2 py-1 text-right">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleSortToggle('price')}
                      className="px-2 text-xs font-semibold text-nt-ink-muted hover:text-nt-ink"
                    >
                      <span>Đơn giá</span>
                      {renderSortIcon('price')}
                    </Button>
                  </th>
                  <th className="px-2 py-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleSortToggle('status')}
                      className="px-2 text-xs font-semibold text-nt-ink-muted hover:text-nt-ink"
                    >
                      <span>Trạng thái</span>
                      {renderSortIcon('status')}
                    </Button>
                  </th>
                  <th className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-nt-rule">
                {servicesQuery.isLoading ? (
                  <tr>
                    <td colSpan={6} className="p-0">
                      <TableSkeleton
                        rows={5}
                        columns={6}
                        showHeader={false}
                        surface="bare"
                        label="Đang tải danh mục dịch vụ…"
                      />
                    </td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center">
                      {hasActiveFilters ? (
                        <div className="mx-auto flex max-w-md flex-col items-center gap-3">
                          <p className="text-sm text-nt-ink-muted">
                            Không tìm thấy dịch vụ phù hợp.
                          </p>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="min-h-[38px]"
                            onClick={handleResetFilters}
                          >
                            Xóa bộ lọc
                          </Button>
                        </div>
                      ) : (
                        <div className="mx-auto flex max-w-md flex-col items-center gap-3">
                          <p className="text-sm font-medium text-nt-ink">
                            Chưa có dịch vụ nào được tạo.
                          </p>
                          <p className="text-xs text-nt-ink-muted">
                            Tạo dịch vụ đầu tiên để phân công nhân sự, lập lịch ca làm việc và mở
                            tiếp đón.
                          </p>
                          <Button
                            type="button"
                            size="sm"
                            className="min-h-[38px]"
                            onClick={openCreateDrawer}
                          >
                            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                            <span>Tạo dịch vụ đầu tiên</span>
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ) : (
                  items.map((service) => (
                    <tr key={service.id} className="hover:bg-nt-paper/60">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-nt-ink">
                        {service.serviceCode}
                      </td>
                      <td className="px-4 py-3 font-medium text-nt-ink">{service.serviceName}</td>
                      <td className="font-tabular px-4 py-3 text-right text-nt-ink-muted">
                        {service.standardDuration} phút
                      </td>
                      <td className="font-tabular px-4 py-3 text-right font-medium text-nt-ink">
                        {formatVnd(service.price)}
                      </td>
                      <td className="px-4 py-3">
                        <TenantStatusBadge status={service.status} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="min-h-[34px] px-2.5 text-xs"
                            aria-label={`Chỉnh sửa ${service.serviceName}`}
                            onClick={() => openEditDrawer(service)}
                          >
                            <Pencil className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                            <span>Sửa</span>
                          </Button>
                          {service.status === 'ACTIVE' && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="min-h-[34px] px-2.5 text-xs text-nt-crimson-ink hover:bg-nt-crimson-wash"
                              aria-label={`Ngừng hoạt động ${service.serviceName}`}
                              onClick={() => {
                                setDeleteError(null);
                                setDeletingService(service);
                              }}
                            >
                              <Trash2
                                className="h-3.5 w-3.5"
                                strokeWidth={1.5}
                                aria-hidden="true"
                              />
                              <span>Ngừng hoạt động</span>
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {servicesQuery.data && (
            <TablePagination
              page={servicesQuery.data.page}
              size={normalizedSize}
              totalElements={servicesQuery.data.totalElements}
              totalPages={servicesQuery.data.totalPages}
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
        onClose={closeDrawer}
        title={editingService ? 'Chỉnh sửa dịch vụ' : 'Thêm dịch vụ mới'}
        description={
          editingService
            ? `Mã dịch vụ: ${editingService.serviceCode}`
            : 'Nhập tên dịch vụ, thời lượng chuẩn và đơn giá áp dụng tại cơ sở.'
        }
        footer={
          <>
            <Button type="button" variant="secondary" onClick={closeDrawer}>
              Hủy
            </Button>
            <Button type="submit" form="service-catalog-form" disabled={saveMutation.isPending}>
              {saveMutation.isPending
                ? 'Đang lưu…'
                : editingService
                  ? 'Lưu thay đổi'
                  : 'Tạo dịch vụ'}
            </Button>
          </>
        }
      >
        <form
          id="service-catalog-form"
          className="space-y-4"
          noValidate
          onSubmit={form.handleSubmit((values) => {
            setDrawerError(null);
            saveMutation.mutate(values);
          })}
        >
          {drawerError && (
            <Alert variant="destructive">
              <AlertDescription>{drawerError}</AlertDescription>
            </Alert>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="serviceName">Tên dịch vụ</Label>
            <Input
              id="serviceName"
              {...form.register('serviceName')}
              aria-invalid={Boolean(form.formState.errors.serviceName)}
              placeholder="Ví dụ: Khám tổng quát"
            />
            {form.formState.errors.serviceName && (
              <p className="text-xs text-nt-crimson-ink">
                {form.formState.errors.serviceName.message}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="standardDuration">Thời lượng chuẩn (phút)</Label>
            <Input
              id="standardDuration"
              type="number"
              min={1}
              step={1}
              {...form.register('standardDuration', { valueAsNumber: true })}
              aria-invalid={Boolean(form.formState.errors.standardDuration)}
            />
            {form.formState.errors.standardDuration && (
              <p className="text-xs text-nt-crimson-ink">
                {form.formState.errors.standardDuration.message}
              </p>
            )}
            {durationChangedOnEdit && (
              <div
                role="note"
                className="rounded-nt-control border border-nt-amber-border bg-nt-amber-wash px-3 py-2 text-xs text-nt-amber-ink"
              >
                Thay đổi thời lượng chuẩn không cập nhật các khung giờ đã tạo.
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="price">Đơn giá (VND)</Label>
            <Input
              id="price"
              type="number"
              min={0}
              step={1000}
              {...form.register('price', { valueAsNumber: true })}
              aria-invalid={Boolean(form.formState.errors.price)}
            />
            {form.formState.errors.price && (
              <p className="text-xs text-nt-crimson-ink">{form.formState.errors.price.message}</p>
            )}
          </div>

          {editingService && (
            <div className="space-y-1.5">
              <Label htmlFor="status">Trạng thái</Label>
              <select
                id="status"
                {...form.register('status')}
                className="h-11 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink focus:border-nt-brand focus:outline-none"
              >
                <option value="ACTIVE">Hoạt động</option>
                <option value="INACTIVE">Ngừng hoạt động</option>
              </select>
            </div>
          )}
        </form>
      </SlideOverDrawer>

      <ConfirmDialog
        open={deletingService !== null}
        onCancel={() => {
          setDeletingService(null);
          setDeleteError(null);
        }}
        onConfirm={() => {
          if (deletingService) {
            setDeleteError(null);
            deleteMutation.mutate(deletingService.id);
          }
        }}
        title="Ngừng hoạt động dịch vụ"
        description={
          deletingService
            ? `Dịch vụ "${deletingService.serviceName}" sẽ chuyển sang trạng thái ngừng hoạt động và ẩn khỏi luồng đặt hẹn mới.`
            : ''
        }
        confirmLabel="Xác nhận ngừng hoạt động"
        variant="destructive"
        isPending={deleteMutation.isPending}
        errorMessage={deleteError}
      />
    </main>
  );
}
