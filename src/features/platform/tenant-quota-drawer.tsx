'use client';

import { RefreshCw } from 'lucide-react';
import { useState, type FormEvent } from 'react';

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
import { SemanticStatusBadge } from '@/components/ui/semantic-status-badge';
import { QuotaLimitField } from '@/features/platform/quota-limit-field';
import {
  ENTERPRISE_QUOTA_PRESET,
  formatQuotaLimit,
  validateQuotaInputs,
  type TenantQuotaDto,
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
  const [maxStaffs, setMaxStaffs] = useState<number | string>(
    initialQuotas?.maxStaffs ?? ENTERPRISE_QUOTA_PRESET.maxStaffs
  );
  const [dailyTicketQuota, setDailyTicketQuota] = useState<number | string>(
    initialQuotas?.dailyTicketQuota ?? ENTERPRISE_QUOTA_PRESET.dailyTicketQuota
  );
  const [maxServices, setMaxServices] = useState<number | string>(
    initialQuotas?.maxServices ?? ENTERPRISE_QUOTA_PRESET.maxServices
  );
  const [maxAppointments, setMaxAppointments] = useState<number | string>(
    initialQuotas?.maxAppointments ?? ENTERPRISE_QUOTA_PRESET.maxAppointments
  );
  const [presetResetNonce, setPresetResetNonce] = useState(0);

  const [isSaving, setIsSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [sys005Failures, setSys005Failures] = useState(0);
  const [tenant013Status, setTenant013Status] = useState<TenantStatus | null>(null);

  const effectiveStatus = tenant013Status ?? tenant.status;
  const isEditable = effectiveStatus === 'ACTIVE' && tenant013Status === null;
  const isNoQuotaState = effectiveStatus === 'PENDING_APPROVAL' || effectiveStatus === 'REJECTED';

  const handleApplyStandardQuota = () => {
    setMaxStaffs(ENTERPRISE_QUOTA_PRESET.maxStaffs);
    setDailyTicketQuota(ENTERPRISE_QUOTA_PRESET.dailyTicketQuota);
    setMaxServices(ENTERPRISE_QUOTA_PRESET.maxServices);
    setMaxAppointments(ENTERPRISE_QUOTA_PRESET.maxAppointments);
    setPresetResetNonce((prev) => prev + 1);
    setFieldErrors({});
    setDrawerError(null);
  };

  const submitQuotas = async () => {
    setFieldErrors({});
    setDrawerError(null);

    const candidate: TenantQuotaDto = {
      maxStaffs: maxStaffs === '' ? Number.NaN : Number(maxStaffs),
      dailyTicketQuota: dailyTicketQuota === '' ? Number.NaN : Number(dailyTicketQuota),
      maxServices: maxServices === '' ? Number.NaN : Number(maxServices),
      maxAppointments: maxAppointments === '' ? Number.NaN : Number(maxAppointments),
    };
    const validated = validateQuotaInputs(candidate);
    if (!validated.ok) {
      setFieldErrors(validated.fieldErrors);
      return;
    }

    setIsSaving(true);
    try {
      const response = await fetch(`/api/admin/tenants/${encodeURIComponent(tenant.id)}/quotas`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(validated.data),
      });

      const payload = (await response.json()) as { success?: boolean } | QuotaErrorPayload;

      if (!response.ok) {
        const err = payload as QuotaErrorPayload;

        if (err.errorCode === 'TENANT_012') {
          const activeCount = tenant.activeStaffCount;
          setFieldErrors({
            maxStaffs:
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
          setFieldErrors(err.data);
          return;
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

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitQuotas();
  };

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
                  onClick={() => void submitQuotas()}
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
            <form id="quota-drawer-form" onSubmit={handleSubmit} className="space-y-5" noValidate>
              <QuotaLimitField
                id="quota-max-staffs"
                label="Hạn ngạch nhân sự tối đa"
                value={maxStaffs}
                onChange={setMaxStaffs}
                error={fieldErrors.maxStaffs}
                disabled={isSaving}
              />

              <QuotaLimitField
                key={`dailyTicketQuota-${presetResetNonce}`}
                id="quota-dailyTicketQuota"
                label="Hạn ngạch phiếu thứ tự mỗi ngày"
                value={dailyTicketQuota}
                onChange={setDailyTicketQuota}
                allowUnlimited
                fallbackFiniteValue={ENTERPRISE_QUOTA_PRESET.dailyTicketQuota}
                error={fieldErrors.dailyTicketQuota}
                disabled={isSaving}
              />

              <QuotaLimitField
                key={`maxServices-${presetResetNonce}`}
                id="quota-maxServices"
                label="Hạn ngạch dịch vụ"
                value={maxServices}
                onChange={setMaxServices}
                allowUnlimited
                fallbackFiniteValue={ENTERPRISE_QUOTA_PRESET.maxServices}
                error={fieldErrors.maxServices}
                disabled={isSaving}
              />

              <QuotaLimitField
                key={`maxAppointments-${presetResetNonce}`}
                id="quota-maxAppointments"
                label="Hạn ngạch lịch hẹn tương lai"
                value={maxAppointments}
                onChange={setMaxAppointments}
                allowUnlimited
                fallbackFiniteValue={ENTERPRISE_QUOTA_PRESET.maxAppointments}
                error={fieldErrors.maxAppointments}
                disabled={isSaving}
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
