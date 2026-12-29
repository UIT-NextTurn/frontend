'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, ExternalLink, Eye, Plus, Power, QrCode, RefreshCw } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useRef, useState } from 'react';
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
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { DataTable, DataTableCaption, DataTableHead } from '@/components/ui/data-table';
import { FormErrorSummary } from '@/components/ui/form-error-summary';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { useLiveAnnouncer } from '@/components/ui/live-announcer';
import { QueryErrorBanner } from '@/components/ui/query-error-banner';
import { Select } from '@/components/ui/select';
import { FormPaneSkeleton, TableSkeleton } from '@/components/ui/skeleton';
import { useFormValidationAnnouncement } from '@/components/ui/use-form-validation-announcement';
import { SlideOverDrawer } from '@/features/tenant-admin/components/slide-over-drawer';
import { TenantStatusBadge } from '@/features/tenant-admin/components/tenant-status-badge';
import { ReceptionQrPoster } from '@/features/tenant-admin/reception-points/reception-qr-poster';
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
import { tenantAdminQueryKeys } from '@/features/tenant-admin/tenant-admin-query-keys';
import type { PaginatedResult } from '@/lib/bff/pagination';
import { type CopyFeedbackStatus, copyTextWithFallback } from '@/lib/clipboard';

export interface ReceptionPointsScreenProps {
  tenantSlug: string;
}

/**
 * Reception Points and QR code management console at `/<tenantSlug>/tenant/reception-points`.
 * Strictly exposes create, list, read-only detail, PATCH /status, QR preview, and rotate only.
 */
export function ReceptionPointsScreen({ tenantSlug }: ReceptionPointsScreenProps) {
  const queryClient = useQueryClient();
  const { announce } = useLiveAnnouncer();

  const [createOpen, setCreateOpen] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<CopyFeedbackStatus>('idle');
  const [copyError, setCopyError] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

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
    queryKey: tenantAdminQueryKeys.activeServicesForReception(tenantSlug),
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

  const handleInvalidSubmit = useFormValidationAnnouncement<CreateReceptionPointPayload>(() => {
    setCreateError(null);
  });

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

  const handleSelectPoint = (pointId: string) => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    setCopyStatus('idle');
    setCopyError(null);
    setSelectedPointId(pointId);
  };

  const handleCopyUrl = async (url: string) => {
    const copied = await copyTextWithFallback(url);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }

    if (copied) {
      setCopyStatus('copied');
      setCopyError(null);
      announce('Đã sao chép đường dẫn check-in vào bảng nhớ tạm.', 'polite');
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopyStatus('idle');
      }, 2000);
      return;
    }

    const message = 'Không thể sao chép đường dẫn tự động. Vui lòng sao chép thủ công.';
    setCopyStatus('error');
    setCopyError(message);
    announce(message, 'assertive');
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
    <div
      data-mode="operational"
      className="flex-1 bg-nt-paper px-4 py-6 text-nt-ink sm:px-6 print:bg-nt-surface print:p-0"
    >
      <div className="mx-auto max-w-[1240px] space-y-5 print:max-w-none print:space-y-0">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-nt-rule pb-4 print:hidden">
          <div className="space-y-1">
            <h1 className="text-xl font-semibold tracking-tight text-nt-ink">Điểm tiếp đón</h1>
            <p className="text-sm text-nt-ink-muted">
              Quản lý điểm quét mã QR check-in tại sảnh và quầy phục vụ.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="secondary">
              <a
                href={`/${encodeURIComponent(tenantSlug)}/display`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Mở màn hình sảnh</span>
              </a>
            </Button>
            <Button type="button" onClick={openCreateDrawer}>
              <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Tạo điểm tiếp đón</span>
            </Button>
          </div>
        </header>

        {pointsQuery.isError && (
          <QueryErrorBanner
            className="print:hidden"
            message={
              pointsQuery.error instanceof TenantAdminApiError
                ? pointsQuery.error.message
                : 'Không thể tải danh sách điểm tiếp đón. Vui lòng thử lại.'
            }
            onRetry={() => void pointsQuery.refetch()}
            isRetrying={pointsQuery.isFetching}
          />
        )}

        {statusError && deactivatingPoint === null && (
          <Alert variant="destructive" className="print:hidden">
            <AlertDescription>{statusError}</AlertDescription>
          </Alert>
        )}

        <div className="grid gap-5 lg:grid-cols-12 print:block">
          <section className="overflow-hidden rounded-nt-pane border border-nt-rule bg-nt-surface lg:col-span-7 print:hidden">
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
                                aria-label={`Xem QR ${point.pointName}`}
                                aria-pressed={isSelected}
                                onClick={() => handleSelectPoint(point.id)}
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

          <section className="lg:col-span-5 print:w-full">
            {!selectedPoint ? (
              <ArchitecturalPane className="print:hidden">
                <ArchitecturalPaneContent className="py-10 text-center text-sm text-nt-ink-muted">
                  Chọn một điểm tiếp đón bên trái để xem thông tin chi tiết và mã QR.
                </ArchitecturalPaneContent>
              </ArchitecturalPane>
            ) : (
              <ArchitecturalPane className="print:border-0 print:bg-nt-surface print:shadow-none">
                <ArchitecturalPaneHeader className="print:hidden">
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

                <ArchitecturalPaneContent className="space-y-4 print:space-y-0 print:p-0">
                  <dl className="grid grid-cols-2 gap-3 rounded-nt-control border border-nt-rule bg-nt-paper p-3.5 text-xs print:hidden">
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
                      className="rounded-nt-control border border-dashed border-nt-rule-strong bg-nt-well p-6 text-center text-sm text-nt-ink-muted print:hidden"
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
                    <div className="print:hidden">
                      <FormPaneSkeleton fields={2} showActions={false} label="Đang tải mã QR…" />
                    </div>
                  ) : qrQuery.isError ? (
                    <QueryErrorBanner
                      className="print:hidden"
                      message={
                        qrQuery.error instanceof TenantAdminApiError
                          ? qrQuery.error.message
                          : 'Không thể tải mã QR. Vui lòng thử lại.'
                      }
                      onRetry={() => void qrQuery.refetch()}
                      isRetrying={qrQuery.isFetching}
                    />
                  ) : qrQuery.data ? (
                    selectedPoint.qrMode === 'STATIC' ? (
                      <div className="space-y-3 print:space-y-0">
                        <ReceptionQrPoster
                          tenantSlug={tenantSlug}
                          point={selectedPoint}
                          qr={qrQuery.data}
                          secondaryActions={
                            <>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="min-h-[38px] text-xs text-nt-ink-muted hover:text-nt-ink"
                                onClick={() => void handleCopyUrl(qrQuery.data!.checkInUrl)}
                              >
                                <Copy
                                  className="h-3.5 w-3.5"
                                  strokeWidth={1.5}
                                  aria-hidden="true"
                                />
                                <span>
                                  {copyStatus === 'copied' ? 'Đã sao chép' : 'Sao chép đường dẫn'}
                                </span>
                              </Button>

                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="min-h-[38px] text-xs text-nt-ink-muted hover:text-nt-ink"
                                onClick={() => {
                                  setRotateError(null);
                                  setRotatingPoint(selectedPoint);
                                }}
                              >
                                <RefreshCw
                                  className="h-3.5 w-3.5"
                                  strokeWidth={1.5}
                                  aria-hidden="true"
                                />
                                <span>Làm mới mã QR</span>
                              </Button>
                            </>
                          }
                        />

                        {copyStatus === 'error' && copyError && (
                          <Alert variant="destructive" className="print:hidden">
                            <AlertDescription>{copyError}</AlertDescription>
                          </Alert>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-3 rounded-nt-control border border-nt-rule bg-nt-paper p-4 print:hidden">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-nt-ink">
                            Mã QR động đang hiển thị
                          </span>
                          {countdownSeconds !== null && (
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

                        {copyStatus === 'error' && copyError && (
                          <Alert variant="destructive">
                            <AlertDescription>{copyError}</AlertDescription>
                          </Alert>
                        )}

                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="min-h-[36px] text-xs"
                            onClick={() => void handleCopyUrl(qrQuery.data!.checkInUrl)}
                          >
                            <Copy className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                            <span>
                              {copyStatus === 'copied' ? 'Đã sao chép' : 'Sao chép đường dẫn'}
                            </span>
                          </Button>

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
                            <RefreshCw
                              className="h-3.5 w-3.5"
                              strokeWidth={1.5}
                              aria-hidden="true"
                            />
                            <span>Làm mới mã QR</span>
                          </Button>
                        </div>
                      </div>
                    )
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
        preventClose={createMutation.isPending}
        isDirty={form.formState.isDirty}
        title="Tạo điểm tiếp đón mới"
        description="Điểm tiếp đón không hỗ trợ chỉnh sửa hoặc xóa sau khi tạo; bạn có thể đóng hoặc mở lại khi cần."
        footer={({ requestClose }) => (
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={createMutation.isPending}
              onClick={requestClose}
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
        )}
      >
        <form
          id="create-reception-point-form"
          className="space-y-4"
          noValidate
          onSubmit={form.handleSubmit((values) => {
            setCreateError(null);
            createMutation.mutate(values);
          }, handleInvalidSubmit)}
        >
          {createError && (
            <Alert variant="destructive">
              <AlertDescription>{createError}</AlertDescription>
            </Alert>
          )}

          <FormErrorSummary
            errors={form.formState.errors}
            show={form.formState.isSubmitted && !createError}
          />

          <FormField
            id="rp-pointCode"
            label="Mã điểm tiếp đón"
            required
            error={form.formState.errors.pointCode?.message}
          >
            <Input
              {...form.register('pointCode')}
              placeholder="Ví dụ: LOBBY-01"
              className="font-mono uppercase"
            />
          </FormField>

          <FormField
            id="rp-pointName"
            label="Tên điểm tiếp đón"
            required
            error={form.formState.errors.pointName?.message}
          >
            <Input {...form.register('pointName')} placeholder="Ví dụ: Sảnh tiếp đón tầng 1" />
          </FormField>

          <FormField
            id="rp-locationLabel"
            label="Vị trí hiển thị (không bắt buộc)"
            error={form.formState.errors.locationLabel?.message}
          >
            <Input {...form.register('locationLabel')} placeholder="Ví dụ: Tầng 1 — Khu A" />
          </FormField>

          <FormField
            id="rp-serviceId"
            label="Dịch vụ liên kết (không bắt buộc)"
            error={form.formState.errors.serviceId?.message}
          >
            <Select {...form.register('serviceId')} className="h-11 min-h-0 px-3 py-0">
              <option value="">Tiếp đón chung (tất cả dịch vụ)</option>
              {(activeServicesQuery.data?.items ?? []).map((service) => (
                <option key={service.id} value={service.id}>
                  {service.serviceName} ({service.serviceCode})
                </option>
              ))}
            </Select>
          </FormField>

          <FormField
            id="rp-qrMode"
            label="Chế độ mã QR"
            required
            error={form.formState.errors.qrMode?.message}
          >
            <Select {...form.register('qrMode')} className="h-11 min-h-0 px-3 py-0">
              <option value="DYNAMIC">Mã QR động (xoay vòng định kỳ)</option>
              <option value="STATIC">Mã QR tĩnh (in áp phích tại quầy)</option>
            </Select>
          </FormField>

          {watchedQrMode === 'DYNAMIC' && (
            <FormField
              id="rp-rotationSeconds"
              label="Chu kỳ xoay vòng (giây)"
              required
              error={form.formState.errors.rotationSeconds?.message}
            >
              <Input
                type="number"
                min={15}
                step={1}
                {...form.register('rotationSeconds', { valueAsNumber: true })}
              />
            </FormField>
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
    </div>
  );
}
