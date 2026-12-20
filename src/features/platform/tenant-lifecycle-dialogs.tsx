'use client';

import { X } from 'lucide-react';
import { useState, type FormEvent } from 'react';

import { SemanticStatusBadge } from '@/components/ui/semantic-status-badge';
import { formatQuotaLimit } from '@/features/platform/quota-preset';
import type { TenantMonitoringRow } from '@/features/platform/tenant.types';

export interface TenantDetailDrawerProps {
  tenant: TenantMonitoringRow;
  isBusy: boolean;
  onClose: () => void;
  onApprove: (tenant: TenantMonitoringRow) => void;
  onOpenReject: (tenant: TenantMonitoringRow) => void;
  onOpenQuotas: (tenant: TenantMonitoringRow) => void;
  onOpenSuspend: (tenant: TenantMonitoringRow) => void;
  onOpenActivate: (tenant: TenantMonitoringRow) => void;
  onOpenDelete: (tenant: TenantMonitoringRow) => void;
}

/**
 * Read-only Tenant detail drawer (`drawer=detail`) with strictly status-gated
 * lifecycle actions (ISS-009 §4).
 */
export function TenantDetailDrawer({
  tenant,
  isBusy,
  onClose,
  onApprove,
  onOpenReject,
  onOpenQuotas,
  onOpenSuspend,
  onOpenActivate,
  onOpenDelete,
}: TenantDetailDrawerProps) {
  const hideQuotas = tenant.status === 'PENDING_APPROVAL' || tenant.status === 'REJECTED';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="tenant-detail-title"
      className="fixed inset-0 z-30 flex justify-end bg-nt-platform-rail/50"
    >
      <div className="flex h-full w-full max-w-md flex-col border-l border-nt-rule bg-nt-platform-surface shadow-nt-modal">
        <header className="flex items-start justify-between gap-3 border-b border-nt-rule p-5">
          <div className="min-w-0 space-y-1">
            <h2 id="tenant-detail-title" className="truncate text-lg font-bold text-nt-ink">
              {tenant.tenantName}
            </h2>
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs text-nt-ink-muted">{tenant.tenantCode}</span>
              <SemanticStatusBadge status={tenant.status} />
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="rounded-nt-control p-1.5 text-nt-ink-muted hover:bg-nt-well"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-sm">
          <dl className="space-y-2.5 rounded-nt-pane border border-nt-rule bg-nt-paper p-4">
            <div className="flex justify-between gap-3">
              <dt className="text-nt-ink-muted">Email quản trị</dt>
              <dd className="font-mono text-xs">{tenant.adminEmail ?? '-'}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-nt-ink-muted">Số điện thoại</dt>
              <dd className="font-tabular">{tenant.phoneNumber ?? '-'}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-nt-ink-muted">Nhân sự đang hoạt động</dt>
              <dd className="font-tabular">{hideQuotas ? '-' : (tenant.activeStaffCount ?? 0)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-nt-ink-muted">Vé hôm nay</dt>
              <dd className="font-tabular">{hideQuotas ? '-' : (tenant.todayTicketsCount ?? 0)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-nt-ink-muted">Hạn ngạch nhân sự</dt>
              <dd className="font-tabular">
                {hideQuotas ? '-' : formatQuotaLimit(tenant.quotas?.maxStaffs)}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-nt-ink-muted">Hạn ngạch vé / ngày</dt>
              <dd className="font-tabular">
                {hideQuotas ? '-' : formatQuotaLimit(tenant.quotas?.dailyTicketQuota)}
              </dd>
            </div>
            {tenant.rejectionReason ? (
              <div className="border-t border-nt-rule pt-2">
                <dt className="text-xs font-semibold text-nt-crimson-ink">Lý do từ chối</dt>
                <dd className="mt-1 text-xs text-nt-ink">{tenant.rejectionReason}</dd>
              </div>
            ) : null}
          </dl>
        </div>

        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-nt-rule p-4">
          {tenant.status === 'PENDING_APPROVAL' ? (
            <>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onOpenReject(tenant)}
                className="min-h-10 rounded-nt-control border border-nt-crimson-border px-3.5 text-sm font-semibold text-nt-crimson-ink hover:bg-nt-crimson-wash disabled:opacity-60"
              >
                Từ chối
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onApprove(tenant)}
                className="min-h-10 rounded-nt-control bg-nt-platform-accent px-3.5 text-sm font-semibold text-nt-on-brand hover:bg-nt-platform-accent-strong disabled:opacity-60"
              >
                Phê duyệt
              </button>
            </>
          ) : null}

          {tenant.status === 'ACTIVE' ? (
            <>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onOpenQuotas(tenant)}
                className="min-h-10 rounded-nt-control bg-nt-platform-accent px-3.5 text-sm font-semibold text-nt-on-brand"
              >
                Điều chỉnh hạn ngạch
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onOpenSuspend(tenant)}
                className="min-h-10 rounded-nt-control border border-nt-amber-border px-3.5 text-sm font-semibold text-nt-amber-ink hover:bg-nt-amber-wash"
              >
                Tạm ngưng
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onOpenDelete(tenant)}
                className="min-h-10 rounded-nt-control border border-nt-crimson-border px-3.5 text-sm font-semibold text-nt-crimson-ink hover:bg-nt-crimson-wash"
              >
                Xóa
              </button>
            </>
          ) : null}

          {tenant.status === 'SUSPENDED' ? (
            <>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onOpenQuotas(tenant)}
                className="min-h-10 rounded-nt-control border border-nt-rule-strong px-3.5 text-sm font-semibold text-nt-ink"
              >
                Xem hạn ngạch
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onOpenActivate(tenant)}
                className="min-h-10 rounded-nt-control bg-nt-platform-accent px-3.5 text-sm font-semibold text-nt-on-brand"
              >
                Kích hoạt
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onOpenDelete(tenant)}
                className="min-h-10 rounded-nt-control border border-nt-crimson-border px-3.5 text-sm font-semibold text-nt-crimson-ink"
              >
                Xóa
              </button>
            </>
          ) : null}

          {tenant.status === 'REJECTED' ? (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onOpenDelete(tenant)}
              className="min-h-10 rounded-nt-control border border-nt-crimson-border px-3.5 text-sm font-semibold text-nt-crimson-ink"
            >
              Xóa
            </button>
          ) : null}
        </footer>
      </div>
    </div>
  );
}

export interface RejectTenantDialogProps {
  tenant: TenantMonitoringRow;
  isBusy: boolean;
  serverError: string | null;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}

export function RejectTenantDialog({
  tenant,
  isBusy,
  serverError,
  onClose,
  onConfirm,
}: RejectTenantDialogProps) {
  const [reason, setReason] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = reason.trim();
    if (!trimmed) {
      setLocalError('Vui lòng nhập lý do từ chối hồ sơ.');
      return;
    }
    if (trimmed.length > 500) {
      setLocalError('Lý do từ chối không vượt quá 500 ký tự.');
      return;
    }
    setLocalError(null);
    onConfirm(trimmed);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="reject-dialog-title"
      className="fixed inset-0 z-40 flex items-center justify-center bg-nt-platform-rail/60 p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md space-y-4 rounded-nt-pane border border-nt-rule bg-nt-platform-surface p-6 shadow-nt-modal"
        noValidate
      >
        <h2 id="reject-dialog-title" className="text-lg font-bold text-nt-ink">
          Từ chối hồ sơ cơ sở
        </h2>
        <p className="text-sm text-nt-ink-muted">
          Từ chối hồ sơ <strong className="text-nt-ink">{tenant.tenantName}</strong>. Lý do sẽ được
          gửi tới email quản trị viên của cơ sở.
        </p>

        <div className="space-y-1.5">
          <label htmlFor="reject-reason" className="block text-xs font-semibold text-nt-ink">
            Lý do từ chối (tối đa 500 ký tự) *
          </label>
          <textarea
            id="reject-reason"
            rows={4}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full rounded-nt-control border border-nt-rule-strong p-3 text-sm"
          />
          {localError || serverError ? (
            <p role="alert" className="text-xs font-medium text-nt-crimson-ink">
              {localError ?? serverError}
            </p>
          ) : null}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            className="min-h-10 rounded-nt-control border border-nt-rule-strong px-4 text-sm font-semibold text-nt-ink"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={isBusy}
            className="min-h-10 rounded-nt-control bg-nt-crimson-ink px-4 text-sm font-semibold text-nt-on-brand disabled:opacity-60"
          >
            {isBusy ? 'Đang xử lý...' : 'Xác nhận từ chối'}
          </button>
        </div>
      </form>
    </div>
  );
}

export interface DeleteTenantDialogProps {
  tenant: TenantMonitoringRow;
  isBusy: boolean;
  conflictTenants016: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onConfirmDelete: () => void;
  onSwitchToSuspend: () => void;
}

export function DeleteTenantDialog({
  tenant,
  isBusy,
  conflictTenants016,
  errorMessage,
  onClose,
  onConfirmDelete,
  onSwitchToSuspend,
}: DeleteTenantDialogProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-dialog-title"
      className="fixed inset-0 z-40 flex items-center justify-center bg-nt-platform-rail/60 p-4"
    >
      <div className="w-full max-w-md space-y-4 rounded-nt-pane border border-nt-rule bg-nt-platform-surface p-6 shadow-nt-modal">
        <h2 id="delete-dialog-title" className="text-lg font-bold text-nt-ink">
          Xóa cơ sở
        </h2>
        <p className="text-sm text-nt-ink-muted">
          Cơ sở sẽ bị tạm ngưng và ẩn khỏi danh sách. Dữ liệu lịch sử không bị xóa.
        </p>

        {conflictTenants016 ? (
          <div
            role="alert"
            className="space-y-3 rounded-nt-control border border-nt-amber-border bg-nt-amber-wash p-3.5 text-sm text-nt-amber-ink"
          >
            <p>
              Không thể xóa cơ sở vì đã có vé, lịch hẹn hoặc đánh giá. Bạn có thể tạm ngưng cơ sở
              thay thế.
            </p>
            {tenant.status === 'ACTIVE' ? (
              <button
                type="button"
                disabled={isBusy}
                onClick={onSwitchToSuspend}
                className="min-h-10 rounded-nt-control bg-nt-platform-accent px-4 text-xs font-semibold text-nt-on-brand"
              >
                Tạm ngưng cơ sở
              </button>
            ) : null}
          </div>
        ) : errorMessage ? (
          <p role="alert" className="text-sm text-nt-crimson-ink">
            {errorMessage}
          </p>
        ) : null}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            className="min-h-10 rounded-nt-control border border-nt-rule-strong px-4 text-sm font-semibold text-nt-ink"
          >
            Đóng
          </button>
          {!conflictTenants016 ? (
            <button
              type="button"
              disabled={isBusy}
              onClick={onConfirmDelete}
              className="min-h-10 rounded-nt-control bg-nt-crimson-ink px-4 text-sm font-semibold text-nt-on-brand disabled:opacity-60"
            >
              {isBusy ? 'Đang xóa...' : 'Xóa cơ sở'}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export interface ConfirmStatusDialogProps {
  mode: 'suspend' | 'activate';
  tenant: TenantMonitoringRow;
  isBusy: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

export function ConfirmStatusDialog({
  mode,
  tenant,
  isBusy,
  errorMessage,
  onClose,
  onConfirm,
}: ConfirmStatusDialogProps) {
  const isSuspend = mode === 'suspend';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="status-dialog-title"
      className="fixed inset-0 z-40 flex items-center justify-center bg-nt-platform-rail/60 p-4"
    >
      <div className="w-full max-w-md space-y-4 rounded-nt-pane border border-nt-rule bg-nt-platform-surface p-6 shadow-nt-modal">
        <h2 id="status-dialog-title" className="text-lg font-bold text-nt-ink">
          {isSuspend ? 'Tạm ngưng hoạt động cơ sở' : 'Kích hoạt cơ sở'}
        </h2>
        <p className="text-sm text-nt-ink-muted">
          {isSuspend
            ? 'Nhân sự sẽ không thể đăng nhập, các phiên đang hoạt động bị thu hồi và kênh đặt lịch, xếp hàng công khai sẽ tạm dừng.'
            : 'Nhân sự sẽ có thể đăng nhập lại và các kênh công khai sẽ hoạt động trở lại.'}
        </p>
        <p className="text-xs font-medium text-nt-ink">
          Cơ sở: {tenant.tenantName} (<span className="font-mono">{tenant.tenantCode}</span>)
        </p>

        {errorMessage ? (
          <p role="alert" className="text-sm text-nt-crimson-ink">
            {errorMessage}
          </p>
        ) : null}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            className="min-h-10 rounded-nt-control border border-nt-rule-strong px-4 text-sm font-semibold text-nt-ink"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={onConfirm}
            className="min-h-10 rounded-nt-control bg-nt-platform-accent px-4 text-sm font-semibold text-nt-on-brand disabled:opacity-60"
          >
            {isBusy ? 'Đang xử lý...' : isSuspend ? 'Tạm ngưng cơ sở' : 'Kích hoạt cơ sở'}
          </button>
        </div>
      </div>
    </div>
  );
}
