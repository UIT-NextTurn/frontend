'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SlideOverDrawer } from '@/features/tenant-admin/components/slide-over-drawer';
import {
  type CalendarSettings,
  type UpdateCalendarSettingsPayload,
  updateCalendarSettingsSchema,
} from '@/features/tenant-admin/schedule/schedule.schema';
import {
  parseTenantAdminResponse,
  TenantAdminApiError,
} from '@/features/tenant-admin/tenant-admin-api';
import { formatBackendTimestamp } from '@/lib/bff/timestamp';

export interface BookingPolicyDrawerProps {
  tenantSlug: string;
  open: boolean;
  onClose: () => void;
}

/**
 * Secondary drawer for reading and updating Tenant booking policy settings
 * (`GET`/`PUT /api/tenant/calendar/settings`).
 */
export function BookingPolicyDrawer({ tenantSlug, open, onClose }: BookingPolicyDrawerProps) {
  const queryClient = useQueryClient();
  const [policyError, setPolicyError] = useState<string | null>(null);
  const [policySavedNotice, setPolicySavedNotice] = useState<string | null>(null);

  const policyQuery = useQuery({
    queryKey: ['tenant-calendar-settings', tenantSlug],
    enabled: open,
    queryFn: async () => {
      const response = await fetch('/api/tenant/calendar/settings', { cache: 'no-store' });
      return parseTenantAdminResponse<CalendarSettings>(
        response,
        'Không thể tải chính sách đặt hẹn. Vui lòng thử lại.'
      );
    },
  });

  const policyForm = useForm<UpdateCalendarSettingsPayload>({
    resolver: zodResolver(updateCalendarSettingsSchema) as never,
    defaultValues: {
      minLeadTimeHours: 2,
      maxAdvanceBookingDays: 30,
      cancellationDeadlineHours: 12,
      specialistSelectionMode: 'OPTIONAL',
    },
  });

  useEffect(() => {
    if (policyQuery.data) {
      policyForm.reset({
        minLeadTimeHours: policyQuery.data.minLeadTimeHours,
        maxAdvanceBookingDays: policyQuery.data.maxAdvanceBookingDays,
        cancellationDeadlineHours: policyQuery.data.cancellationDeadlineHours,
        specialistSelectionMode: policyQuery.data.specialistSelectionMode,
      });
    }
  }, [policyQuery.data, policyForm]);

  const policyMutation = useMutation({
    mutationFn: async (values: UpdateCalendarSettingsPayload) => {
      const response = await fetch('/api/tenant/calendar/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      return parseTenantAdminResponse<CalendarSettings>(
        response,
        'Không thể lưu chính sách đặt hẹn. Vui lòng thử lại.'
      );
    },
    onSuccess: async (updated) => {
      queryClient.setQueryData(['tenant-calendar-settings', tenantSlug], updated);
      await queryClient.invalidateQueries({ queryKey: ['calendar-settings'] });
      await queryClient.invalidateQueries({ queryKey: ['public-calendar-settings'] });
      setPolicyError(null);
      setPolicySavedNotice('Đã lưu chính sách đặt hẹn thành công.');
    },
    onError: (error) => {
      setPolicySavedNotice(null);
      setPolicyError(
        error instanceof TenantAdminApiError
          ? error.message
          : 'Không thể lưu chính sách đặt hẹn. Vui lòng thử lại.'
      );
    },
  });

  const formattedPolicyUpdatedAt = policyQuery.data?.updatedAt
    ? formatBackendTimestamp(policyQuery.data.updatedAt)
    : null;

  return (
    <SlideOverDrawer
      open={open}
      onClose={onClose}
      title="Chính sách đặt hẹn"
      description={
        formattedPolicyUpdatedAt
          ? `Cập nhật gần nhất: ${formattedPolicyUpdatedAt}`
          : 'Thiết lập quy tắc đặt hẹn trước, thời hạn hủy và lựa chọn Điểm phục vụ.'
      }
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            Đóng
          </Button>
          <Button
            type="submit"
            form="booking-policy-form"
            disabled={policyMutation.isPending || policyQuery.isLoading}
          >
            {policyMutation.isPending ? 'Đang lưu…' : 'Lưu chính sách'}
          </Button>
        </>
      }
    >
      <form
        id="booking-policy-form"
        className="space-y-4"
        noValidate
        onSubmit={policyForm.handleSubmit((values) => {
          setPolicyError(null);
          setPolicySavedNotice(null);
          policyMutation.mutate(values);
        })}
      >
        {policyError && (
          <Alert variant="destructive">
            <AlertDescription>{policyError}</AlertDescription>
          </Alert>
        )}
        {policySavedNotice && (
          <Alert>
            <AlertDescription>{policySavedNotice}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="policy-minLeadTimeHours">Thời gian đặt trước tối thiểu (giờ)</Label>
          <Input
            id="policy-minLeadTimeHours"
            type="number"
            min={0}
            step={1}
            {...policyForm.register('minLeadTimeHours', { valueAsNumber: true })}
          />
          {policyForm.formState.errors.minLeadTimeHours && (
            <p className="text-xs text-nt-crimson-ink">
              {policyForm.formState.errors.minLeadTimeHours.message}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="policy-maxAdvanceBookingDays">Số ngày đặt trước tối đa (ngày)</Label>
          <Input
            id="policy-maxAdvanceBookingDays"
            type="number"
            min={1}
            step={1}
            {...policyForm.register('maxAdvanceBookingDays', { valueAsNumber: true })}
          />
          {policyForm.formState.errors.maxAdvanceBookingDays && (
            <p className="text-xs text-nt-crimson-ink">
              {policyForm.formState.errors.maxAdvanceBookingDays.message}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="policy-cancellationDeadlineHours">
            Thời hạn khách tự hủy trước giờ hẹn (giờ)
          </Label>
          <Input
            id="policy-cancellationDeadlineHours"
            type="number"
            min={0}
            step={1}
            {...policyForm.register('cancellationDeadlineHours', { valueAsNumber: true })}
          />
          {policyForm.formState.errors.cancellationDeadlineHours && (
            <p className="text-xs text-nt-crimson-ink">
              {policyForm.formState.errors.cancellationDeadlineHours.message}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="policy-specialistSelectionMode">Chế độ chọn Điểm phục vụ</Label>
          <select
            id="policy-specialistSelectionMode"
            {...policyForm.register('specialistSelectionMode')}
            className="h-11 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink focus:border-nt-brand focus:outline-none"
          >
            <option value="NONE">Không hiển thị lựa chọn Điểm phục vụ</option>
            <option value="OPTIONAL">Cho phép khách tùy chọn Điểm phục vụ</option>
          </select>
        </div>
      </form>
    </SlideOverDrawer>
  );
}
