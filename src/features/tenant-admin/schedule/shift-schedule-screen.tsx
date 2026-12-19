'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Clock,
  Pencil,
  Plus,
  Settings2,
  XCircle,
} from 'lucide-react';
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ConfirmDialog } from '@/features/tenant-admin/components/confirm-dialog';
import { SlideOverDrawer } from '@/features/tenant-admin/components/slide-over-drawer';
import { TenantStatusBadge } from '@/features/tenant-admin/components/tenant-status-badge';
import {
  addIsoDays,
  type CalendarSettings,
  type CreateShiftPayload,
  createShiftSchema,
  DAY_OF_WEEK_LABELS,
  DAYS_OF_WEEK,
  type DayOfWeek,
  formatShortTime,
  getMondayIso,
  getTodayIso,
  getWeekDates,
  hasBookedSlotInShiftWindow,
  parseTimeToMinutes,
  resolveRecurrenceDates,
  SHIFT_CANCEL_BOOKED_TOOLTIP,
  SHIFT_CANCEL_SYS_005_MESSAGE,
  type ShiftItem,
  type TimeSlotItem,
  type UpdateCalendarSettingsPayload,
  updateCalendarSettingsSchema,
  type UpdateShiftPayload,
  updateShiftSchema,
} from '@/features/tenant-admin/schedule/schedule.schema';
import type { ServiceItem } from '@/features/tenant-admin/services/service-catalog.schema';
import type { StaffItem } from '@/features/tenant-admin/staff/staff-directory.schema';
import type { PaginatedResult } from '@/lib/bff/pagination';
import { formatBackendTimestamp } from '@/lib/bff/timestamp';
import { cn } from '@/lib/utils';

const PIVOT_MODES = ['staff', 'service'] as const;
const WEEKDAY_SHORT_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

class ScheduleApiError extends Error {
  readonly status: number;
  readonly errorCode?: string;
  readonly fieldErrors?: Record<string, string>;

  constructor(
    message: string,
    status: number,
    errorCode?: string,
    fieldErrors?: Record<string, string>
  ) {
    super(message);
    this.name = 'ScheduleApiError';
    this.status = status;
    this.errorCode = errorCode;
    this.fieldErrors = fieldErrors;
  }
}

async function parseScheduleResponse<T>(response: Response): Promise<T> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const err = (payload ?? {}) as {
      errorCode?: string;
      message?: string;
      data?: Record<string, string>;
    };
    throw new ScheduleApiError(
      err.message ?? 'Không thể hoàn tất thao tác lịch làm việc. Vui lòng thử lại.',
      response.status,
      err.errorCode,
      err.data
    );
  }

  return (payload as { data: T }).data;
}

const scheduleQueryParsers = {
  pivot: parseAsStringLiteral(PIVOT_MODES).withDefault('staff'),
  week: parseAsString,
};

const NUQS_OPTIONS = {
  history: 'replace' as const,
  shallow: true,
  clearOnDefault: true,
};

function formatDayHeader(isoDate: string): string {
  const [, month, day] = isoDate.split('-');
  return `${day}/${month}`;
}

export interface ShiftScheduleScreenProps {
  tenantSlug: string;
}

/**
 * Pivotable Shift Schedule matrix, recurring shift builder, slot inspector, and
 * booking policy workspace at `/<tenantSlug>/tenant/schedule`.
 */
export function ShiftScheduleScreen({ tenantSlug }: ShiftScheduleScreenProps) {
  const queryClient = useQueryClient();
  const todayIso = useMemo(() => getTodayIso(), []);
  const currentMondayIso = useMemo(() => getMondayIso(todayIso), [todayIso]);

  const [urlState, setUrlState] = useQueryStates(scheduleQueryParsers, NUQS_OPTIONS);

  const mondayIso = useMemo(() => {
    if (!urlState.week || !/^\d{4}-\d{2}-\d{2}$/.test(urlState.week)) {
      return currentMondayIso;
    }
    return getMondayIso(urlState.week);
  }, [urlState.week, currentMondayIso]);

  useEffect(() => {
    if (urlState.week && urlState.week !== mondayIso) {
      void setUrlState({ week: mondayIso === currentMondayIso ? null : mondayIso });
    }
  }, [urlState.week, mondayIso, currentMondayIso, setUrlState]);

  const weekDates = useMemo(() => getWeekDates(mondayIso), [mondayIso]);
  const weekStart = weekDates[0];
  const weekEnd = weekDates[6];

  const shiftsQuery = useQuery({
    queryKey: ['tenant-shifts', tenantSlug, weekStart, weekEnd],
    queryFn: async () => {
      const response = await fetch(
        `/api/tenant/calendar/shifts?startDate=${encodeURIComponent(weekStart)}&endDate=${encodeURIComponent(weekEnd)}`,
        { cache: 'no-store' }
      );
      return parseScheduleResponse<ShiftItem[]>(response);
    },
  });

  const specialistsQuery = useQuery({
    queryKey: ['tenant-specialists-for-schedule', tenantSlug],
    queryFn: async () => {
      const response = await fetch('/api/tenant/staff?role=SPECIALIST&size=100&page=1', {
        cache: 'no-store',
      });
      return parseScheduleResponse<PaginatedResult<StaffItem>>(response);
    },
  });

  const servicesQuery = useQuery({
    queryKey: ['tenant-services-for-schedule', tenantSlug],
    queryFn: async () => {
      const response = await fetch('/api/tenant/services?size=100&page=1', {
        cache: 'no-store',
      });
      return parseScheduleResponse<PaginatedResult<ServiceItem>>(response);
    },
  });

  const shifts = useMemo(() => shiftsQuery.data ?? [], [shiftsQuery.data]);
  const allSpecialists = useMemo(() => specialistsQuery.data?.items ?? [], [specialistsQuery.data]);
  const activeSpecialists = useMemo(
    () => allSpecialists.filter((staff) => staff.status === 'ACTIVE'),
    [allSpecialists]
  );
  const allServices = useMemo(() => servicesQuery.data?.items ?? [], [servicesQuery.data]);

  // Preload day slots with availableOnly=false for all visible scheduled shifts.
  const slotLookupPairs = useMemo(() => {
    const seen = new Set<string>();
    const pairs: Array<{ serviceId: string; workDate: string }> = [];
    for (const shift of shifts) {
      if (shift.status === 'CANCELLED' || shift.workDate < todayIso) {
        continue;
      }
      const key = `${shift.serviceId}|${shift.workDate}`;
      if (!seen.has(key)) {
        seen.add(key);
        pairs.push({ serviceId: shift.serviceId, workDate: shift.workDate });
      }
    }
    return pairs;
  }, [shifts, todayIso]);

  const slotQueries = useQueries({
    queries: slotLookupPairs.map((pair) => ({
      queryKey: ['tenant-day-slots', tenantSlug, pair.serviceId, pair.workDate],
      queryFn: async () => {
        const response = await fetch(
          `/api/tenant/calendar/slots?serviceId=${encodeURIComponent(pair.serviceId)}&workDate=${encodeURIComponent(pair.workDate)}&availableOnly=false`,
          { cache: 'no-store' }
        );
        return parseScheduleResponse<TimeSlotItem[]>(response);
      },
    })),
  });

  const allLoadedSlots = useMemo(
    () => slotQueries.flatMap((query) => query.data ?? []),
    [slotQueries]
  );

  // Build matrix rows: active records + inactive records that still have shifts in this week.
  const matrixRows = useMemo(() => {
    if (urlState.pivot === 'staff') {
      const staffIdsWithShifts = new Set(shifts.map((shift) => shift.staffId));
      const rows = allSpecialists
        .filter((staff) => staff.status === 'ACTIVE' || staffIdsWithShifts.has(staff.id))
        .map((staff) => ({
          id: staff.id,
          title: staff.fullName,
          subtitle: staff.staffCode,
          inactive: staff.status !== 'ACTIVE',
        }));

      const knownIds = new Set(rows.map((row) => row.id));
      for (const shift of shifts) {
        if (!knownIds.has(shift.staffId)) {
          knownIds.add(shift.staffId);
          rows.push({
            id: shift.staffId,
            title: shift.staffFullName ?? 'Điểm phục vụ',
            subtitle: shift.staffCode ?? '',
            inactive: true,
          });
        }
      }
      return rows;
    }

    const serviceIdsWithShifts = new Set(shifts.map((shift) => shift.serviceId));
    const rows = allServices
      .filter((service) => service.status === 'ACTIVE' || serviceIdsWithShifts.has(service.id))
      .map((service) => ({
        id: service.id,
        title: service.serviceName,
        subtitle: `${service.serviceCode} · ${service.standardDuration} phút`,
        inactive: service.status !== 'ACTIVE',
      }));

    const knownIds = new Set(rows.map((row) => row.id));
    for (const shift of shifts) {
      if (!knownIds.has(shift.serviceId)) {
        knownIds.add(shift.serviceId);
        rows.push({
          id: shift.serviceId,
          title: shift.serviceName ?? 'Dịch vụ',
          subtitle: '',
          inactive: true,
        });
      }
    }
    return rows;
  }, [urlState.pivot, shifts, allSpecialists, allServices]);

  // Create shift drawer state.
  const [createOpen, setCreateOpen] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const createForm = useForm<CreateShiftPayload>({
    resolver: zodResolver(createShiftSchema) as never,
    defaultValues: {
      staffId: '',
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
      return parseScheduleResponse<unknown>(response);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['tenant-shifts', tenantSlug] });
      setCreateOpen(false);
      setCreateError(null);
    },
    onError: (error) => {
      if (error instanceof ScheduleApiError) {
        setCreateError(error.message);
      } else {
        setCreateError('Không thể tạo ca làm việc. Vui lòng thử lại.');
      }
    },
  });

  // Edit shift drawer state.
  const [editingShift, setEditingShift] = useState<ShiftItem | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [editConflictCode, setEditConflictCode] = useState<string | null>(null);

  const editForm = useForm<UpdateShiftPayload>({
    resolver: zodResolver(updateShiftSchema) as never,
    defaultValues: {
      shiftStart: '08:00',
      shiftEnd: '12:00',
    },
  });

  const openEditShift = (shift: ShiftItem) => {
    setEditingShift(shift);
    setEditError(null);
    setEditConflictCode(null);
    editForm.reset({
      shiftStart: formatShortTime(shift.shiftStart),
      shiftEnd: formatShortTime(shift.shiftEnd),
    });
  };

  const editShiftMutation = useMutation({
    mutationFn: async ({ shiftId, values }: { shiftId: string; values: UpdateShiftPayload }) => {
      const response = await fetch(`/api/tenant/calendar/shifts/${encodeURIComponent(shiftId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      return parseScheduleResponse<ShiftItem>(response);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['tenant-shifts', tenantSlug] });
      setEditingShift(null);
      setEditError(null);
      setEditConflictCode(null);
    },
    onError: (error) => {
      if (error instanceof ScheduleApiError) {
        setEditError(error.message);
        setEditConflictCode(error.errorCode ?? null);
      } else {
        setEditError('Không thể cập nhật giờ ca làm việc. Vui lòng thử lại.');
        setEditConflictCode(null);
      }
    },
  });

  // Cancel shift dialog state (including 500 SYS_005 fallback with "Chỉnh sửa giờ").
  const [cancellingShift, setCancellingShift] = useState<ShiftItem | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelSys005Fallback, setCancelSys005Fallback] = useState(false);

  const cancelShiftMutation = useMutation({
    mutationFn: async (shiftId: string) => {
      const response = await fetch(
        `/api/tenant/calendar/shifts/${encodeURIComponent(shiftId)}/cancel`,
        { method: 'PUT' }
      );
      await parseScheduleResponse<unknown>(response);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['tenant-shifts', tenantSlug] });
      setCancellingShift(null);
      setCancelError(null);
      setCancelSys005Fallback(false);
    },
    onError: (error) => {
      if (error instanceof ScheduleApiError) {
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

  // Secondary drawer: Slot inspector (Kiểm tra khung giờ).
  const [slotsDrawerOpen, setSlotsDrawerOpen] = useState(false);
  const [inspectServiceId, setInspectServiceId] = useState('');
  const [inspectDate, setInspectDate] = useState(todayIso);

  const inspectSlotsQuery = useQuery({
    queryKey: ['tenant-inspect-slots', tenantSlug, inspectServiceId, inspectDate],
    enabled: slotsDrawerOpen && Boolean(inspectServiceId) && Boolean(inspectDate),
    queryFn: async () => {
      const response = await fetch(
        `/api/tenant/calendar/slots?serviceId=${encodeURIComponent(inspectServiceId)}&workDate=${encodeURIComponent(inspectDate)}&availableOnly=false`,
        { cache: 'no-store' }
      );
      return parseScheduleResponse<TimeSlotItem[]>(response);
    },
  });

  // Secondary drawer: Booking Policy (Chính sách đặt hẹn).
  const [policyDrawerOpen, setPolicyDrawerOpen] = useState(false);
  const [policyError, setPolicyError] = useState<string | null>(null);
  const [policySavedNotice, setPolicySavedNotice] = useState<string | null>(null);

  const policyQuery = useQuery({
    queryKey: ['tenant-calendar-settings', tenantSlug],
    enabled: policyDrawerOpen,
    queryFn: async () => {
      const response = await fetch('/api/tenant/calendar/settings', { cache: 'no-store' });
      return parseScheduleResponse<CalendarSettings>(response);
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
      return parseScheduleResponse<CalendarSettings>(response);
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
        error instanceof ScheduleApiError
          ? error.message
          : 'Không thể lưu chính sách đặt hẹn. Vui lòng thử lại.'
      );
    },
  });

  const formattedPolicyUpdatedAt = policyQuery.data?.updatedAt
    ? formatBackendTimestamp(policyQuery.data.updatedAt)
    : null;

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

  return (
    <main data-mode="operational" className="flex-1 bg-nt-paper px-4 py-6 text-nt-ink sm:px-6">
      <div className="mx-auto max-w-[1320px] space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-nt-rule pb-4">
          <div className="space-y-1">
            <h1 className="text-xl font-semibold tracking-tight text-nt-ink">Lịch ca làm việc</h1>
            <p className="text-sm text-nt-ink-muted">
              Phân bổ ca làm việc theo Điểm phục vụ hoặc dịch vụ, kiểm tra khung giờ và thiết lập
              chính sách đặt hẹn.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                if (!inspectServiceId && allServices[0]) {
                  setInspectServiceId(allServices[0].id);
                }
                setSlotsDrawerOpen(true);
              }}
            >
              <Clock className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span>Kiểm tra khung giờ</span>
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setPolicyError(null);
                setPolicySavedNotice(null);
                setPolicyDrawerOpen(true);
              }}
            >
              <Settings2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span>Chính sách đặt hẹn</span>
            </Button>
            <Button
              type="button"
              onClick={() => {
                setCreateError(null);
                createForm.reset({
                  staffId: activeSpecialists[0]?.id ?? '',
                  serviceId: '',
                  workDate: todayIso,
                  shiftStart: '08:00',
                  shiftEnd: '12:00',
                  repeatUntil: '',
                  repeatDays: [],
                });
                setCreateOpen(true);
              }}
            >
              <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Tạo ca làm việc</span>
            </Button>
          </div>
        </header>

        <section
          aria-label="Điều khiển lịch ca làm việc"
          className="flex flex-wrap items-center justify-between gap-3 rounded-nt-pane border border-nt-rule bg-nt-surface p-3.5"
        >
          <div className="inline-flex rounded-nt-control border border-nt-rule bg-nt-paper p-0.5">
            <button
              type="button"
              onClick={() => void setUrlState({ pivot: 'staff' })}
              aria-pressed={urlState.pivot === 'staff'}
              className={cn(
                'rounded-nt-instrument px-3 py-1.5 text-xs font-semibold transition-colors',
                urlState.pivot === 'staff'
                  ? 'bg-nt-brand text-nt-on-brand'
                  : 'text-nt-ink-muted hover:text-nt-ink'
              )}
            >
              Điểm phục vụ x Ngày
            </button>
            <button
              type="button"
              onClick={() => void setUrlState({ pivot: 'service' })}
              aria-pressed={urlState.pivot === 'service'}
              className={cn(
                'rounded-nt-instrument px-3 py-1.5 text-xs font-semibold transition-colors',
                urlState.pivot === 'service'
                  ? 'bg-nt-brand text-nt-on-brand'
                  : 'text-nt-ink-muted hover:text-nt-ink'
              )}
            >
              Dịch vụ x Ngày
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-[36px] px-2.5"
              aria-label="Tuần trước"
              onClick={() => {
                const prevWeek = addIsoDays(mondayIso, -7);
                void setUrlState({ week: prevWeek === currentMondayIso ? null : prevWeek });
              }}
            >
              <ChevronLeft className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            </Button>
            <span className="font-tabular px-2 text-xs font-semibold text-nt-ink">
              {formatDayHeader(weekStart)} – {formatDayHeader(weekEnd)} ({weekStart.slice(0, 4)})
            </span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-[36px] px-2.5"
              aria-label="Tuần sau"
              onClick={() => {
                const nextWeek = addIsoDays(mondayIso, 7);
                void setUrlState({ week: nextWeek === currentMondayIso ? null : nextWeek });
              }}
            >
              <ChevronRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-[36px] text-xs"
              onClick={() => void setUrlState({ week: null })}
            >
              Hôm nay
            </Button>
          </div>
        </section>

        {shiftsQuery.isError && (
          <Alert variant="destructive">
            <AlertDescription>
              {shiftsQuery.error instanceof ScheduleApiError
                ? shiftsQuery.error.message
                : 'Không thể tải lịch ca làm việc. Vui lòng thử lại.'}
            </AlertDescription>
          </Alert>
        )}

        <section className="overflow-hidden rounded-nt-pane border border-nt-rule bg-nt-surface">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-nt-rule bg-nt-paper text-nt-ink-muted">
                  <th className="w-[210px] border-r border-nt-rule px-3 py-3 font-semibold">
                    {urlState.pivot === 'staff' ? 'Điểm phục vụ' : 'Dịch vụ'}
                  </th>
                  {weekDates.map((dateIso, index) => {
                    const isToday = dateIso === todayIso;
                    const isPast = dateIso < todayIso;
                    return (
                      <th
                        key={dateIso}
                        className={cn(
                          'border-r border-nt-rule px-2.5 py-2.5 text-center font-semibold last:border-r-0',
                          isToday && 'bg-nt-brand-wash/60 text-nt-brand',
                          isPast && 'opacity-70'
                        )}
                      >
                        <div>{WEEKDAY_SHORT_LABELS[index]}</div>
                        <div className="font-tabular text-[11px] font-normal">
                          {formatDayHeader(dateIso)}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-nt-rule">
                {shiftsQuery.isLoading ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-sm text-nt-ink-muted">
                      Đang tải lịch ca làm việc…
                    </td>
                  </tr>
                ) : matrixRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-sm text-nt-ink-muted">
                      Chưa có Điểm phục vụ hoặc dịch vụ hoạt động để hiển thị lịch.
                    </td>
                  </tr>
                ) : (
                  matrixRows.map((row) => (
                    <tr key={row.id} className="align-top">
                      <td className="border-r border-nt-rule bg-nt-paper/40 px-3 py-3">
                        <p className="font-semibold text-nt-ink">{row.title}</p>
                        {row.subtitle && (
                          <p className="mt-0.5 font-mono text-[11px] text-nt-ink-muted">
                            {row.subtitle}
                          </p>
                        )}
                        {row.inactive && (
                          <div className="mt-1.5">
                            <TenantStatusBadge status="INACTIVE" />
                          </div>
                        )}
                      </td>

                      {weekDates.map((dateIso) => {
                        const isPast = dateIso < todayIso;
                        const cellShifts = shifts.filter((shift) =>
                          urlState.pivot === 'staff'
                            ? shift.staffId === row.id && shift.workDate === dateIso
                            : shift.serviceId === row.id && shift.workDate === dateIso
                        );

                        return (
                          <td
                            key={dateIso}
                            className={cn(
                              'border-r border-nt-rule p-2 last:border-r-0',
                              isPast && 'bg-nt-well/40'
                            )}
                          >
                            <div className="space-y-1.5">
                              {cellShifts.map((shift) => {
                                const isCancelled = shift.status === 'CANCELLED';
                                const isReadOnly = isPast || isCancelled;
                                const hasBookedSlot =
                                  !isReadOnly && hasBookedSlotInShiftWindow(shift, allLoadedSlots);

                                return (
                                  <div
                                    key={shift.id}
                                    data-shift-status={shift.status}
                                    className={cn(
                                      'rounded-nt-control border p-2 transition-colors',
                                      isCancelled
                                        ? 'border-dashed border-nt-rule-strong bg-nt-well/60 text-nt-ink-muted opacity-65'
                                        : 'border-nt-brand-border bg-nt-brand-wash/50 text-nt-ink'
                                    )}
                                  >
                                    <div className="font-tabular font-semibold">
                                      {formatShortTime(shift.shiftStart)}–
                                      {formatShortTime(shift.shiftEnd)}
                                    </div>
                                    <div className="truncate text-[11px] text-nt-ink-muted">
                                      {urlState.pivot === 'staff'
                                        ? (shift.serviceName ?? 'Dịch vụ')
                                        : (shift.staffFullName ?? 'Điểm phục vụ')}
                                    </div>
                                    {isCancelled && (
                                      <p className="mt-0.5 text-[10px] font-medium text-nt-ink-subtle">
                                        Đã hủy
                                      </p>
                                    )}

                                    {!isReadOnly && (
                                      <div className="mt-1.5 flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => openEditShift(shift)}
                                          aria-label={`Chỉnh sửa giờ ca ${formatShortTime(shift.shiftStart)}`}
                                          className="inline-flex items-center gap-0.5 rounded-nt-instrument border border-nt-rule bg-nt-surface px-1.5 py-0.5 text-[11px] font-medium text-nt-ink hover:bg-nt-paper"
                                        >
                                          <Pencil
                                            className="h-3 w-3"
                                            strokeWidth={1.5}
                                            aria-hidden="true"
                                          />
                                          <span>Sửa</span>
                                        </button>

                                        <button
                                          type="button"
                                          disabled={hasBookedSlot}
                                          title={
                                            hasBookedSlot
                                              ? SHIFT_CANCEL_BOOKED_TOOLTIP
                                              : 'Hủy ca làm việc'
                                          }
                                          aria-label={`Hủy ca ${formatShortTime(shift.shiftStart)}`}
                                          onClick={() => {
                                            setCancelError(null);
                                            setCancelSys005Fallback(false);
                                            setCancellingShift(shift);
                                          }}
                                          className={cn(
                                            'inline-flex items-center gap-0.5 rounded-nt-instrument border px-1.5 py-0.5 text-[11px] font-medium',
                                            hasBookedSlot
                                              ? 'cursor-not-allowed border-nt-rule bg-nt-well text-nt-ink-subtle'
                                              : 'border-nt-crimson-border bg-nt-surface text-nt-crimson-ink hover:bg-nt-crimson-wash'
                                          )}
                                        >
                                          <XCircle
                                            className="h-3 w-3"
                                            strokeWidth={1.5}
                                            aria-hidden="true"
                                          />
                                          <span>Hủy ca</span>
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Recurring Shift Builder Drawer */}
      <SlideOverDrawer
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          setCreateError(null);
        }}
        title="Tạo ca làm việc"
        description="Chọn Điểm phục vụ đang hoạt động và dịch vụ được phân công. Hỗ trợ tạo đơn lẻ hoặc lặp lại theo ngày."
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setCreateOpen(false);
                setCreateError(null);
              }}
            >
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
              className="h-11 w-full rounded-nt-control border border-nt-rule bg-nt-surface px-3 text-sm text-nt-ink focus:border-nt-brand focus:outline-none"
            >
              <option value="">Chọn Điểm phục vụ đang hoạt động</option>
              {activeSpecialists.map((staff) => (
                <option key={staff.id} value={staff.id}>
                  {staff.fullName} ({staff.staffCode})
                </option>
              ))}
            </select>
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
              className="h-11 w-full rounded-nt-control border border-nt-rule bg-nt-surface px-3 text-sm text-nt-ink focus:border-nt-brand focus:outline-none disabled:bg-nt-well"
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
              <p className="text-xs text-nt-amber-ink">
                Điểm phục vụ này chưa có dịch vụ đang hoạt động. Vui lòng phân công dịch vụ trước
                khi xếp ca.
              </p>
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
              Thời lượng ca làm việc phải đạt tối thiểu {selectedServiceRecord.standardDuration}{' '}
              phút theo thời lượng chuẩn của dịch vụ.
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
                          ? 'cursor-not-allowed border-nt-rule bg-nt-well text-nt-ink-subtle'
                          : selected
                            ? 'border-nt-brand bg-nt-brand text-nt-on-brand'
                            : 'border-nt-rule bg-nt-surface text-nt-ink hover:bg-nt-paper'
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

      {/* Edit Shift Drawer */}
      <SlideOverDrawer
        open={editingShift !== null}
        onClose={() => {
          setEditingShift(null);
          setEditError(null);
          setEditConflictCode(null);
        }}
        title="Chỉnh sửa giờ ca làm việc"
        description={
          editingShift
            ? `${editingShift.staffFullName ?? 'Điểm phục vụ'} · ${editingShift.serviceName ?? ''} (${editingShift.workDate})`
            : ''
        }
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setEditingShift(null);
                setEditError(null);
                setEditConflictCode(null);
              }}
            >
              {editConflictCode === 'CAL_018' ? 'Giữ nguyên ca' : 'Hủy'}
            </Button>
            <Button type="submit" form="edit-shift-form" disabled={editShiftMutation.isPending}>
              {editShiftMutation.isPending ? 'Đang lưu…' : 'Lưu giờ mới'}
            </Button>
          </>
        }
      >
        <form
          id="edit-shift-form"
          className="space-y-4"
          noValidate
          onSubmit={editForm.handleSubmit((values) => {
            if (!editingShift) {
              return;
            }
            setEditError(null);
            setEditConflictCode(null);
            editShiftMutation.mutate({ shiftId: editingShift.id, values });
          })}
        >
          {editError && (
            <Alert variant="destructive">
              <AlertDescription>{editError}</AlertDescription>
            </Alert>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="edit-shift-start">Giờ bắt đầu</Label>
              <Input id="edit-shift-start" type="time" {...editForm.register('shiftStart')} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-shift-end">Giờ kết thúc</Label>
              <Input id="edit-shift-end" type="time" {...editForm.register('shiftEnd')} />
            </div>
          </div>
          {editForm.formState.errors.shiftEnd && (
            <p className="text-xs text-nt-crimson-ink">
              {editForm.formState.errors.shiftEnd.message}
            </p>
          )}
        </form>
      </SlideOverDrawer>

      {/* Cancel Shift Confirmation Dialog (with 500 SYS_005 fallback action) */}
      <ConfirmDialog
        open={cancellingShift !== null}
        onCancel={() => {
          setCancellingShift(null);
          setCancelError(null);
          setCancelSys005Fallback(false);
        }}
        onConfirm={() => {
          if (!cancellingShift) {
            return;
          }
          if (cancelSys005Fallback) {
            const target = cancellingShift;
            setCancellingShift(null);
            setCancelError(null);
            setCancelSys005Fallback(false);
            openEditShift(target);
            return;
          }
          setCancelError(null);
          cancelShiftMutation.mutate(cancellingShift.id);
        }}
        title="Xác nhận hủy ca làm việc"
        description={
          cancellingShift
            ? `Ca làm việc ${formatShortTime(cancellingShift.shiftStart)}–${formatShortTime(cancellingShift.shiftEnd)} ngày ${cancellingShift.workDate} sẽ được chuyển sang trạng thái đã hủy.`
            : ''
        }
        confirmLabel={cancelSys005Fallback ? 'Chỉnh sửa giờ' : 'Xác nhận hủy ca'}
        variant={cancelSys005Fallback ? 'warning' : 'destructive'}
        isPending={cancelShiftMutation.isPending}
        errorMessage={cancelError}
      />

      {/* Slot Inspector Drawer (Kiểm tra khung giờ) */}
      <SlideOverDrawer
        open={slotsDrawerOpen}
        onClose={() => setSlotsDrawerOpen(false)}
        title="Kiểm tra khung giờ"
        description="Xem sức chứa, số lượng đã đặt và chỗ trống của từng khung giờ theo dịch vụ và ngày."
      >
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="inspect-service">Dịch vụ</Label>
              <select
                id="inspect-service"
                value={inspectServiceId}
                onChange={(event) => setInspectServiceId(event.target.value)}
                className="h-11 w-full rounded-nt-control border border-nt-rule bg-nt-surface px-3 text-sm text-nt-ink focus:border-nt-brand focus:outline-none"
              >
                <option value="">Chọn dịch vụ</option>
                {allServices.map((service) => (
                  <option key={service.id} value={service.id}>
                    {service.serviceName}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="inspect-date">Ngày</Label>
              <Input
                id="inspect-date"
                type="date"
                value={inspectDate}
                onChange={(event) => setInspectDate(event.target.value)}
              />
            </div>
          </div>

          {inspectSlotsQuery.isLoading ? (
            <p className="text-sm text-nt-ink-muted">Đang tải danh sách khung giờ…</p>
          ) : !inspectServiceId ? (
            <p className="text-sm text-nt-ink-muted">Chọn dịch vụ và ngày để xem khung giờ.</p>
          ) : (inspectSlotsQuery.data ?? []).length === 0 ? (
            <p className="text-sm text-nt-ink-muted">
              Không có khung giờ nào được tạo cho ngày đã chọn.
            </p>
          ) : (
            <div className="space-y-2">
              {(inspectSlotsQuery.data ?? []).map((slot) => (
                <div
                  key={slot.id}
                  className="flex items-center justify-between rounded-nt-control border border-nt-rule bg-nt-paper px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2 font-tabular font-semibold text-nt-ink">
                    <CalendarClock className="h-3.5 w-3.5 text-nt-brand" strokeWidth={1.5} />
                    <span>
                      {formatShortTime(slot.slotStart)} – {formatShortTime(slot.slotEnd)}
                    </span>
                  </div>
                  <div className="font-tabular text-nt-ink-muted">
                    Đã đặt <strong className="text-nt-ink">{slot.bookedCount}</strong> /{' '}
                    {slot.capacityPerSlot} · Còn trống{' '}
                    <strong className="text-nt-brand">{slot.availableCount}</strong>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </SlideOverDrawer>

      {/* Booking Policy Drawer (Chính sách đặt hẹn) */}
      <SlideOverDrawer
        open={policyDrawerOpen}
        onClose={() => setPolicyDrawerOpen(false)}
        title="Chính sách đặt hẹn"
        description={
          formattedPolicyUpdatedAt
            ? `Cập nhật gần nhất: ${formattedPolicyUpdatedAt}`
            : 'Thiết lập quy tắc đặt hẹn trước, thời hạn hủy và lựa chọn Điểm phục vụ.'
        }
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setPolicyDrawerOpen(false)}>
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
              className="h-11 w-full rounded-nt-control border border-nt-rule bg-nt-surface px-3 text-sm text-nt-ink focus:border-nt-brand focus:outline-none"
            >
              <option value="NONE">Không hiển thị lựa chọn Điểm phục vụ</option>
              <option value="OPTIONAL">Cho phép khách tùy chọn Điểm phục vụ</option>
            </select>
          </div>
        </form>
      </SlideOverDrawer>
    </main>
  );
}
