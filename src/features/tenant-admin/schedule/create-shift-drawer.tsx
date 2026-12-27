'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FormErrorSummary } from '@/components/ui/form-error-summary';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useFormValidationAnnouncement } from '@/components/ui/use-form-validation-announcement';
import { SlideOverDrawer } from '@/features/tenant-admin/components/slide-over-drawer';
import {
  addIsoDays,
  type CreateShiftPayload,
  createShiftSchema,
  DAY_OF_WEEK_LABELS,
  DAYS_OF_WEEK,
  type DayOfWeek,
  diffIsoDays,
  parseTimeToMinutes,
  resolveRecurrenceDates,
} from '@/features/tenant-admin/schedule/schedule.schema';
import type { StaffItem } from '@/features/tenant-admin/staff/staff-directory.schema';
import {
  parseTenantAdminResponse,
  TenantAdminApiError,
} from '@/features/tenant-admin/tenant-admin-api';
import { cn } from '@/lib/utils';

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function formatShortDate(isoDate: string): string {
  const [, month, day] = isoDate.split('-');
  return day && month ? `${day}/${month}` : isoDate;
}

type SubmitMode = 'close' | 'continue';

interface SavedShiftNotice {
  workDate: string;
  count: number;
}

export interface CreateShiftDrawerProps {
  tenantSlug: string;
  open: boolean;
  todayIso: string;
  activeServicePoints: StaffItem[];
  initialWorkDate?: string;
  initialStaffId?: string;
  initialServiceId?: string;
  onActiveDateChange?: (nextWorkDate: string) => void;
  onClose: () => void;
}

/**
 * Recurring shift builder drawer for creating single or multi-day shifts
 * up to the 90-shift cap, with cell-context prefill and continuous
 * save-and-add-another authoring.
 */
export function CreateShiftDrawer({
  tenantSlug,
  open,
  todayIso,
  activeServicePoints,
  initialWorkDate,
  initialStaffId,
  initialServiceId,
  onActiveDateChange,
  onClose,
}: CreateShiftDrawerProps) {
  const queryClient = useQueryClient();
  const [createError, setCreateError] = useState<string | null>(null);
  const [lastSavedNotice, setLastSavedNotice] = useState<SavedShiftNotice | null>(null);

  const isServicePivotPrefill = Boolean(initialServiceId && !initialStaffId);

  const servicePointOptions = useMemo(() => {
    if (!isServicePivotPrefill || !initialServiceId) {
      return activeServicePoints;
    }
    return activeServicePoints.filter((staff) =>
      (staff.assignedServices ?? []).some(
        (svc) => svc.id === initialServiceId && svc.status === 'ACTIVE'
      )
    );
  }, [activeServicePoints, initialServiceId, isServicePivotPrefill]);

  const noEligibleServicePointsForService =
    isServicePivotPrefill && activeServicePoints.length > 0 && servicePointOptions.length === 0;

  const resolvedDefaultWorkDate =
    initialWorkDate && ISO_DATE_PATTERN.test(initialWorkDate) && initialWorkDate >= todayIso
      ? initialWorkDate
      : todayIso;

  const resolvedDefaultStaffId = (() => {
    if (initialStaffId && activeServicePoints.some((staff) => staff.id === initialStaffId)) {
      return initialStaffId;
    }
    if (isServicePivotPrefill) {
      return servicePointOptions.length === 1 ? servicePointOptions[0].id : '';
    }
    return activeServicePoints[0]?.id ?? '';
  })();

  const resolvedDefaultServiceId = (() => {
    if (!resolvedDefaultStaffId) {
      return '';
    }
    const staff = activeServicePoints.find((item) => item.id === resolvedDefaultStaffId);
    const activeAssigned = (staff?.assignedServices ?? []).filter((svc) => svc.status === 'ACTIVE');
    if (initialServiceId && activeAssigned.some((svc) => svc.id === initialServiceId)) {
      return initialServiceId;
    }
    return activeAssigned.length === 1 ? activeAssigned[0].id : '';
  })();

  const createForm = useForm<CreateShiftPayload>({
    resolver: zodResolver(createShiftSchema) as never,
    defaultValues: {
      staffId: resolvedDefaultStaffId,
      serviceId: resolvedDefaultServiceId,
      workDate: resolvedDefaultWorkDate,
      shiftStart: '08:00',
      shiftEnd: '12:00',
      repeatUntil: '',
      repeatDays: [],
    },
  });

  const handleInvalidCreateSubmit = useFormValidationAnnouncement<CreateShiftPayload>(() => {
    setCreateError(null);
    setLastSavedNotice(null);
  });

  const selectedCreateStaffId = createForm.watch('staffId');
  const selectedCreateServiceId = createForm.watch('serviceId');
  const watchedWorkDate = createForm.watch('workDate');
  const watchedShiftStart = createForm.watch('shiftStart');
  const watchedShiftEnd = createForm.watch('shiftEnd');
  const watchedRepeatUntil = createForm.watch('repeatUntil');
  const watchedRepeatDays = createForm.watch('repeatDays');

  const selectedCreateStaff =
    servicePointOptions.find((s) => s.id === selectedCreateStaffId) ?? null;
  const assignedServicesForStaff = useMemo(
    () => (selectedCreateStaff?.assignedServices ?? []).filter((svc) => svc.status === 'ACTIVE'),
    [selectedCreateStaff]
  );

  // Auto-select prefilled service or single assigned service, clear if multiple or none.
  useEffect(() => {
    if (!selectedCreateStaff) {
      createForm.setValue('serviceId', '');
      return;
    }
    if (
      initialServiceId &&
      !selectedCreateServiceId &&
      assignedServicesForStaff.some((svc) => svc.id === initialServiceId)
    ) {
      createForm.setValue('serviceId', initialServiceId);
      return;
    }
    if (assignedServicesForStaff.length === 1) {
      createForm.setValue('serviceId', assignedServicesForStaff[0].id);
    } else if (!assignedServicesForStaff.some((svc) => svc.id === selectedCreateServiceId)) {
      createForm.setValue('serviceId', '');
    }
  }, [
    selectedCreateStaff,
    assignedServicesForStaff,
    selectedCreateServiceId,
    initialServiceId,
    createForm,
  ]);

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

  const spanExceedsCap =
    ISO_DATE_PATTERN.test(watchedWorkDate) &&
    Boolean(watchedRepeatUntil) &&
    ISO_DATE_PATTERN.test(watchedRepeatUntil) &&
    diffIsoDays(watchedWorkDate, watchedRepeatUntil) > 89;
  const batchExceedsCap = resolvedBatchDates.length > 90 || spanExceedsCap;

  const createShiftMutation = useMutation({
    mutationFn: async ({ values }: { values: CreateShiftPayload; mode: SubmitMode }) => {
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
    onSuccess: async (data, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['tenant-shifts', tenantSlug] }),
        queryClient.invalidateQueries({ queryKey: ['tenant-day-slots', tenantSlug] }),
        queryClient.invalidateQueries({ queryKey: ['tenant-inspect-slots', tenantSlug] }),
      ]);
      setCreateError(null);
      if (variables.mode === 'continue') {
        const createdCount = Array.isArray(data) && data.length > 0 ? data.length : 1;
        const nextWorkDate = addIsoDays(variables.values.workDate, 1);
        createForm.reset({
          staffId: variables.values.staffId,
          serviceId: variables.values.serviceId,
          workDate: nextWorkDate,
          shiftStart: variables.values.shiftStart,
          shiftEnd: variables.values.shiftEnd,
          repeatUntil: '',
          repeatDays: [],
        });
        setLastSavedNotice({
          workDate: variables.values.workDate,
          count: createdCount,
        });
        onActiveDateChange?.(nextWorkDate);
        return;
      }
      onClose();
    },
    onError: (error) => {
      setLastSavedNotice(null);
      if (error instanceof TenantAdminApiError) {
        setCreateError(error.message);
      } else {
        setCreateError('Không thể tạo ca làm việc. Vui lòng thử lại.');
      }
    },
  });

  const submitWithMode = (mode: SubmitMode) =>
    createForm.handleSubmit((values) => {
      if (durationBelowStandard || batchExceedsCap) {
        return;
      }
      setCreateError(null);
      setLastSavedNotice(null);
      createShiftMutation.mutate({ values, mode });
    }, handleInvalidCreateSubmit);

  const toggleRepeatDay = (day: DayOfWeek) => {
    setLastSavedNotice(null);
    const current = createForm.getValues('repeatDays') ?? [];
    if (current.includes(day)) {
      createForm.setValue(
        'repeatDays',
        current.filter((item) => item !== day),
        { shouldDirty: true }
      );
    } else {
      createForm.setValue('repeatDays', [...current, day], { shouldDirty: true });
    }
  };

  const handleClose = () => {
    setCreateError(null);
    setLastSavedNotice(null);
    onClose();
  };

  const isSubmitDisabled =
    createShiftMutation.isPending ||
    assignedServicesForStaff.length === 0 ||
    durationBelowStandard ||
    batchExceedsCap ||
    resolvedBatchDates.length === 0;
  const isSaveAndContinueDisabled = isSubmitDisabled || Boolean(watchedRepeatUntil);
  const activeSubmitMode = createShiftMutation.variables?.mode;

  return (
    <SlideOverDrawer
      open={open}
      onClose={handleClose}
      preventClose={createShiftMutation.isPending}
      isDirty={createForm.formState.isDirty}
      title="Tạo ca làm việc"
      description="Chọn Điểm phục vụ đang hoạt động và dịch vụ được phân công. Hỗ trợ tạo đơn lẻ hoặc lặp lại theo ngày."
      footer={({ requestClose }) => (
        <>
          <Button
            type="button"
            variant="secondary"
            disabled={createShiftMutation.isPending}
            onClick={requestClose}
          >
            Hủy
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={isSaveAndContinueDisabled}
            title={watchedRepeatUntil ? 'Không khả dụng khi tạo ca lặp lại' : undefined}
            className="border-nt-brand text-nt-brand hover:bg-nt-brand-wash/40"
            onClick={() => void submitWithMode('continue')()}
          >
            {createShiftMutation.isPending && activeSubmitMode === 'continue'
              ? 'Đang lưu…'
              : 'Lưu & tạo ca tiếp'}
          </Button>
          <Button type="submit" form="create-shift-form" disabled={isSubmitDisabled}>
            {createShiftMutation.isPending && activeSubmitMode === 'close'
              ? 'Đang tạo…'
              : 'Tạo ca làm việc'}
          </Button>
        </>
      )}
    >
      <form
        id="create-shift-form"
        className="space-y-4"
        noValidate
        onChange={() => {
          if (lastSavedNotice) {
            setLastSavedNotice(null);
          }
        }}
        onSubmit={submitWithMode('close')}
      >
        {lastSavedNotice && (
          <Alert variant="success" role="status">
            <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            <AlertDescription>
              Đã tạo {lastSavedNotice.count} ca ngày {formatShortDate(lastSavedNotice.workDate)}.
              Sẵn sàng tạo ca tiếp theo.
            </AlertDescription>
          </Alert>
        )}

        {createError && (
          <Alert variant="destructive">
            <AlertDescription>{createError}</AlertDescription>
          </Alert>
        )}

        <FormErrorSummary
          errors={createForm.formState.errors}
          show={createForm.formState.isSubmitted && !createError}
        />

        <FormField
          id="shift-staffId"
          label="Điểm phục vụ"
          required
          error={createForm.formState.errors.staffId?.message}
          afterControl={
            activeServicePoints.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-nt-control border border-nt-amber-border bg-nt-amber-wash px-3 py-2 text-xs text-nt-amber-ink">
                <span>Chưa có Điểm phục vụ đang hoạt động để xếp ca.</span>
                <Link
                  href={`/${encodeURIComponent(tenantSlug)}/tenant/staff`}
                  className="font-semibold underline hover:text-nt-ink"
                >
                  Đi tới Nhân sự
                </Link>
              </div>
            ) : noEligibleServicePointsForService ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-nt-control border border-nt-amber-border bg-nt-amber-wash px-3 py-2 text-xs text-nt-amber-ink">
                <span>Chưa có Điểm phục vụ đang hoạt động nào được phân công dịch vụ này.</span>
                <Link
                  href={`/${encodeURIComponent(tenantSlug)}/tenant/staff`}
                  className="font-semibold underline hover:text-nt-ink"
                >
                  Phân công tại Nhân sự
                </Link>
              </div>
            ) : null
          }
        >
          <Select
            {...createForm.register('staffId')}
            disabled={noEligibleServicePointsForService}
            className="h-11 min-h-0 px-3 py-0"
          >
            <option value="">
              {noEligibleServicePointsForService
                ? 'Chưa có Điểm phục vụ được phân công dịch vụ này'
                : 'Chọn Điểm phục vụ đang hoạt động'}
            </option>
            {servicePointOptions.map((staff) => (
              <option key={staff.id} value={staff.id}>
                {staff.fullName} ({staff.staffCode})
              </option>
            ))}
          </Select>
        </FormField>

        <FormField
          id="shift-serviceId"
          label="Dịch vụ"
          required
          error={createForm.formState.errors.serviceId?.message}
          afterControl={
            selectedCreateStaff && assignedServicesForStaff.length === 0 ? (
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
            ) : null
          }
        >
          <Select
            {...createForm.register('serviceId')}
            disabled={assignedServicesForStaff.length === 0}
            className="h-11 min-h-0 px-3 py-0"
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
          </Select>
        </FormField>

        <FormField
          id="shift-workDate"
          label="Ngày làm việc"
          required
          error={createForm.formState.errors.workDate?.message}
        >
          <Input
            type="date"
            min={todayIso}
            className={cn(lastSavedNotice && 'border-nt-brand')}
            {...createForm.register('workDate')}
          />
        </FormField>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField
            id="shift-start"
            label="Giờ bắt đầu"
            required
            className="min-w-0"
            error={createForm.formState.errors.shiftStart?.message}
          >
            <Input type="time" {...createForm.register('shiftStart')} />
          </FormField>
          <FormField
            id="shift-end"
            label="Giờ kết thúc"
            required
            className="min-w-0"
            error={
              createForm.formState.errors.shiftEnd?.message ??
              (durationBelowStandard && selectedServiceRecord
                ? `Thời lượng ca làm việc phải đạt tối thiểu ${selectedServiceRecord.standardDuration} phút theo thời lượng chuẩn của dịch vụ.`
                : undefined)
            }
          >
            <Input type="time" {...createForm.register('shiftEnd')} />
          </FormField>
        </div>

        <div className="space-y-2 border-t border-nt-rule pt-3">
          <FormField
            id="shift-repeatUntil"
            label="Lặp lại đến ngày (không bắt buộc, tối đa 90 ngày)"
            error={createForm.formState.errors.repeatUntil?.message}
          >
            <Input
              type="date"
              min={watchedWorkDate || todayIso}
              max={watchedWorkDate ? addIsoDays(watchedWorkDate, 89) : undefined}
              {...createForm.register('repeatUntil')}
            />
          </FormField>

          <fieldset className="m-0 min-w-0 space-y-1.5 border-0 p-0">
            <legend className="p-0 text-xs font-medium text-nt-ink-muted">
              Các ngày trong tuần (để trống để lặp mọi ngày)
            </legend>
            <div className="flex flex-wrap gap-1.5">
              {DAYS_OF_WEEK.map((day) => {
                const selected = (watchedRepeatDays ?? []).includes(day);
                const disabled = !watchedRepeatUntil;
                return (
                  <Button
                    key={day}
                    type="button"
                    variant={selected && !disabled ? 'default' : 'outline'}
                    size="sm"
                    disabled={disabled}
                    aria-pressed={selected}
                    onClick={() => toggleRepeatDay(day)}
                    className={cn(
                      'px-3 text-xs',
                      disabled
                        ? 'border-nt-rule-strong bg-nt-well text-nt-ink-subtle'
                        : !selected &&
                            'border-nt-rule-strong bg-nt-surface text-nt-ink hover:bg-nt-paper'
                    )}
                  >
                    {DAY_OF_WEEK_LABELS[day]}
                  </Button>
                );
              })}
            </div>
          </fieldset>

          <div className="rounded-nt-control border border-nt-rule bg-nt-paper px-3 py-2 text-xs">
            <p role="status" className="font-semibold text-nt-ink">
              Sẽ tạo {resolvedBatchDates.length} ca
            </p>
            {batchExceedsCap ? (
              <p role="alert" className="mt-0.5 text-nt-crimson-ink">
                Mỗi lần tạo tối đa 90 ca làm việc. Vui lòng rút ngắn khoảng lặp.
              </p>
            ) : (
              <p className="mt-0.5 text-nt-ink-muted">
                Nền tảng kiểm tra toàn bộ ngày trước khi lưu; nếu có bất kỳ ngày nào trùng lịch,
                không có ca nào được tạo.
              </p>
            )}
          </div>
        </div>
      </form>
    </SlideOverDrawer>
  );
}
