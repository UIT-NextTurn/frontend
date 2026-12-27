'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { ConfirmDialog } from '@/features/tenant-admin/components/confirm-dialog';
import {
  formatShortTime,
  hasBookedSlotInShiftWindow,
  SHIFT_CANCEL_BOOKED_TOOLTIP,
  SHIFT_CANCEL_SYS_005_MESSAGE,
  type ShiftItem,
  type TimeSlotItem,
} from '@/features/tenant-admin/schedule/schedule.schema';
import {
  parseTenantAdminResponse,
  TenantAdminApiError,
} from '@/features/tenant-admin/tenant-admin-api';

export interface CancelShiftDialogProps {
  tenantSlug: string;
  shift: ShiftItem | null;
  onClose: () => void;
  onFallbackToEdit: (shift: ShiftItem) => void;
}

/**
 * Confirmation dialog for shift cancellation (`PUT /api/tenant/calendar/shifts/[id]/cancel`).
 * Fetches the shift day's Time Slots on demand (`availableOnly=false`) to block cancellation
 * when any overlapping slot has `bookedCount > 0`, and handles `500 SYS_005` recovery.
 */
export function CancelShiftDialog({
  tenantSlug,
  shift,
  onClose,
  onFallbackToEdit,
}: CancelShiftDialogProps) {
  const queryClient = useQueryClient();
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelSys005Fallback, setCancelSys005Fallback] = useState(false);

  const daySlotsQuery = useQuery({
    queryKey: ['tenant-day-slots', tenantSlug, shift?.serviceId ?? '', shift?.workDate ?? ''],
    enabled: shift !== null,
    queryFn: async () => {
      const response = await fetch(
        `/api/tenant/calendar/slots?serviceId=${encodeURIComponent(shift!.serviceId)}&workDate=${encodeURIComponent(shift!.workDate)}&availableOnly=false`,
        { cache: 'no-store' }
      );
      return parseTenantAdminResponse<TimeSlotItem[]>(
        response,
        'Không thể kiểm tra lịch hẹn của ca làm việc. Vui lòng thử lại.'
      );
    },
  });

  const cancelShiftMutation = useMutation({
    mutationFn: async (shiftId: string) => {
      const response = await fetch(
        `/api/tenant/calendar/shifts/${encodeURIComponent(shiftId)}/cancel`,
        { method: 'PUT' }
      );
      await parseTenantAdminResponse<unknown>(
        response,
        'Không thể hủy ca làm việc. Vui lòng thử lại.'
      );
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['tenant-shifts', tenantSlug] }),
        queryClient.invalidateQueries({ queryKey: ['tenant-day-slots', tenantSlug] }),
        queryClient.invalidateQueries({ queryKey: ['tenant-inspect-slots', tenantSlug] }),
      ]);
      setCancelError(null);
      setCancelSys005Fallback(false);
      onClose();
    },
    onError: (error) => {
      if (error instanceof TenantAdminApiError) {
        setCancelError(error.message);
        setCancelSys005Fallback(
          error.status === 500 ||
            error.errorCode === 'SYS_005' ||
            error.message === SHIFT_CANCEL_SYS_005_MESSAGE
        );
      } else {
        setCancelError('Không thể hủy ca làm việc. Vui lòng thử lại.');
        setCancelSys005Fallback(false);
      }
    },
  });

  const isCheckingSlots = shift !== null && daySlotsQuery.isPending;
  const hasBookedSlot =
    shift !== null &&
    !isCheckingSlots &&
    !daySlotsQuery.isError &&
    hasBookedSlotInShiftWindow(shift, daySlotsQuery.data ?? []);

  const slotCheckError = daySlotsQuery.isError
    ? daySlotsQuery.error instanceof TenantAdminApiError
      ? daySlotsQuery.error.message
      : 'Không thể kiểm tra lịch hẹn của ca làm việc. Vui lòng thử lại.'
    : null;

  const effectiveError =
    cancelError ?? (hasBookedSlot ? SHIFT_CANCEL_BOOKED_TOOLTIP : slotCheckError);

  const confirmDisabled =
    !cancelSys005Fallback && (isCheckingSlots || hasBookedSlot || daySlotsQuery.isError);

  const confirmLabel = cancelSys005Fallback
    ? 'Chỉnh sửa giờ'
    : isCheckingSlots
      ? 'Đang kiểm tra…'
      : 'Xác nhận hủy ca';

  return (
    <ConfirmDialog
      open={shift !== null}
      onCancel={() => {
        setCancelError(null);
        setCancelSys005Fallback(false);
        onClose();
      }}
      onConfirm={() => {
        if (!shift) {
          return;
        }
        if (cancelSys005Fallback) {
          const target = shift;
          setCancelError(null);
          setCancelSys005Fallback(false);
          onClose();
          onFallbackToEdit(target);
          return;
        }
        if (confirmDisabled) {
          return;
        }
        setCancelError(null);
        cancelShiftMutation.mutate(shift.id);
      }}
      title="Xác nhận hủy ca làm việc"
      description={
        shift
          ? `Ca làm việc ${formatShortTime(shift.shiftStart)}–${formatShortTime(shift.shiftEnd)} ngày ${shift.workDate} sẽ được chuyển sang trạng thái đã hủy.`
          : ''
      }
      confirmLabel={confirmLabel}
      confirmDisabled={confirmDisabled}
      confirmTitle={hasBookedSlot ? SHIFT_CANCEL_BOOKED_TOOLTIP : undefined}
      variant={cancelSys005Fallback ? 'warning' : 'destructive'}
      isPending={cancelShiftMutation.isPending}
      errorMessage={effectiveError}
      onErrorRetry={
        daySlotsQuery.isError && !cancelError ? () => void daySlotsQuery.refetch() : undefined
      }
      isErrorRetrying={daySlotsQuery.isFetching}
    />
  );
}
