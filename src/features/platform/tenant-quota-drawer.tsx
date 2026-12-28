'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';

import { Button } from '@/components/ui/button';
import {
  Drawer,
  DrawerBody,
  DrawerCloseButton,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';
import { FormErrorSummary } from '@/components/ui/form-error-summary';
import { SemanticStatusBadge } from '@/components/ui/semantic-status-badge';
import { useFormValidationAnnouncement } from '@/components/ui/use-form-validation-announcement';
import { notifyPortalSessionExpired } from '@/features/auth/portal-session-guard';
import { QuotaLimitField } from '@/features/platform/quota-limit-field';
import {
  ENTERPRISE_QUOTA_PRESET,
  formatQuotaLimit,
  tenantQuotaFormSchema,
  type TenantQuotaFormInput,
  type TenantQuotaFormOutput,
} from '@/features/platform/quota-preset';
import type { TenantMonitoringRow, TenantStatus } from '@/features/platform/tenant.types';

export interface TenantQuotaDrawerProps {
  tenant: TenantMonitoringRow;
  onClose: () => void;
  onUpdated: () => void;
  onRefetchTenant: () => Promise<TenantMonitoringRow | null>;
  onApproveTenant?: (tenant: TenantMonitoringRow) => void;
  onActivateTenant?: (tenant: TenantMonitoringRow) => void;
}

interface QuotaErrorPayload {
  errorCode?: string;
  message?: string;
  data?: Record<string, string>;
}

const QUOTA_FIELD_KEYS = [
  'maxStaffs',
  'dailyTicketQuota',
  'maxServices',
  'maxAppointments',
] as const;

function getDefaultQuotaValues(tenant: TenantMonitoringRow): TenantQuotaFormInput {
  const initialQuotas = tenant.quotas;
  return {
    maxStaffs: initialQuotas?.maxStaffs ?? ENTERPRISE_QUOTA_PRESET.maxStaffs,
    dailyTicketQuota: initialQuotas?.dailyTicketQuota ?? ENTERPRISE_QUOTA_PRESET.dailyTicketQuota,
    maxServices: initialQuotas?.maxServices ?? ENTERPRISE_QUOTA_PRESET.maxServices,
    maxAppointments: initialQuotas?.maxAppointments ?? ENTERPRISE_QUOTA_PRESET.maxAppointments,
  };
}

/**
 * Tenant Quota Drawer (`/admin/tenants?tenant=<id>&drawer=quotas`, Ticket 05).
 * Enforces `ACTIVE`-only editing, `maxStaffs >= 1`, `Không giới hạn` (`-1`)
 * toggles with finite-value restoration, reload-safe `Áp dụng hạn ngạch chuẩn`,
 * and exact `TENANT_012` / `TENANT_013` / `TENANT_014` / `SYS_005` recovery.
 */
export function TenantQuotaDrawer({
  tenant,
  onClose,
  onUpdated,
  onRefetchTenant,
  onApproveTenant,
  onActivateTenant,
}: TenantQuotaDrawerProps) {
  const initialQuotas = tenant.quotas;
  const [presetResetNonce, setPresetResetNonce] = useState(0);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [sys005Failures, setSys005Failures] = useState(0);
  const [tenant013Status, setTenant013Status] = useState<TenantStatus | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const {
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitted },
  } = useForm<TenantQuotaFormInput, unknown, TenantQuotaFormOutput>({
    resolver: zodResolver(tenantQuotaFormSchema),
    defaultValues: getDefaultQuotaValues(tenant),
  });

  const previousTenantIdRef = useRef(tenant.id);
  useEffect(() => {
    if (previousTenantIdRef.current === tenant.id) {
      return;
    }
    previousTenantIdRef.current = tenant.id;
    reset(getDefaultQuotaValues(tenant));
  }, [tenant, reset]);

  const effectiveStatus = tenant013Status ?? tenant.status;
  const isEditable = effectiveStatus === 'ACTIVE' && tenant013Status === null;
  const isNoQuotaState = effectiveStatus === 'PENDING_APPROVAL' || effectiveStatus === 'REJECTED';

  const handleApplyStandardQuota = () => {
    reset({
      maxStaffs: ENTERPRISE_QUOTA_PRESET.maxStaffs,
      dailyTicketQuota: ENTERPRISE_QUOTA_PRESET.dailyTicketQuota,
      maxServices: ENTERPRISE_QUOTA_PRESET.maxServices,
      maxAppointments: ENTERPRISE_QUOTA_PRESET.maxAppointments,
    });
    setPresetResetNonce((prev) => prev + 1);
    setDrawerError(null);
  };

  const onValidSubmit = async (values: TenantQuotaFormOutput) => {
    setDrawerError(null);
    setIsSaving(true);

    try {
      const response = await fetch(`/api/admin/tenants/${encodeURIComponent(tenant.id)}/quotas`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });

      if (response.status === 401) {
        notifyPortalSessionExpired();
        return;
      }

      const payload = (await response.json()) as { success?: boolean } | QuotaErrorPayload;

      if (!response.ok) {
        const err = payload as QuotaErrorPayload;

        if (err.errorCode === 'TENANT_012') {
          const activeCount = tenant.activeStaffCount;
          setError('maxStaffs', {
            type: 'server',
            message:
              typeof activeCount === 'number' && activeCount > 0
                ? `Không thể đặt hạn ngạch nhân sự thấp hơn ${activeCount} nhân sự đang hoạt động.`
                : 'Không thể đặt hạn ngạch nhân sự thấp hơn số nhân sự đang hoạt động.',
          });
          return;
        }

        if (err.errorCode === 'TENANT_013') {
          const refreshed = await onRefetchTenant();
          setTenant013Status(refreshed?.status ?? 'SUSPENDED');
          setDrawerError('Chỉ có thể điều chỉnh hạn ngạch khi cơ sở đang ở trạng thái hoạt động.');
          return;
        }

        if (err.errorCode === 'SYS_005') {
          const nextCount = sys005Failures + 1;
          setSys005Failures(nextCount);
          setDrawerError(
            nextCount >= 2
              ? 'Không thể lưu thay đổi hạn ngạch do sự cố nền tảng. Vui lòng thử lại hoặc Liên hệ hỗ trợ kỹ thuật.'
              : 'Không thể lưu thay đổi hạn ngạch do sự cố nền tảng. Vui lòng thử lại.'
          );
          return;
        }

        if (err.errorCode === 'SYS_002' && err.data) {
          let appliedFieldError = false;
          for (const key of QUOTA_FIELD_KEYS) {
            const message = err.data[key];
            if (message) {
              setError(key, { type: 'server', message });
              appliedFieldError = true;
            }
          }
          if (appliedFieldError) {
            return;
          }
        }

        setDrawerError(err.message ?? 'Không thể cập nhật hạn ngạch. Vui lòng thử lại.');
        return;
      }

      setSys005Failures(0);
      onUpdated();
    } catch {
      setDrawerError('Không thể kết nối đến nền tảng cập nhật hạn ngạch.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleInvalidSubmit = useFormValidationAnnouncement<TenantQuotaFormInput>(() => {
    setDrawerError(null);
  });

  return (
    <Drawer
      open
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isSaving) {
          onClose();
        }
      }}
    >
      <DrawerContent
        preventClose={isSaving}
        showCloseButton={false}
        overlayClassName="bg-nt-platform-rail/50"
        className="bg-nt-platform-surface"
      >
        <DrawerHeader className="p-5">
          <div className="min-w-0 space-y-1">
            <DrawerTitle className="truncate text-lg font-bold text-nt-ink">
              Điều chỉnh hạn ngạch
            </DrawerTitle>
            <DrawerDescription asChild>
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate text-sm font-medium text-nt-ink-muted">
                  {tenant.tenantName}
                </span>
                <SemanticStatusBadge status={effectiveStatus} />
              </div>
            </DrawerDescription>
          </div>
          <DrawerCloseButton disabled={isSaving} />
        </DrawerHeader>

        <DrawerBody className="space-y-5 p-5">
          {effectiveStatus === 'SUSPENDED' && !tenant013Status ? (
            <div
              role="status"
              className="rounded-nt-control border border-nt-amber-border bg-nt-amber-wash p-3.5 text-sm text-nt-amber-ink"
            >
              Cơ sở đang tạm ngưng. Kích hoạt cơ sở trước khi điều chỉnh hạn ngạch.
            </div>
          ) : null}

          {drawerError ? (
            <div
              role="alert"
              className="space-y-3 rounded-nt-control border border-nt-crimson-border bg-nt-crimson-wash p-3.5 text-sm text-nt-crimson-ink"
            >
              <p>{drawerError}</p>
              {sys005Failures > 0 ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={isSaving}
                  onClick={() => void handleSubmit(onValidSubmit, handleInvalidSubmit)()}
                  className="border-nt-crimson-ink text-xs"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Thử lại</span>
                </Button>
              ) : null}
              {tenant013Status === 'PENDING_APPROVAL' && onApproveTenant ? (
                <Button
                  type="button"
                  variant="platform"
                  size="sm"
                  onClick={() => onApproveTenant(tenant)}
                  className="text-xs"
                >
                  Phê duyệt hồ sơ
                </Button>
              ) : null}
              {tenant013Status === 'SUSPENDED' && onActivateTenant ? (
                <Button
                  type="button"
                  variant="platform"
                  size="sm"
                  onClick={() => onActivateTenant(tenant)}
                  className="text-xs"
                >
                  Kích hoạt cơ sở
                </Button>
              ) : null}
              {tenant013Status === 'REJECTED' ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={onClose}
                  className="text-xs"
                >
                  Đóng
                </Button>
              ) : null}
            </div>
          ) : null}

          {isNoQuotaState ? (
            <dl className="space-y-3 rounded-nt-pane border border-nt-rule bg-nt-paper p-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-nt-ink-muted">Hạn ngạch nhân sự</dt>
                <dd className="font-tabular font-semibold">-</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-nt-ink-muted">Hạn ngạch phiếu thứ tự mỗi ngày</dt>
                <dd className="font-tabular font-semibold">-</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-nt-ink-muted">Hạn ngạch dịch vụ</dt>
                <dd className="font-tabular font-semibold">-</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-nt-ink-muted">Hạn ngạch lịch hẹn</dt>
                <dd className="font-tabular font-semibold">-</dd>
              </div>
            </dl>
          ) : !isEditable ? (
            <dl className="space-y-3 rounded-nt-pane border border-nt-rule bg-nt-paper p-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-nt-ink-muted">Hạn ngạch nhân sự</dt>
                <dd className="font-tabular font-semibold">
                  {formatQuotaLimit(initialQuotas?.maxStaffs)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-nt-ink-muted">Hạn ngạch phiếu thứ tự mỗi ngày</dt>
                <dd className="font-tabular font-semibold">
                  {formatQuotaLimit(initialQuotas?.dailyTicketQuota)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-nt-ink-muted">Hạn ngạch dịch vụ</dt>
                <dd className="font-tabular font-semibold">
                  {formatQuotaLimit(initialQuotas?.maxServices)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-nt-ink-muted">Hạn ngạch lịch hẹn</dt>
                <dd className="font-tabular font-semibold">
                  {formatQuotaLimit(initialQuotas?.maxAppointments)}
                </dd>
              </div>
            </dl>
          ) : (
            <form
              id="quota-drawer-form"
              onSubmit={handleSubmit(onValidSubmit, handleInvalidSubmit)}
              className="space-y-5"
              noValidate
            >
              <FormErrorSummary errors={errors} show={isSubmitted && !drawerError} />

              <Controller
                control={control}
                name="maxStaffs"
                render={({ field }) => (
                  <QuotaLimitField
                    ref={field.ref}
                    id="quota-max-staffs"
                    label="Hạn ngạch nhân sự tối đa"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={errors.maxStaffs?.message}
                    disabled={isSaving}
                  />
                )}
              />

              <Controller
                control={control}
                name="dailyTicketQuota"
                render={({ field }) => (
                  <QuotaLimitField
                    key={`dailyTicketQuota-${presetResetNonce}`}
                    ref={field.ref}
                    id="quota-dailyTicketQuota"
                    label="Hạn ngạch phiếu thứ tự mỗi ngày"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    allowUnlimited
                    fallbackFiniteValue={ENTERPRISE_QUOTA_PRESET.dailyTicketQuota}
                    error={errors.dailyTicketQuota?.message}
                    disabled={isSaving}
                  />
                )}
              />

              <Controller
                control={control}
                name="maxServices"
                render={({ field }) => (
                  <QuotaLimitField
                    key={`maxServices-${presetResetNonce}`}
                    ref={field.ref}
                    id="quota-maxServices"
                    label="Hạn ngạch dịch vụ"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    allowUnlimited
                    fallbackFiniteValue={ENTERPRISE_QUOTA_PRESET.maxServices}
                    error={errors.maxServices?.message}
                    disabled={isSaving}
                  />
                )}
              />

              <Controller
                control={control}
                name="maxAppointments"
                render={({ field }) => (
                  <QuotaLimitField
                    key={`maxAppointments-${presetResetNonce}`}
                    ref={field.ref}
                    id="quota-maxAppointments"
                    label="Hạn ngạch lịch hẹn tương lai"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    allowUnlimited
                    fallbackFiniteValue={ENTERPRISE_QUOTA_PRESET.maxAppointments}
                    error={errors.maxAppointments?.message}
                    disabled={isSaving}
                  />
                )}
              />

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleApplyStandardQuota}
                className="w-full border-nt-platform-accent bg-nt-platform-accent-wash text-xs text-nt-platform-accent hover:bg-nt-platform-accent-wash/80 focus-visible:outline-nt-focus-ring-platform"
              >
                Áp dụng hạn ngạch chuẩn
              </Button>
            </form>
          )}
        </DrawerBody>

        <DrawerFooter className="p-4">
          <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
            Đóng
          </Button>
          {isEditable ? (
            <Button type="submit" variant="platform" form="quota-drawer-form" disabled={isSaving}>
              {isSaving ? 'Đang lưu...' : 'Lưu hạn ngạch'}
            </Button>
          ) : null}
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
