'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FormErrorSummary } from '@/components/ui/form-error-summary';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { FormPaneSkeleton } from '@/components/ui/skeleton';
import { useFormValidationAnnouncement } from '@/components/ui/use-form-validation-announcement';
import { discoveryQueryKeys } from '@/features/discovery/use-service-discovery';
import { SlideOverDrawer } from '@/features/tenant-admin/components/slide-over-drawer';
import { TenantQueryErrorAlert } from '@/features/tenant-admin/components/tenant-query-error-alert';
import {
  type CalendarSettings,
  type UpdateCalendarSettingsPayload,
  updateCalendarSettingsSchema,
} from '@/features/tenant-admin/schedule/schedule.schema';
import {
  parseTenantAdminResponse,
  TenantAdminApiError,
} from '@/features/tenant-admin/tenant-admin-api';
import { tenantAdminQueryKeys } from '@/features/tenant-admin/tenant-admin-query-keys';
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
    queryKey: tenantAdminQueryKeys.calendarSettings(tenantSlug),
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
      servicePointSelectionMode: 'OPTIONAL',
    },
  });

  const handleInvalidPolicySubmit = useFormValidationAnnouncement<UpdateCalendarSettingsPayload>(
    () => {
      setPolicyError(null);
      setPolicySavedNotice(null);
    }
  );

  useEffect(() => {
    if (policyQuery.data) {
      policyForm.reset({
        minLeadTimeHours: policyQuery.data.minLeadTimeHours,
        maxAdvanceBookingDays: policyQuery.data.maxAdvanceBookingDays,
        cancellationDeadlineHours: policyQuery.data.cancellationDeadlineHours,
        servicePointSelectionMode: policyQuery.data.servicePointSelectionMode,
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
      queryClient.setQueryData(tenantAdminQueryKeys.calendarSettings(tenantSlug), updated);
      policyForm.reset({
        minLeadTimeHours: updated.minLeadTimeHours,
        maxAdvanceBookingDays: updated.maxAdvanceBookingDays,
        cancellationDeadlineHours: updated.cancellationDeadlineHours,
        servicePointSelectionMode: updated.servicePointSelectionMode,
      });
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: tenantAdminQueryKeys.calendarSettings(tenantSlug),
        }),
        queryClient.invalidateQueries({
          queryKey: discoveryQueryKeys.bookingPolicy(tenantSlug),
        }),
      ]);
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
  const canSubmitPolicy =
    !policyMutation.isPending &&
    !policyQuery.isLoading &&
    !policyQuery.isError &&
    Boolean(policyQuery.data);

  return (
    <SlideOverDrawer
      open={open}
      onClose={onClose}
      preventClose={policyMutation.isPending}
      isDirty={Boolean(policyQuery.data) && !policyQuery.isError && policyForm.formState.isDirty}
      title="Chính sách đặt hẹn"
      description={
        formattedPolicyUpdatedAt
          ? `Cập nhật gần nhất: ${formattedPolicyUpdatedAt}`
          : 'Thiết lập quy tắc đặt hẹn trước, thời hạn hủy và lựa chọn Điểm phục vụ.'
      }
      footer={({ requestClose }) => (
        <>
          <Button
            type="button"
            variant="secondary"
            disabled={policyMutation.isPending}
            onClick={requestClose}
          >
            Đóng
          </Button>
          <Button type="submit" form="booking-policy-form" disabled={!canSubmitPolicy}>
            {policyMutation.isPending ? 'Đang lưu…' : 'Lưu chính sách'}
          </Button>
        </>
      )}
    >
      {policyQuery.isLoading && !policyQuery.data ? (
        <FormPaneSkeleton
          fields={4}
          showActions={false}
          surface="bare"
          label="Đang tải chính sách đặt hẹn…"
        />
      ) : policyQuery.isError ? (
        <TenantQueryErrorAlert
          error={policyQuery.error}
          fallbackMessage="Không thể tải chính sách đặt hẹn. Vui lòng thử lại."
          isRetrying={policyQuery.isFetching}
          onRetry={() => {
            void policyQuery.refetch();
          }}
        />
      ) : !policyQuery.data ? (
        <FormPaneSkeleton
          fields={4}
          showActions={false}
          surface="bare"
          label="Đang tải chính sách đặt hẹn…"
        />
      ) : (
        <form
          id="booking-policy-form"
          className="space-y-4"
          noValidate
          onSubmit={policyForm.handleSubmit((values) => {
            if (!canSubmitPolicy) {
              return;
            }
            setPolicyError(null);
            setPolicySavedNotice(null);
            policyMutation.mutate(values);
          }, handleInvalidPolicySubmit)}
        >
          {policyError && (
            <Alert variant="destructive">
              <AlertDescription>{policyError}</AlertDescription>
            </Alert>
          )}
          <FormErrorSummary
            errors={policyForm.formState.errors}
            show={policyForm.formState.isSubmitted && !policyError}
          />
          {policySavedNotice && (
            <Alert>
              <AlertDescription>{policySavedNotice}</AlertDescription>
            </Alert>
          )}

          <FormField
            id="policy-minLeadTimeHours"
            label="Thời gian đặt trước tối thiểu (giờ)"
            required
            error={policyForm.formState.errors.minLeadTimeHours?.message}
          >
            <Input
              type="number"
              min={0}
              step={1}
              {...policyForm.register('minLeadTimeHours', { valueAsNumber: true })}
            />
          </FormField>

          <FormField
            id="policy-maxAdvanceBookingDays"
            label="Số ngày đặt trước tối đa (ngày)"
            required
            error={policyForm.formState.errors.maxAdvanceBookingDays?.message}
          >
            <Input
              type="number"
              min={1}
              step={1}
              {...policyForm.register('maxAdvanceBookingDays', { valueAsNumber: true })}
            />
          </FormField>

          <FormField
            id="policy-cancellationDeadlineHours"
            label="Thời hạn khách tự hủy trước giờ hẹn (giờ)"
            required
            error={policyForm.formState.errors.cancellationDeadlineHours?.message}
          >
            <Input
              type="number"
              min={0}
              step={1}
              {...policyForm.register('cancellationDeadlineHours', { valueAsNumber: true })}
            />
          </FormField>

          <FormField
            id="policy-servicePointSelectionMode"
            label="Chế độ chọn Điểm phục vụ"
            error={policyForm.formState.errors.servicePointSelectionMode?.message}
          >
            <Select
              {...policyForm.register('servicePointSelectionMode')}
              className="h-11 min-h-0 px-3 py-0"
            >
              <option value="NONE">Không hiển thị lựa chọn Điểm phục vụ</option>
              <option value="OPTIONAL">Cho phép khách tùy chọn Điểm phục vụ</option>
            </Select>
          </FormField>
        </form>
      )}
    </SlideOverDrawer>
  );
}
