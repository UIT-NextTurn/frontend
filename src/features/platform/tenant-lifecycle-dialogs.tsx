'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { FormField } from '@/components/ui/form-field';
import { SemanticStatusBadge } from '@/components/ui/semantic-status-badge';
import { Textarea } from '@/components/ui/textarea';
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
    <Drawer
      open
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isBusy) {
          onClose();
        }
      }}
    >
      <DrawerContent
        preventClose={isBusy}
        showCloseButton={false}
        overlayClassName="bg-nt-platform-rail/50"
        className="bg-nt-platform-surface"
      >
        <DrawerHeader className="p-5">
          <div className="min-w-0 space-y-1">
            <DrawerTitle className="truncate text-lg font-bold text-nt-ink">
              {tenant.tenantName}
            </DrawerTitle>
            <DrawerDescription asChild>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs text-nt-ink-muted">{tenant.tenantCode}</span>
                <SemanticStatusBadge status={tenant.status} />
              </div>
            </DrawerDescription>
          </div>
          <DrawerCloseButton disabled={isBusy} />
        </DrawerHeader>

        <DrawerBody className="space-y-4 p-5 text-sm">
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
              <dt className="text-nt-ink-muted">Phiếu thứ tự hôm nay</dt>
              <dd className="font-tabular">{hideQuotas ? '-' : (tenant.todayTicketsCount ?? 0)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-nt-ink-muted">Hạn ngạch nhân sự</dt>
              <dd className="font-tabular">
                {hideQuotas ? '-' : formatQuotaLimit(tenant.quotas?.maxStaffs)}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-nt-ink-muted">Hạn ngạch phiếu thứ tự / ngày</dt>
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
        </DrawerBody>

        <DrawerFooter className="p-4">
          {tenant.status === 'PENDING_APPROVAL' ? (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={isBusy}
                onClick={() => onOpenReject(tenant)}
                className="border-nt-crimson-ink text-nt-crimson-ink hover:bg-nt-crimson-wash focus-visible:outline-nt-focus-ring-danger"
              >
                Từ chối
              </Button>
              <Button
                type="button"
                variant="platform"
                disabled={isBusy}
                onClick={() => onApprove(tenant)}
              >
                Phê duyệt
              </Button>
            </>
          ) : null}

          {tenant.status === 'ACTIVE' ? (
            <>
              <Button
                type="button"
                variant="platform"
                disabled={isBusy}
                onClick={() => onOpenQuotas(tenant)}
              >
                Điều chỉnh hạn ngạch
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={isBusy}
                onClick={() => onOpenSuspend(tenant)}
                className="border-nt-amber-ink text-nt-amber-ink hover:bg-nt-amber-wash"
              >
                Tạm ngưng
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={isBusy}
                onClick={() => onOpenDelete(tenant)}
                className="border-nt-crimson-ink text-nt-crimson-ink hover:bg-nt-crimson-wash focus-visible:outline-nt-focus-ring-danger"
              >
                Xóa
              </Button>
            </>
          ) : null}

          {tenant.status === 'SUSPENDED' ? (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={isBusy}
                onClick={() => onOpenQuotas(tenant)}
              >
                Xem hạn ngạch
              </Button>
              <Button
                type="button"
                variant="platform"
                disabled={isBusy}
                onClick={() => onOpenActivate(tenant)}
              >
                Kích hoạt
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={isBusy}
                onClick={() => onOpenDelete(tenant)}
                className="border-nt-crimson-ink text-nt-crimson-ink hover:bg-nt-crimson-wash focus-visible:outline-nt-focus-ring-danger"
              >
                Xóa
              </Button>
            </>
          ) : null}

          {tenant.status === 'REJECTED' ? (
            <Button
              type="button"
              variant="outline"
              disabled={isBusy}
              onClick={() => onOpenDelete(tenant)}
              className="border-nt-crimson-ink text-nt-crimson-ink hover:bg-nt-crimson-wash focus-visible:outline-nt-focus-ring-danger"
            >
              Xóa
            </Button>
          ) : null}
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}

export interface RejectTenantDialogProps {
  tenant: TenantMonitoringRow;
  isBusy: boolean;
  serverError: string | null;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}

const rejectTenantFormSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, 'Vui lòng nhập lý do từ chối hồ sơ.')
    .max(500, 'Lý do từ chối không vượt quá 500 ký tự.'),
});

type RejectTenantFormInput = z.input<typeof rejectTenantFormSchema>;
type RejectTenantFormOutput = z.output<typeof rejectTenantFormSchema>;

export function RejectTenantDialog({
  tenant,
  isBusy,
  serverError,
  onClose,
  onConfirm,
}: RejectTenantDialogProps) {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<RejectTenantFormInput, unknown, RejectTenantFormOutput>({
    resolver: zodResolver(rejectTenantFormSchema),
    defaultValues: { reason: '' },
  });

  const previousTenantIdRef = useRef(tenant.id);
  useEffect(() => {
    if (previousTenantIdRef.current === tenant.id) {
      return;
    }
    previousTenantIdRef.current = tenant.id;
    reset({ reason: '' });
  }, [tenant.id, reset]);

  return (
    <Dialog
      open
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isBusy) {
          onClose();
        }
      }}
    >
      <DialogContent
        preventClose={isBusy}
        showCloseButton={false}
        overlayClassName="bg-nt-platform-rail/60"
        className="bg-nt-platform-surface p-6"
      >
        <form
          onSubmit={handleSubmit((values) => onConfirm(values.reason))}
          className="space-y-4"
          noValidate
        >
          <DialogTitle className="text-lg font-bold text-nt-ink">Từ chối hồ sơ cơ sở</DialogTitle>
          <DialogDescription>
            Từ chối hồ sơ <strong className="text-nt-ink">{tenant.tenantName}</strong>. Lý do sẽ
            được gửi tới email quản trị viên của cơ sở.
          </DialogDescription>

          <FormField
            id="reject-reason"
            label="Lý do từ chối (tối đa 500 ký tự) *"
            required
            error={errors.reason?.message ?? serverError}
            errorRole="alert"
            labelClassName="text-xs font-semibold"
          >
            <Textarea {...register('reason')} rows={4} maxLength={500} className="p-3" />
          </FormField>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isBusy}>
              Hủy
            </Button>
            <Button type="submit" variant="destructive" disabled={isBusy}>
              {isBusy ? 'Đang xử lý...' : 'Xác nhận từ chối'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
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
    <AlertDialog
      open
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isBusy) {
          onClose();
        }
      }}
    >
      <AlertDialogContent
        preventClose={isBusy}
        overlayClassName="bg-nt-platform-rail/60"
        className="space-y-4 bg-nt-platform-surface p-6"
      >
        <AlertDialogTitle className="text-lg font-bold text-nt-ink">Xóa cơ sở</AlertDialogTitle>
        <AlertDialogDescription>
          Cơ sở sẽ bị tạm ngưng và ẩn khỏi danh sách. Dữ liệu lịch sử không bị xóa.
        </AlertDialogDescription>

        {conflictTenants016 ? (
          <div
            role="alert"
            className="space-y-3 rounded-nt-control border border-nt-amber-border bg-nt-amber-wash p-3.5 text-sm text-nt-amber-ink"
          >
            <p>
              Không thể xóa cơ sở vì đã có phiếu thứ tự, lịch hẹn hoặc đánh giá. Bạn có thể tạm
              ngưng cơ sở thay thế.
            </p>
            {tenant.status === 'ACTIVE' ? (
              <Button
                type="button"
                variant="platform"
                size="sm"
                disabled={isBusy}
                onClick={onSwitchToSuspend}
                className="text-xs"
              >
                Tạm ngưng cơ sở
              </Button>
            ) : null}
          </div>
        ) : errorMessage ? (
          <p role="alert" className="text-sm text-nt-crimson-ink">
            {errorMessage}
          </p>
        ) : null}

        <AlertDialogFooter>
          <AlertDialogCancel asChild>
            <Button type="button" variant="outline" onClick={onClose} disabled={isBusy}>
              Đóng
            </Button>
          </AlertDialogCancel>
          {!conflictTenants016 ? (
            <Button type="button" variant="destructive" disabled={isBusy} onClick={onConfirmDelete}>
              {isBusy ? 'Đang xóa...' : 'Xóa cơ sở'}
            </Button>
          ) : null}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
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
    <AlertDialog
      open
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isBusy) {
          onClose();
        }
      }}
    >
      <AlertDialogContent
        preventClose={isBusy}
        overlayClassName="bg-nt-platform-rail/60"
        className="space-y-4 bg-nt-platform-surface p-6"
      >
        <AlertDialogTitle className="text-lg font-bold text-nt-ink">
          {isSuspend ? 'Tạm ngưng hoạt động cơ sở' : 'Kích hoạt cơ sở'}
        </AlertDialogTitle>
        <AlertDialogDescription>
          {isSuspend
            ? 'Nhân sự sẽ không thể đăng nhập, các phiên đang hoạt động bị thu hồi và kênh đặt lịch, xếp hàng công khai sẽ tạm dừng.'
            : 'Nhân sự sẽ có thể đăng nhập lại và các kênh công khai sẽ hoạt động trở lại.'}
        </AlertDialogDescription>
        <p className="text-xs font-medium text-nt-ink">
          Cơ sở: {tenant.tenantName} (<span className="font-mono">{tenant.tenantCode}</span>)
        </p>

        {errorMessage ? (
          <p role="alert" className="text-sm text-nt-crimson-ink">
            {errorMessage}
          </p>
        ) : null}

        <AlertDialogFooter>
          <AlertDialogCancel asChild>
            <Button type="button" variant="outline" onClick={onClose} disabled={isBusy}>
              Hủy
            </Button>
          </AlertDialogCancel>
          <Button type="button" variant="platform" disabled={isBusy} onClick={onConfirm}>
            {isBusy ? 'Đang xử lý...' : isSuspend ? 'Tạm ngưng cơ sở' : 'Kích hoạt cơ sở'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
