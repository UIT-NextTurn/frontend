'use client';

import { RefreshCw, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';

import { SemanticStatusBadge } from '@/components/ui/semantic-status-badge';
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

type UnlimitedFieldKey = 'dailyTicketQuota' | 'maxServices' | 'maxAppointments';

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
  const [maxStaffs, setMaxStaffs] = useState<number>(
    initialQuotas?.maxStaffs ?? ENTERPRISE_QUOTA_PRESET.maxStaffs
  );
  const [dailyTicketQuota, setDailyTicketQuota] = useState<number>(
    initialQuotas?.dailyTicketQuota ?? ENTERPRISE_QUOTA_PRESET.dailyTicketQuota
  );
  const [maxServices, setMaxServices] = useState<number>(
    initialQuotas?.maxServices ?? ENTERPRISE_QUOTA_PRESET.maxServices
  );
  const [maxAppointments, setMaxAppointments] = useState<number>(
    initialQuotas?.maxAppointments ?? ENTERPRISE_QUOTA_PRESET.maxAppointments
  );

  // Remember last finite value per unlimited-capable field during the drawer session.
  const [lastFinite, setLastFinite] = useState<Record<UnlimitedFieldKey, number>>({
    dailyTicketQuota:
      initialQuotas && initialQuotas.dailyTicketQuota > 0
        ? initialQuotas.dailyTicketQuota
        : ENTERPRISE_QUOTA_PRESET.dailyTicketQuota,
    maxServices:
      initialQuotas && initialQuotas.maxServices > 0
        ? initialQuotas.maxServices
        : ENTERPRISE_QUOTA_PRESET.maxServices,
    maxAppointments:
      initialQuotas && initialQuotas.maxAppointments > 0
        ? initialQuotas.maxAppointments
        : ENTERPRISE_QUOTA_PRESET.maxAppointments,
  });

  const [isSaving, setIsSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [sys005Failures, setSys005Failures] = useState(0);
  const [tenant013Status, setTenant013Status] = useState<TenantStatus | null>(null);

  const effectiveStatus = tenant013Status ?? tenant.status;
  const isEditable = effectiveStatus === 'ACTIVE' && tenant013Status === null;
  const isNoQuotaState = effectiveStatus === 'PENDING_APPROVAL' || effectiveStatus === 'REJECTED';

  const handleToggleUnlimited = (field: UnlimitedFieldKey, checked: boolean) => {
    const getters: Record<UnlimitedFieldKey, number> = {
      dailyTicketQuota,
      maxServices,
      maxAppointments,
    };
    const setters: Record<UnlimitedFieldKey, (value: number) => void> = {
      dailyTicketQuota: setDailyTicketQuota,
      maxServices: setMaxServices,
      maxAppointments: setMaxAppointments,
    };

    if (checked) {
      const current = getters[field];
      if (current > 0) {
        setLastFinite((prev) => ({ ...prev, [field]: current }));
      }
      setters[field](-1);
    } else {
      const restored = lastFinite[field] > 0 ? lastFinite[field] : ENTERPRISE_QUOTA_PRESET[field];
      setters[field](restored);
    }
  };

  const handleApplyStandardQuota = () => {
    setMaxStaffs(ENTERPRISE_QUOTA_PRESET.maxStaffs);
    setDailyTicketQuota(ENTERPRISE_QUOTA_PRESET.dailyTicketQuota);
    setMaxServices(ENTERPRISE_QUOTA_PRESET.maxServices);
    setMaxAppointments(ENTERPRISE_QUOTA_PRESET.maxAppointments);
    setLastFinite({
      dailyTicketQuota: ENTERPRISE_QUOTA_PRESET.dailyTicketQuota,
      maxServices: ENTERPRISE_QUOTA_PRESET.maxServices,
      maxAppointments: ENTERPRISE_QUOTA_PRESET.maxAppointments,
    });
    setFieldErrors({});
    setDrawerError(null);
  };

  const submitQuotas = async () => {
    setFieldErrors({});
    setDrawerError(null);

    const candidate: TenantQuotaDto = {
      maxStaffs,
      dailyTicketQuota,
      maxServices,
      maxAppointments,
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
              ? 'Không thể lưu thay đổi hạn ngạch do lỗi hệ thống. Vui lòng thử lại hoặc Liên hệ hỗ trợ kỹ thuật.'
              : 'Không thể lưu thay đổi hạn ngạch do lỗi hệ thống. Vui lòng thử lại.'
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
      setDrawerError('Không thể kết nối đến hệ thống cập nhật hạn ngạch.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitQuotas();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="quota-drawer-title"
      className="fixed inset-0 z-30 flex justify-end bg-nt-platform-rail/50"
    >
      <div className="flex h-full w-full max-w-md flex-col border-l border-nt-rule bg-nt-platform-surface shadow-nt-modal">
        <header className="flex items-start justify-between gap-3 border-b border-nt-rule p-5">
          <div className="min-w-0 space-y-1">
            <h2 id="quota-drawer-title" className="truncate text-lg font-bold text-nt-ink">
              Điều chỉnh hạn ngạch
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate text-sm font-medium text-nt-ink-muted">
                {tenant.tenantName}
              </span>
              <SemanticStatusBadge status={effectiveStatus} />
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="rounded-nt-control p-1.5 text-nt-ink-muted hover:bg-nt-well hover:text-nt-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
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
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void submitQuotas()}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-nt-control border border-nt-crimson-border bg-nt-surface px-3 text-xs font-semibold text-nt-ink"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Thử lại</span>
                </button>
              ) : null}
              {tenant013Status === 'PENDING_APPROVAL' && onApproveTenant ? (
                <button
                  type="button"
                  onClick={() => onApproveTenant(tenant)}
                  className="inline-flex min-h-9 items-center rounded-nt-control bg-nt-platform-accent px-3 text-xs font-semibold text-nt-on-brand"
                >
                  Phê duyệt hồ sơ
                </button>
              ) : null}
              {tenant013Status === 'SUSPENDED' && onActivateTenant ? (
                <button
                  type="button"
                  onClick={() => onActivateTenant(tenant)}
                  className="inline-flex min-h-9 items-center rounded-nt-control bg-nt-platform-accent px-3 text-xs font-semibold text-nt-on-brand"
                >
                  Kích hoạt cơ sở
                </button>
              ) : null}
              {tenant013Status === 'REJECTED' ? (
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex min-h-9 items-center rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-xs font-semibold text-nt-ink"
                >
                  Đóng
                </button>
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
                <dt className="text-nt-ink-muted">Hạn ngạch vé mỗi ngày</dt>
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
                <dt className="text-nt-ink-muted">Hạn ngạch vé mỗi ngày</dt>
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
              {/* maxStaffs: always >= 1, no unlimited switch */}
              <div className="space-y-1.5">
                <label htmlFor="quota-max-staffs" className="block text-sm font-medium text-nt-ink">
                  Hạn ngạch nhân sự tối đa
                </label>
                <input
                  id="quota-max-staffs"
                  type="number"
                  min={1}
                  value={maxStaffs}
                  onChange={(e) => setMaxStaffs(Number(e.target.value))}
                  className="font-tabular min-h-10 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm"
                />
                {fieldErrors.maxStaffs ? (
                  <p role="alert" className="text-xs font-medium text-nt-crimson-ink">
                    {fieldErrors.maxStaffs}
                  </p>
                ) : null}
              </div>

              {/* Unlimited-capable fields */}
              {(
                [
                  {
                    key: 'dailyTicketQuota',
                    label: 'Hạn ngạch vé mỗi ngày',
                    value: dailyTicketQuota,
                    setter: setDailyTicketQuota,
                  },
                  {
                    key: 'maxServices',
                    label: 'Hạn ngạch dịch vụ',
                    value: maxServices,
                    setter: setMaxServices,
                  },
                  {
                    key: 'maxAppointments',
                    label: 'Hạn ngạch lịch hẹn tương lai',
                    value: maxAppointments,
                    setter: setMaxAppointments,
                  },
                ] as const
              ).map(({ key, label, value, setter }) => {
                const isUnlimited = value === -1;
                return (
                  <div
                    key={key}
                    className="space-y-2 rounded-nt-control border border-nt-rule p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor={`quota-${key}`} className="text-sm font-medium text-nt-ink">
                        {label}
                      </label>
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-nt-ink-muted">
                        <input
                          type="checkbox"
                          checked={isUnlimited}
                          onChange={(e) => handleToggleUnlimited(key, e.target.checked)}
                          aria-label={`Không giới hạn ${label}`}
                        />
                        <span>Không giới hạn</span>
                      </label>
                    </div>
                    {isUnlimited ? (
                      <p className="text-xs font-semibold text-nt-platform-accent">
                        Không giới hạn
                      </p>
                    ) : (
                      <input
                        id={`quota-${key}`}
                        type="number"
                        min={1}
                        value={value}
                        onChange={(e) => setter(Number(e.target.value))}
                        className="font-tabular min-h-10 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm"
                      />
                    )}
                    {fieldErrors[key] ? (
                      <p role="alert" className="text-xs font-medium text-nt-crimson-ink">
                        {fieldErrors[key]}
                      </p>
                    ) : null}
                  </div>
                );
              })}

              <button
                type="button"
                onClick={handleApplyStandardQuota}
                className="inline-flex min-h-10 w-full items-center justify-center rounded-nt-control border border-nt-platform-accent bg-nt-platform-accent-wash px-3 text-xs font-semibold text-nt-platform-accent hover:opacity-90"
              >
                Áp dụng hạn ngạch chuẩn
              </button>
            </form>
          )}
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-nt-rule p-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-10 rounded-nt-control border border-nt-rule-strong px-4 text-sm font-semibold text-nt-ink hover:bg-nt-well"
          >
            Đóng
          </button>
          {isEditable ? (
            <button
              type="submit"
              form="quota-drawer-form"
              disabled={isSaving}
              className="min-h-10 rounded-nt-control bg-nt-platform-accent px-4 text-sm font-semibold text-nt-on-brand hover:bg-nt-platform-accent-strong disabled:opacity-60"
            >
              {isSaving ? 'Đang lưu...' : 'Lưu hạn ngạch'}
            </button>
          ) : null}
        </footer>
      </div>
    </div>
  );
}
