'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SlideOverDrawer } from '@/features/tenant-admin/components/slide-over-drawer';
import {
  addIsoDays,
  type CreateShiftPayload,
  createShiftSchema,
  DAY_OF_WEEK_LABELS,
  DAYS_OF_WEEK,
  type DayOfWeek,
  parseTimeToMinutes,
  resolveRecurrenceDates,
} from '@/features/tenant-admin/schedule/schedule.schema';
import type { StaffItem } from '@/features/tenant-admin/staff/staff-directory.schema';
import {
  parseTenantAdminResponse,
  TenantAdminApiError,
} from '@/features/tenant-admin/tenant-admin-api';
import { cn } from '@/lib/utils';

export interface CreateShiftDrawerProps {
  tenantSlug: string;
  open: boolean;
  todayIso: string;
  activeSpecialists: StaffItem[];
  onClose: () => void;
}

/**
 * Recurring shift builder drawer for creating single or multi-day shifts
 * up to the 90-shift cap.
 */
export function CreateShiftDrawer({
  tenantSlug,
  open,
  todayIso,
  activeSpecialists,
  onClose,
}: CreateShiftDrawerProps) {
  const queryClient = useQueryClient();
  const [createError, setCreateError] = useState<string | null>(null);

  const createForm = useForm<CreateShiftPayload>({
    resolver: zodResolver(createShiftSchema) as never,
    defaultValues: {
      staffId: activeSpecialists[0]?.id ?? '',
      serviceId: '',
      workDate: todayIso,
      shiftStart: '08:00',
      shiftEnd: '12:00',
      repeatUntil: '',
      repeatDays: [],
    },
  });

  const selectedCreateStaffId = createForm.watch('staffId');
  const selectedCreateServiceId = createForm.watch('serviceId');
  const watchedWorkDate = createForm.watch('workDate');
  const watchedShiftStart = createForm.watch('shiftStart');
  const watchedShiftEnd = createForm.watch('shiftEnd');
  const watchedRepeatUntil = createForm.watch('repeatUntil');
  const watchedRepeatDays = createForm.watch('repeatDays');

  const selectedCreateStaff = activeSpecialists.find((s) => s.id === selectedCreateStaffId) ?? null;
  const assignedServicesForStaff = useMemo(
    () => (selectedCreateStaff?.assignedServices ?? []).filter((svc) => svc.status === 'ACTIVE'),
    [selectedCreateStaff]
  );

  // Auto-select single assigned service, clear if multiple or none.
  useEffect(() => {
    if (!selectedCreateStaff) {
      createForm.setValue('serviceId', '');
      return;
    }
    if (assignedServicesForStaff.length === 1) {
      createForm.setValue('serviceId', assignedServicesForStaff[0].id);
    } else if (!assignedServicesForStaff.some((svc) => svc.id === selectedCreateServiceId)) {
      createForm.setValue('serviceId', '');
    }
  }, [selectedCreateStaff, assignedServicesForStaff, selectedCreateServiceId, createForm]);

  const selectedServiceRecord = assignedServicesForStaff.find(
    (svc) => svc.id === selectedCreateServiceId
  );

  const durationMinutes =
    watchedShiftStart && watchedShiftEnd
      ? parseTimeToMinutes(watchedShiftEnd) - parseTimeToMinutes(watchedShiftStart)
      : 0;
  const durationBelowStandard =
    selectedServiceRecord !== undefined &&
    durationMinutes > 0 &&
    durationMinutes < selectedServiceRecord.standardDuration;

  const resolvedBatchDates = useMemo(
    () =>
      resolveRecurrenceDates({
        workDate: watchedWorkDate,
        repeatUntil: watchedRepeatUntil || undefined,
        repeatDays: watchedRepeatDays,
      }),
    [watchedWorkDate, watchedRepeatUntil, watchedRepeatDays]
  );

  const batchExceedsCap = resolvedBatchDates.length > 90;

  const createShiftMutation = useMutation({
    mutationFn: async (values: CreateShiftPayload) => {
      const response = await fetch('/api/tenant/calendar/shifts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      return parseTenantAdminResponse<unknown>(
        response,
        'Không thể tạo ca làm việc. Vui lòng thử lại.'
      );
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['tenant-shifts', tenantSlug] }),
        queryClient.invalidateQueries({ queryKey: ['tenant-day-slots', tenantSlug] }),
        queryClient.invalidateQueries({ queryKey: ['tenant-inspect-slots', tenantSlug] }),
      ]);
      setCreateError(null);
      onClose();
    },
    onError: (error) => {
      if (error instanceof TenantAdminApiError) {
        setCreateError(error.message);
      } else {
        setCreateError('Không thể tạo ca làm việc. Vui lòng thử lại.');
      }
    },
  });

  const toggleRepeatDay = (day: DayOfWeek) => {
    const current = createForm.getValues('repeatDays') ?? [];
    if (current.includes(day)) {
      createForm.setValue(
        'repeatDays',
        current.filter((item) => item !== day)
      );
    } else {
      createForm.setValue('repeatDays', [...current, day]);
    }
  };

  const handleClose = () => {
    setCreateError(null);
    onClose();
  };

  return (
    <SlideOverDrawer
      open={open}
      onClose={handleClose}
      title="Tạo ca làm việc"
      description="Chọn Điểm phục vụ đang hoạt động và dịch vụ được phân công. Hỗ trợ tạo đơn lẻ hoặc lặp lại theo ngày."
      footer={
        <>
          <Button type="button" variant="secondary" onClick={handleClose}>
            Hủy
          </Button>
          <Button
            type="submit"
            form="create-shift-form"
            disabled={
              createShiftMutation.isPending ||
              assignedServicesForStaff.length === 0 ||
              durationBelowStandard ||
              batchExceedsCap ||
              resolvedBatchDates.length === 0
            }
          >
            {createShiftMutation.isPending ? 'Đang tạo…' : 'Tạo ca làm việc'}
          </Button>
        </>
      }
    >
      <form
        id="create-shift-form"
        className="space-y-4"
        noValidate
        onSubmit={createForm.handleSubmit((values) => {
          if (durationBelowStandard || batchExceedsCap) {
            return;
          }
          setCreateError(null);
          createShiftMutation.mutate(values);
        })}
      >
        {createError && (
          <Alert variant="destructive">
            <AlertDescription>{createError}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="shift-staffId">Điểm phục vụ</Label>
          <select
            id="shift-staffId"
            {...createForm.register('staffId')}
            className="h-11 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink focus:border-nt-brand focus:outline-none"
          >
            <option value="">Chọn Điểm phục vụ đang hoạt động</option>
            {activeSpecialists.map((staff) => (
              <option key={staff.id} value={staff.id}>
                {staff.fullName} ({staff.staffCode})
              </option>
            ))}
          </select>
          {activeSpecialists.length === 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-nt-control border border-nt-amber-border bg-nt-amber-wash px-3 py-2 text-xs text-nt-amber-ink">
              <span>Chưa có Điểm phục vụ đang hoạt động để xếp ca.</span>
              <Link
                href={`/${encodeURIComponent(tenantSlug)}/tenant/staff`}
                className="font-semibold underline hover:text-nt-ink"
              >
                Đi tới Nhân sự
              </Link>
            </div>
          )}
          {createForm.formState.errors.staffId && (
            <p className="text-xs text-nt-crimson-ink">
              {createForm.formState.errors.staffId.message}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="shift-serviceId">Dịch vụ</Label>
          <select
            id="shift-serviceId"
            {...createForm.register('serviceId')}
            disabled={assignedServicesForStaff.length === 0}
            className="h-11 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink focus:border-nt-brand focus:outline-none disabled:bg-nt-well"
          >
            {assignedServicesForStaff.length === 0 ? (
              <option value="">Điểm phục vụ chưa được phân công dịch vụ nào</option>
            ) : (
              <>
                {assignedServicesForStaff.length > 1 && (
                  <option value="">Chọn dịch vụ được phân công</option>
                )}
                {assignedServicesForStaff.map((service) => (
                  <option key={service.id} value={service.id}>
                    {service.serviceName} ({service.standardDuration} phút)
                  </option>
                ))}
              </>
            )}
          </select>
          {selectedCreateStaff && assignedServicesForStaff.length === 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-nt-control border border-nt-amber-border bg-nt-amber-wash px-3 py-2 text-xs text-nt-amber-ink">
              <span>
                Điểm phục vụ này chưa có dịch vụ đang hoạt động. Vui lòng phân công dịch vụ trước
                khi xếp ca.
              </span>
              <Link
                href={`/${encodeURIComponent(tenantSlug)}/tenant/staff`}
                className="font-semibold underline hover:text-nt-ink"
              >
                Phân công tại Nhân sự
              </Link>
            </div>
          )}
          {createForm.formState.errors.serviceId && (
            <p className="text-xs text-nt-crimson-ink">
              {createForm.formState.errors.serviceId.message}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="shift-workDate">Ngày làm việc</Label>
          <Input
            id="shift-workDate"
            type="date"
            min={todayIso}
            {...createForm.register('workDate')}
          />
          {createForm.formState.errors.workDate && (
            <p className="text-xs text-nt-crimson-ink">
              {createForm.formState.errors.workDate.message}
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="shift-start">Giờ bắt đầu</Label>
            <Input id="shift-start" type="time" {...createForm.register('shiftStart')} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="shift-end">Giờ kết thúc</Label>
            <Input id="shift-end" type="time" {...createForm.register('shiftEnd')} />
          </div>
        </div>

        {createForm.formState.errors.shiftEnd && (
          <p className="text-xs text-nt-crimson-ink">
            {createForm.formState.errors.shiftEnd.message}
          </p>
        )}
        {durationBelowStandard && selectedServiceRecord && (
          <p className="text-xs text-nt-crimson-ink">
            Thời lượng ca làm việc phải đạt tối thiểu {selectedServiceRecord.standardDuration} phút
            theo thời lượng chuẩn của dịch vụ.
          </p>
        )}

        <div className="space-y-2 border-t border-nt-rule pt-3">
          <Label htmlFor="shift-repeatUntil">
            Lặp lại đến ngày (không bắt buộc, tối đa 90 ngày)
          </Label>
          <Input
            id="shift-repeatUntil"
            type="date"
            min={watchedWorkDate || todayIso}
            max={watchedWorkDate ? addIsoDays(watchedWorkDate, 89) : undefined}
            {...createForm.register('repeatUntil')}
          />
          {createForm.formState.errors.repeatUntil && (
            <p className="text-xs text-nt-crimson-ink">
              {createForm.formState.errors.repeatUntil.message}
            </p>
          )}

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-nt-ink-muted">
              Các ngày trong tuần (để trống để lặp mọi ngày)
            </p>
            <div className="flex flex-wrap gap-1.5">
              {DAYS_OF_WEEK.map((day) => {
                const selected = (watchedRepeatDays ?? []).includes(day);
                const disabled = !watchedRepeatUntil;
                return (
                  <button
                    key={day}
                    type="button"
                    disabled={disabled}
                    aria-pressed={selected}
                    onClick={() => toggleRepeatDay(day)}
                    className={cn(
                      'rounded-nt-control border px-2.5 py-1 text-xs font-semibold transition-colors',
                      disabled
                        ? 'cursor-not-allowed border-nt-rule-strong bg-nt-well text-nt-ink-subtle'
                        : selected
                          ? 'border-nt-brand bg-nt-brand text-nt-on-brand'
                          : 'border-nt-rule-strong bg-nt-surface text-nt-ink hover:bg-nt-paper'
                    )}
                  >
                    {DAY_OF_WEEK_LABELS[day]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-nt-control border border-nt-rule bg-nt-paper px-3 py-2 text-xs">
            <p className="font-semibold text-nt-ink">Sẽ tạo {resolvedBatchDates.length} ca</p>
            {batchExceedsCap ? (
              <p className="mt-0.5 text-nt-crimson-ink">
                Mỗi lần tạo tối đa 90 ca làm việc. Vui lòng rút ngắn khoảng lặp.
              </p>
            ) : (
              <p className="mt-0.5 text-nt-ink-muted">
                Hệ thống kiểm tra toàn bộ ngày trước khi lưu; nếu có bất kỳ ngày nào trùng lịch,
                không có ca nào được tạo.
              </p>
            )}
          </div>
        </div>
      </form>
    </SlideOverDrawer>
  );
}
