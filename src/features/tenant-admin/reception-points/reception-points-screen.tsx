'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Eye, Plus, Power, Printer, QrCode, RefreshCw } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';

import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  ArchitecturalPane,
  ArchitecturalPaneContent,
  ArchitecturalPaneDescription,
  ArchitecturalPaneHeader,
  ArchitecturalPaneTitle,
} from '@/components/ui/architectural-pane';
import { Button } from '@/components/ui/button';
import { DataTable, DataTableCaption, DataTableHead } from '@/components/ui/data-table';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FormPaneSkeleton, TableSkeleton } from '@/components/ui/skeleton';
import { ConfirmDialog } from '@/features/tenant-admin/components/confirm-dialog';
import { SlideOverDrawer } from '@/features/tenant-admin/components/slide-over-drawer';
import { TenantStatusBadge } from '@/features/tenant-admin/components/tenant-status-badge';
import {
  type CreateReceptionPointPayload,
  createReceptionPointSchema,
  type ReceptionPointItem,
  type ReceptionQrPayload,
} from '@/features/tenant-admin/reception-points/reception-points.schema';
import type { ServiceItem } from '@/features/tenant-admin/services/service-catalog.schema';
import {
  parseTenantAdminResponse,
  TenantAdminApiError,
} from '@/features/tenant-admin/tenant-admin-api';
import type { PaginatedResult } from '@/lib/bff/pagination';

export interface ReceptionPointsScreenProps {
  tenantSlug: string;
}

/**
 * Reception Points and QR code management console at `/<tenantSlug>/tenant/reception-points`.
 * Strictly exposes create, list, read-only detail, PATCH /status, QR preview, and rotate only.
 */
export function ReceptionPointsScreen({ tenantSlug }: ReceptionPointsScreenProps) {
  const queryClient = useQueryClient();

  const [createOpen, setCreateOpen] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const [rotatingPoint, setRotatingPoint] = useState<ReceptionPointItem | null>(null);
  const [rotateError, setRotateError] = useState<string | null>(null);

  const [deactivatingPoint, setDeactivatingPoint] = useState<ReceptionPointItem | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const pointsQuery = useQuery({
    queryKey: ['tenant-reception-points', tenantSlug],
    queryFn: async () => {
      const response = await fetch('/api/tenant/reception-points', { cache: 'no-store' });
      return parseTenantAdminResponse<ReceptionPointItem[]>(response);
    },
  });

  const activeServicesQuery = useQuery({
    queryKey: ['tenant-active-services-for-reception', tenantSlug],
    enabled: createOpen,
    queryFn: async () => {
      const response = await fetch('/api/tenant/services?status=ACTIVE&size=100&page=1', {
        cache: 'no-store',
      });
      return parseTenantAdminResponse<PaginatedResult<ServiceItem>>(response);
    },
  });

  const points = pointsQuery.data ?? [];
  const selectedPoint = points.find((point) => point.id === selectedPointId) ?? null;

  // Never issue GET .../qr for INACTIVE points (CHECKIN_003).
  const canFetchQr = selectedPoint !== null && selectedPoint.status === 'ACTIVE';

  const qrQuery = useQuery({
    queryKey: ['tenant-reception-point-qr', tenantSlug, selectedPoint?.id],
    enabled: canFetchQr,
    queryFn: async () => {
      const response = await fetch(
        `/api/tenant/reception-points/${encodeURIComponent(selectedPoint!.id)}/qr`,
        { cache: 'no-store' }
      );
      return parseTenantAdminResponse<ReceptionQrPayload>(response);
    },
  });

  // Auto-refresh DYNAMIC QR before remainingSeconds reaches 0.
  const { refetch: refetchQr, dataUpdatedAt: qrUpdatedAt } = qrQuery;
  const qrToken = qrQuery.data?.qrToken ?? null;
  const qrRemainingSeconds = qrQuery.data?.remainingSeconds ?? null;
  const qrMode = qrQuery.data?.qrMode ?? selectedPoint?.qrMode ?? null;
  const [countdownSeconds, setCountdownSeconds] = useState<number | null>(null);

  useEffect(() => {
    if (!canFetchQr || qrMode !== 'DYNAMIC' || qrRemainingSeconds === null) {
      setCountdownSeconds(null);
      return;
    }

    setCountdownSeconds(Math.max(0, qrRemainingSeconds));
    const refreshDelayMs = Math.max(1000, (qrRemainingSeconds - 2) * 1000);
    const refreshTimer = window.setTimeout(() => {
      void refetchQr();
    }, refreshDelayMs);

    const tickInterval = window.setInterval(() => {
      setCountdownSeconds((prev) => (prev !== null && prev > 0 ? prev - 1 : 0));
    }, 1000);

    return () => {
      window.clearTimeout(refreshTimer);
      window.clearInterval(tickInterval);
    };
  }, [canFetchQr, qrMode, qrRemainingSeconds, qrToken, qrUpdatedAt, refetchQr]);

  const form = useForm<CreateReceptionPointPayload>({
    resolver: zodResolver(createReceptionPointSchema) as never,
    defaultValues: {
      pointCode: '',
      pointName: '',
      locationLabel: '',
      serviceId: '',
      qrMode: 'DYNAMIC',
      rotationSeconds: 60,
    },
  });

  const watchedQrMode = form.watch('qrMode');

  const createMutation = useMutation({
    mutationFn: async (values: CreateReceptionPointPayload) => {
      const response = await fetch('/api/tenant/reception-points', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      return parseTenantAdminResponse<ReceptionPointItem>(response);
    },
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: ['tenant-reception-points', tenantSlug] });
      setCreateOpen(false);
      setCreateError(null);
      setSelectedPointId(created.id);
    },
    onError: (error) => {
      if (error instanceof TenantAdminApiError) {
        if (error.fieldErrors) {
          for (const [field, message] of Object.entries(error.fieldErrors)) {
            if (
              field === 'pointCode' ||
              field === 'pointName' ||
              field === 'locationLabel' ||
              field === 'serviceId' ||
              field === 'qrMode' ||
              field === 'rotationSeconds'
            ) {
              form.setError(field, { type: 'server', message });
            }
          }
        }
        setCreateError(error.message);
      } else {
        setCreateError('Không thể tạo điểm tiếp đón. Vui lòng thử lại.');
      }
    },
  });

  const statusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: 'ACTIVE' | 'INACTIVE' }) => {
      const response = await fetch(
        `/api/tenant/reception-points/${encodeURIComponent(id)}/status`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status }),
        }
      );
      return parseTenantAdminResponse<ReceptionPointItem>(response);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['tenant-reception-points', tenantSlug] });
      setDeactivatingPoint(null);
      setStatusError(null);
    },
    onError: (error) => {
      setStatusError(
        error instanceof TenantAdminApiError
          ? error.message
          : 'Không thể cập nhật trạng thái điểm tiếp đón. Vui lòng thử lại.'
      );
    },
  });

  const rotateMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await fetch(
        `/api/tenant/reception-points/${encodeURIComponent(id)}/rotate-static-qr`,
        { method: 'POST' }
      );
      return parseTenantAdminResponse<ReceptionQrPayload>(response);
    },
    onSuccess: (rotatedQr, id) => {
      queryClient.setQueryData(['tenant-reception-point-qr', tenantSlug, id], rotatedQr);
      setRotatingPoint(null);
      setRotateError(null);
    },
    onError: (error) => {
      setRotateError(
        error instanceof TenantAdminApiError
          ? error.message
          : 'Không thể làm mới mã QR. Vui lòng thử lại.'
      );
    },
  });

  const handleCopyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      setCopiedUrl(false);
    }
  };

  const openCreateDrawer = () => {
    setCreateError(null);
    form.reset({
      pointCode: '',
      pointName: '',
      locationLabel: '',
      serviceId: '',
      qrMode: 'DYNAMIC',
      rotationSeconds: 60,
    });
    setCreateOpen(true);
  };

  return (
    <main data-mode="operational" className="flex-1 bg-nt-paper px-4 py-6 text-nt-ink sm:px-6">
      <div className="mx-auto max-w-[1240px] space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-nt-rule pb-4">
          <div className="space-y-1">
            <h1 className="text-xl font-semibold tracking-tight text-nt-ink">Điểm tiếp đón</h1>
            <p className="text-sm text-nt-ink-muted">
              Quản lý điểm quét mã QR check-in tại sảnh và quầy phục vụ.
            </p>
          </div>
          <Button type="button" onClick={openCreateDrawer}>
            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <span>Tạo điểm tiếp đón</span>
          </Button>
        </header>

        {pointsQuery.isError && (
          <Alert variant="destructive">
            <AlertDescription>
              {pointsQuery.error instanceof TenantAdminApiError
                ? pointsQuery.error.message
                : 'Không thể tải danh sách điểm tiếp đón. Vui lòng thử lại.'}
            </AlertDescription>
          </Alert>
        )}

        {statusError && deactivatingPoint === null && (
          <Alert variant="destructive">
            <AlertDescription>{statusError}</AlertDescription>
          </Alert>
        )}

        <div className="grid gap-5 lg:grid-cols-12">
          <section className="overflow-hidden rounded-nt-pane border border-nt-rule bg-nt-surface lg:col-span-7">
            <div className="overflow-x-auto">
              <DataTable>
                <DataTableCaption>Danh sách điểm tiếp đón</DataTableCaption>
                <thead>
                  <tr className="border-b border-nt-rule bg-nt-paper text-xs font-semibold text-nt-ink-muted">
                    <DataTableHead>Mã điểm</DataTableHead>
                    <DataTableHead>Tên & vị trí</DataTableHead>
                    <DataTableHead>Chế độ QR</DataTableHead>
                    <DataTableHead>Trạng thái</DataTableHead>
                    <DataTableHead className="text-right">Thao tác</DataTableHead>
                  </tr>
                </thead>
                <tbody className="divide-y divide-nt-rule">
                  {pointsQuery.isLoading ? (
                    <tr>
                      <td colSpan={5} className="p-0">
                        <TableSkeleton
                          rows={4}
                          columns={5}
                          showHeader={false}
                          surface="bare"
                          label="Đang tải danh sách điểm tiếp đón…"
                        />
                      </td>
                    </tr>
                  ) : points.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-10 text-center">
                        <div className="mx-auto flex max-w-md flex-col items-center gap-3">
                          <p className="text-sm font-medium text-nt-ink">
                            Chưa có điểm tiếp đón nào được tạo.
                          </p>
                          <p className="text-xs text-nt-ink-muted">
                            Tạo điểm tiếp đón đầu tiên để hiển thị mã QR check-in tại quầy.
                          </p>
                          <Button
                            type="button"
                            size="sm"
                            className="min-h-[38px]"
                            onClick={openCreateDrawer}
                          >
                            <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                            <span>Tạo điểm tiếp đón đầu tiên</span>
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    points.map((point) => {
                      const isSelected = point.id === selectedPointId;
                      return (
                        <tr
                          key={point.id}
                          className={isSelected ? 'bg-nt-brand-wash/40' : 'hover:bg-nt-paper/60'}
                        >
                          <td className="px-4 py-3 font-mono text-xs font-semibold text-nt-ink">
                            {point.pointCode}
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-nt-ink">{point.pointName}</p>
                            <p className="text-xs text-nt-ink-muted">
                              {point.locationLabel || 'Chưa gắn vị trí'} ·{' '}
                              {point.serviceName || 'Tiếp đón chung'}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-xs text-nt-ink-muted">
                            {point.qrMode === 'DYNAMIC'
                              ? `QR động (${point.rotationSeconds ?? 60}s)`
                              : 'QR tĩnh'}
                          </td>
                          <td className="px-4 py-3">
                            <TenantStatusBadge status={point.status} />
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                className="min-h-[34px] px-2.5 text-xs"
                                aria-label={`Xem chi tiết ${point.pointName}`}
                                onClick={() => setSelectedPointId(point.id)}
                              >
                                <Eye className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                                <span>Xem QR</span>
                              </Button>
                              {point.status === 'ACTIVE' ? (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="min-h-[34px] px-2.5 text-xs"
                                  aria-label={`Đóng điểm tiếp đón ${point.pointName}`}
                                  onClick={() => {
                                    setStatusError(null);
                                    setDeactivatingPoint(point);
                                  }}
                                >
                                  <Power
                                    className="h-3.5 w-3.5"
                                    strokeWidth={1.5}
                                    aria-hidden="true"
                                  />
                                  <span>Đóng điểm</span>
                                </Button>
                              ) : (
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  className="min-h-[34px] px-2.5 text-xs"
                                  aria-label={`Mở lại điểm tiếp đón ${point.pointName}`}
                                  disabled={statusMutation.isPending}
                                  onClick={() => {
                                    setStatusError(null);
                                    statusMutation.mutate({ id: point.id, status: 'ACTIVE' });
                                  }}
                                >
                                  <Power
                                    className="h-3.5 w-3.5"
                                    strokeWidth={1.5}
                                    aria-hidden="true"
                                  />
                                  <span>Mở lại</span>
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </DataTable>
            </div>
          </section>

          <section className="lg:col-span-5">
            {!selectedPoint ? (
              <ArchitecturalPane>
                <ArchitecturalPaneContent className="py-10 text-center text-sm text-nt-ink-muted">
                  Chọn một điểm tiếp đón bên trái để xem thông tin chi tiết và mã QR.
                </ArchitecturalPaneContent>
              </ArchitecturalPane>
            ) : (
              <ArchitecturalPane>
                <ArchitecturalPaneHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <ArchitecturalPaneTitle>{selectedPoint.pointName}</ArchitecturalPaneTitle>
                      <ArchitecturalPaneDescription>
                        Mã điểm:{' '}
                        <span className="font-mono font-semibold text-nt-ink">
                          {selectedPoint.pointCode}
                        </span>
                      </ArchitecturalPaneDescription>
                    </div>
                    <TenantStatusBadge status={selectedPoint.status} />
                  </div>
                </ArchitecturalPaneHeader>

                <ArchitecturalPaneContent className="space-y-4">
                  <dl className="grid grid-cols-2 gap-3 rounded-nt-control border border-nt-rule bg-nt-paper p-3.5 text-xs">
                    <div>
                      <dt className="text-nt-ink-muted">Vị trí</dt>
                      <dd className="mt-0.5 font-medium text-nt-ink">
                        {selectedPoint.locationLabel || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-nt-ink-muted">Dịch vụ liên kết</dt>
                      <dd className="mt-0.5 font-medium text-nt-ink">
                        {selectedPoint.serviceName || 'Tiếp đón chung'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-nt-ink-muted">Chế độ mã QR</dt>
                      <dd className="mt-0.5 font-medium text-nt-ink">
                        {selectedPoint.qrMode === 'DYNAMIC' ? 'Mã QR động' : 'Mã QR tĩnh'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-nt-ink-muted">Chu kỳ xoay vòng</dt>
                      <dd className="font-tabular mt-0.5 font-medium text-nt-ink">
                        {selectedPoint.qrMode === 'DYNAMIC'
                          ? `${selectedPoint.rotationSeconds ?? 60} giây`
                          : 'Không tự động hết hạn'}
                      </dd>
                    </div>
                  </dl>

                  {selectedPoint.status === 'INACTIVE' ? (
                    <div
                      role="status"
                      className="rounded-nt-control border border-dashed border-nt-rule-strong bg-nt-well p-6 text-center text-sm text-nt-ink-muted"
                    >
                      <QrCode
                        className="mx-auto mb-2 h-8 w-8 text-nt-ink-subtle"
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                      <p className="font-medium text-nt-ink">Điểm tiếp đón đang đóng</p>
                      <p className="mt-1 text-xs">
                        Mở lại điểm tiếp đón để tạo và hiển thị mã QR cho khách hàng quét.
                      </p>
                    </div>
                  ) : qrQuery.isLoading ? (
                    <FormPaneSkeleton fields={2} showActions={false} label="Đang tải mã QR…" />
                  ) : qrQuery.isError ? (
                    <Alert variant="destructive">
                      <AlertDescription>
                        {qrQuery.error instanceof TenantAdminApiError
                          ? qrQuery.error.message
                          : 'Không thể tải mã QR. Vui lòng thử lại.'}
                      </AlertDescription>
                    </Alert>
                  ) : qrQuery.data ? (
                    <div className="space-y-3 rounded-nt-control border border-nt-rule bg-nt-paper p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-nt-ink">
                          {selectedPoint.qrMode === 'STATIC'
                            ? 'Áp phích QR tĩnh tại điểm tiếp đón'
                            : 'Mã QR động đang hiển thị'}
                        </span>
                        {selectedPoint.qrMode === 'DYNAMIC' && countdownSeconds !== null && (
                          <span className="font-tabular rounded-nt-instrument border border-nt-brand-border bg-nt-brand-wash px-2 py-0.5 text-xs font-semibold text-nt-brand">
                            Làm mới sau {countdownSeconds}s
                          </span>
                        )}
                      </div>

                      <div className="flex flex-col items-center rounded-nt-control border border-nt-rule bg-nt-surface p-4 text-center">
                        <QRCodeSVG
                          value={qrQuery.data.checkInUrl}
                          size={192}
                          level="M"
                          includeMargin
                          fgColor="var(--nt-ink)"
                          bgColor="var(--nt-surface)"
                          role="img"
                          aria-label={`Mã QR check-in ${selectedPoint.pointName}`}
                        />
                        <p className="mt-2 break-all font-mono text-[11px] text-nt-ink-muted">
                          {qrQuery.data.checkInUrl}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          className="min-h-[36px] text-xs"
                          onClick={() => void handleCopyUrl(qrQuery.data!.checkInUrl)}
                        >
                          <Copy className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                          <span>{copiedUrl ? 'Đã sao chép' : 'Sao chép đường dẫn'}</span>
                        </Button>

                        {selectedPoint.qrMode === 'STATIC' && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="min-h-[36px] text-xs"
                            onClick={() => window.print()}
                          >
                            <Printer className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                            <span>In áp phích QR</span>
                          </Button>
                        )}

                        <Button
                          type="button"
                          variant="default"
                          size="sm"
                          className="min-h-[36px] text-xs"
                          onClick={() => {
                            setRotateError(null);
                            setRotatingPoint(selectedPoint);
                          }}
                        >
                          <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                          <span>Làm mới mã QR</span>
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </ArchitecturalPaneContent>
              </ArchitecturalPane>
            )}
          </section>
        </div>
      </div>

      <SlideOverDrawer
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          setCreateError(null);
        }}
        title="Tạo điểm tiếp đón mới"
        description="Điểm tiếp đón không hỗ trợ chỉnh sửa hoặc xóa sau khi tạo; bạn có thể đóng hoặc mở lại khi cần."
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setCreateOpen(false);
                setCreateError(null);
              }}
            >
              Hủy
            </Button>
            <Button
              type="submit"
              form="create-reception-point-form"
              disabled={createMutation.isPending}
            >
              {createMutation.isPending ? 'Đang tạo…' : 'Tạo điểm tiếp đón'}
            </Button>
          </>
        }
      >
        <form
          id="create-reception-point-form"
          className="space-y-4"
          noValidate
          onSubmit={form.handleSubmit((values) => {
            setCreateError(null);
            createMutation.mutate(values);
          })}
        >
          {createError && (
            <Alert variant="destructive">
              <AlertDescription>{createError}</AlertDescription>
            </Alert>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="rp-pointCode">Mã điểm tiếp đón</Label>
            <Input
              id="rp-pointCode"
              {...form.register('pointCode')}
              placeholder="Ví dụ: LOBBY-01"
              className="font-mono uppercase"
              aria-invalid={Boolean(form.formState.errors.pointCode)}
            />
            {form.formState.errors.pointCode && (
              <p className="text-xs text-nt-crimson-ink">
                {form.formState.errors.pointCode.message}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="rp-pointName">Tên điểm tiếp đón</Label>
            <Input
              id="rp-pointName"
              {...form.register('pointName')}
              placeholder="Ví dụ: Sảnh tiếp đón tầng 1"
              aria-invalid={Boolean(form.formState.errors.pointName)}
            />
            {form.formState.errors.pointName && (
              <p className="text-xs text-nt-crimson-ink">
                {form.formState.errors.pointName.message}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="rp-locationLabel">Vị trí hiển thị (không bắt buộc)</Label>
            <Input
              id="rp-locationLabel"
              {...form.register('locationLabel')}
              placeholder="Ví dụ: Tầng 1 — Khu A"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="rp-serviceId">Dịch vụ liên kết (không bắt buộc)</Label>
            <select
              id="rp-serviceId"
              {...form.register('serviceId')}
              className="h-11 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink focus:border-nt-brand focus:outline-none"
            >
              <option value="">Tiếp đón chung (tất cả dịch vụ)</option>
              {(activeServicesQuery.data?.items ?? []).map((service) => (
                <option key={service.id} value={service.id}>
                  {service.serviceName} ({service.serviceCode})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="rp-qrMode">Chế độ mã QR</Label>
            <select
              id="rp-qrMode"
              {...form.register('qrMode')}
              className="h-11 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink focus:border-nt-brand focus:outline-none"
            >
              <option value="DYNAMIC">Mã QR động (xoay vòng định kỳ)</option>
              <option value="STATIC">Mã QR tĩnh (in áp phích tại quầy)</option>
            </select>
          </div>

          {watchedQrMode === 'DYNAMIC' && (
            <div className="space-y-1.5">
              <Label htmlFor="rp-rotationSeconds">Chu kỳ xoay vòng (giây)</Label>
              <Input
                id="rp-rotationSeconds"
                type="number"
                min={15}
                step={1}
                {...form.register('rotationSeconds', { valueAsNumber: true })}
                aria-invalid={Boolean(form.formState.errors.rotationSeconds)}
              />
              {form.formState.errors.rotationSeconds && (
                <p className="text-xs text-nt-crimson-ink">
                  {form.formState.errors.rotationSeconds.message}
                </p>
              )}
            </div>
          )}
        </form>
      </SlideOverDrawer>

      <ConfirmDialog
        open={rotatingPoint !== null}
        onCancel={() => {
          setRotatingPoint(null);
          setRotateError(null);
        }}
        onConfirm={() => {
          if (rotatingPoint) {
            setRotateError(null);
            rotateMutation.mutate(rotatingPoint.id);
          }
        }}
        title="Xác nhận làm mới mã QR"
        description="Nền tảng sẽ tạo mới và vô hiệu hóa mã QR đang hiển thị ngay lập tức."
        confirmLabel="Làm mới mã QR"
        cancelLabel="Hủy"
        variant="warning"
        isPending={rotateMutation.isPending}
        errorMessage={rotateError}
      />

      <ConfirmDialog
        open={deactivatingPoint !== null}
        onCancel={() => {
          setDeactivatingPoint(null);
          setStatusError(null);
        }}
        onConfirm={() => {
          if (deactivatingPoint) {
            setStatusError(null);
            statusMutation.mutate({ id: deactivatingPoint.id, status: 'INACTIVE' });
          }
        }}
        title="Xác nhận đóng điểm tiếp đón"
        description="Khách hàng sẽ không thể tiếp tục quét mã tại điểm này cho đến khi mở lại"
        confirmLabel="Đóng điểm tiếp đón"
        cancelLabel="Hủy"
        variant="warning"
        isPending={statusMutation.isPending}
        errorMessage={statusError}
      />
    </main>
  );
}
