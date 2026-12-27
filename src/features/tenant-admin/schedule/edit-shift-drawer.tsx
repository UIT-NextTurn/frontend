'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { useFormValidationAnnouncement } from '@/components/ui/use-form-validation-announcement';
import { SlideOverDrawer } from '@/features/tenant-admin/components/slide-over-drawer';
import {
  formatShortTime,
  type ShiftItem,
  type UpdateShiftPayload,
  updateShiftSchema,
} from '@/features/tenant-admin/schedule/schedule.schema';
import {
  parseTenantAdminResponse,
  TenantAdminApiError,
} from '@/features/tenant-admin/tenant-admin-api';

export interface EditShiftDrawerProps {
  tenantSlug: string;
  shift: ShiftItem | null;
  onClose: () => void;
}

/**
 * Drawer for editing start and end times of an existing scheduled shift.
 */
export function EditShiftDrawer({ tenantSlug, shift, onClose }: EditShiftDrawerProps) {
  const queryClient = useQueryClient();
  const [editError, setEditError] = useState<string | null>(null);
  const [editConflictCode, setEditConflictCode] = useState<string | null>(null);

  const editForm = useForm<UpdateShiftPayload>({
    resolver: zodResolver(updateShiftSchema) as never,
    defaultValues: {
      shiftStart: shift ? formatShortTime(shift.shiftStart) : '08:00',
      shiftEnd: shift ? formatShortTime(shift.shiftEnd) : '12:00',
    },
  });

  const handleInvalidEditSubmit = useFormValidationAnnouncement<UpdateShiftPayload>(() => {
    setEditError(null);
    setEditConflictCode(null);
  });

  const editShiftMutation = useMutation({
    mutationFn: async ({ shiftId, values }: { shiftId: string; values: UpdateShiftPayload }) => {
      const response = await fetch(`/api/tenant/calendar/shifts/${encodeURIComponent(shiftId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      return parseTenantAdminResponse<ShiftItem>(
        response,
        'Không thể cập nhật giờ ca làm việc. Vui lòng thử lại.'
      );
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['tenant-shifts', tenantSlug] }),
        queryClient.invalidateQueries({ queryKey: ['tenant-day-slots', tenantSlug] }),
        queryClient.invalidateQueries({ queryKey: ['tenant-inspect-slots', tenantSlug] }),
      ]);
      setEditError(null);
      setEditConflictCode(null);
      onClose();
    },
    onError: (error) => {
      if (error instanceof TenantAdminApiError) {
        setEditError(error.message);
        setEditConflictCode(error.errorCode ?? null);
      } else {
        setEditError('Không thể cập nhật giờ ca làm việc. Vui lòng thử lại.');
        setEditConflictCode(null);
      }
    },
  });

  const handleClose = () => {
    setEditError(null);
    setEditConflictCode(null);
    onClose();
  };

  return (
    <SlideOverDrawer
      open={shift !== null}
      onClose={handleClose}
      preventClose={editShiftMutation.isPending}
      isDirty={editForm.formState.isDirty}
      title="Chỉnh sửa giờ ca làm việc"
      description={
        shift
          ? `${shift.staffFullName ?? 'Điểm phục vụ'} · ${shift.serviceName ?? ''} (${shift.workDate})`
          : ''
      }
      footer={({ requestClose }) => (
        <>
          <Button
            type="button"
            variant="secondary"
            disabled={editShiftMutation.isPending}
            onClick={requestClose}
          >
            {editConflictCode === 'CAL_018' ? 'Giữ nguyên ca' : 'Hủy'}
          </Button>
          <Button type="submit" form="edit-shift-form" disabled={editShiftMutation.isPending}>
            {editShiftMutation.isPending ? 'Đang lưu…' : 'Lưu giờ mới'}
          </Button>
        </>
      )}
    >
      <form
        id="edit-shift-form"
        className="space-y-4"
        noValidate
        onSubmit={editForm.handleSubmit((values) => {
          if (!shift) {
            return;
          }
          setEditError(null);
          setEditConflictCode(null);
          editShiftMutation.mutate({ shiftId: shift.id, values });
        }, handleInvalidEditSubmit)}
      >
        {editError && (
          <Alert variant="destructive">
            <AlertDescription>{editError}</AlertDescription>
          </Alert>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField
            id="edit-shift-start"
            label="Giờ bắt đầu"
            required
            className="min-w-0"
            error={editForm.formState.errors.shiftStart?.message}
          >
            <Input type="time" {...editForm.register('shiftStart')} />
          </FormField>
          <FormField
            id="edit-shift-end"
            label="Giờ kết thúc"
            required
            className="min-w-0"
            error={editForm.formState.errors.shiftEnd?.message}
          >
            <Input type="time" {...editForm.register('shiftEnd')} />
          </FormField>
        </div>
      </form>
    </SlideOverDrawer>
  );
}
