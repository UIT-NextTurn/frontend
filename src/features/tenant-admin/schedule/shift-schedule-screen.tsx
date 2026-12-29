'use client';

import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Clock, Pencil, Plus, Settings2, CircleX } from 'lucide-react';
import Link from 'next/link';
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs';
import { useEffect, useMemo, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  DataTable,
  DataTableCaption,
  DataTableHead,
  DataTableRowHead,
} from '@/components/ui/data-table';
import { QueryErrorBanner } from '@/components/ui/query-error-banner';
import { ScrollableRegion } from '@/components/ui/scrollable-region';
import { TableSkeleton } from '@/components/ui/skeleton';
import { TenantStatusBadge } from '@/features/tenant-admin/components/tenant-status-badge';
import { BookingPolicyDrawer } from '@/features/tenant-admin/schedule/booking-policy-drawer';
import { CancelShiftDialog } from '@/features/tenant-admin/schedule/cancel-shift-dialog';
import { CreateShiftDrawer } from '@/features/tenant-admin/schedule/create-shift-drawer';
import { EditShiftDrawer } from '@/features/tenant-admin/schedule/edit-shift-drawer';
import {
  addIsoDays,
  formatShortTime,
  getMondayIso,
  getTenantTodayIso,
  getWeekDates,
  type ShiftItem,
} from '@/features/tenant-admin/schedule/schedule.schema';
import { SlotInspectorDrawer } from '@/features/tenant-admin/schedule/slot-inspector-drawer';
import { useHorizontalWheelScroll } from '@/features/tenant-admin/schedule/use-horizontal-wheel-scroll';
import type { ServiceItem } from '@/features/tenant-admin/services/service-catalog.schema';
import type { StaffItem } from '@/features/tenant-admin/staff/staff-directory.schema';
import {
  parseTenantAdminResponse,
  TenantAdminApiError,
} from '@/features/tenant-admin/tenant-admin-api';
import { tenantAdminQueryKeys } from '@/features/tenant-admin/tenant-admin-query-keys';
import type { PaginatedResult } from '@/lib/bff/pagination';
import { cn } from '@/lib/utils';

const PIVOT_MODES = ['staff', 'service'] as const;
const WEEKDAY_SHORT_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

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
  initialTodayIso?: string;
}

/**
 * Pivotable Shift Schedule matrix, recurring shift builder, slot inspector, and
 * booking policy workspace at `/<tenantSlug>/tenant/schedule`.
 */
export function ShiftScheduleScreen({ tenantSlug, initialTodayIso }: ShiftScheduleScreenProps) {
  const todayIso = useMemo(() => initialTodayIso ?? getTenantTodayIso(), [initialTodayIso]);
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
      return parseTenantAdminResponse<ShiftItem[]>(
        response,
        'Không thể tải lịch ca làm việc. Vui lòng thử lại.'
      );
    },
  });

  const servicePointsQuery = useQuery({
    queryKey: tenantAdminQueryKeys.servicePointsForSchedule(tenantSlug),
    queryFn: async () => {
      const response = await fetch('/api/tenant/staff?role=SERVICE_POINT&size=100&page=1', {
        cache: 'no-store',
      });
      return parseTenantAdminResponse<PaginatedResult<StaffItem>>(
        response,
        'Không thể tải danh sách Điểm phục vụ. Vui lòng thử lại.'
      );
    },
  });

  const servicesQuery = useQuery({
    queryKey: tenantAdminQueryKeys.servicesForSchedule(tenantSlug),
    queryFn: async () => {
      const response = await fetch('/api/tenant/services?size=100&page=1', {
        cache: 'no-store',
      });
      return parseTenantAdminResponse<PaginatedResult<ServiceItem>>(
        response,
        'Không thể tải danh sách dịch vụ. Vui lòng thử lại.'
      );
    },
  });

  const shifts = useMemo(() => shiftsQuery.data ?? [], [shiftsQuery.data]);
  const allServicePoints = useMemo(
    () => servicePointsQuery.data?.items ?? [],
    [servicePointsQuery.data]
  );
  const activeServicePoints = useMemo(
    () => allServicePoints.filter((staff) => staff.status === 'ACTIVE'),
    [allServicePoints]
  );
  const allServices = useMemo(() => servicesQuery.data?.items ?? [], [servicesQuery.data]);
  const activeServices = useMemo(
    () => allServices.filter((service) => service.status === 'ACTIVE'),
    [allServices]
  );
  const tenantBasePath = `/${encodeURIComponent(tenantSlug)}/tenant`;
  const hasPrerequisiteError = servicesQuery.isError || servicePointsQuery.isError;
  const missingActiveServices =
    !servicesQuery.isLoading && !servicesQuery.isError && activeServices.length === 0;
  const missingActiveServicePoints =
    !servicePointsQuery.isLoading &&
    !servicePointsQuery.isError &&
    activeServicePoints.length === 0;
  const isMatrixLoading =
    shiftsQuery.isLoading || servicePointsQuery.isLoading || servicesQuery.isLoading;

  // Build matrix rows: active records + inactive records that still have shifts in this week.
  const matrixRows = useMemo(() => {
    if (urlState.pivot === 'staff') {
      const staffIdsWithShifts = new Set(shifts.map((shift) => shift.staffId));
      const rows = allServicePoints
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
  }, [urlState.pivot, shifts, allServicePoints, allServices]);

  const [createDraft, setCreateDraft] = useState<{
    workDate: string;
    staffId?: string;
    serviceId?: string;
  } | null>(null);
  const [editingShift, setEditingShift] = useState<ShiftItem | null>(null);
  const [cancellingShift, setCancellingShift] = useState<ShiftItem | null>(null);
  const [slotsDrawerOpen, setSlotsDrawerOpen] = useState(false);
  const [policyDrawerOpen, setPolicyDrawerOpen] = useState(false);
  const calendarScrollRef = useRef<HTMLDivElement>(null);
  const headerCreateWorkDate = mondayIso > todayIso ? mondayIso : todayIso;

  useHorizontalWheelScroll(calendarScrollRef);

  return (
    <div
      data-mode="operational"
      className="min-w-0 flex-1 bg-nt-paper px-4 py-6 text-nt-ink sm:px-6"
    >
      <div className="mx-auto w-full max-w-[1320px] space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-nt-rule pb-4">
          <div className="space-y-1">
            <h1 className="text-xl font-semibold tracking-tight text-nt-ink">Lịch ca làm việc</h1>
            <p className="text-sm text-nt-ink-muted">
              Phân bổ ca làm việc theo Điểm phục vụ hoặc dịch vụ, kiểm tra khung giờ và thiết lập
              chính sách đặt hẹn.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="secondary" onClick={() => setSlotsDrawerOpen(true)}>
              <Clock className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span>Kiểm tra khung giờ</span>
            </Button>
            <Button type="button" variant="secondary" onClick={() => setPolicyDrawerOpen(true)}>
              <Settings2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span>Chính sách đặt hẹn</span>
            </Button>
            <Button
              type="button"
              onClick={() => setCreateDraft({ workDate: headerCreateWorkDate })}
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
            <Button
              type="button"
              variant={urlState.pivot === 'staff' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => void setUrlState({ pivot: 'staff' })}
              aria-pressed={urlState.pivot === 'staff'}
              className={cn(
                'rounded-nt-instrument px-3 text-xs',
                urlState.pivot !== 'staff' && 'text-nt-ink-muted hover:text-nt-ink'
              )}
            >
              Điểm phục vụ x Ngày
            </Button>
            <Button
              type="button"
              variant={urlState.pivot === 'service' ? 'default' : 'ghost'}
              size="sm"
              onClick={() => void setUrlState({ pivot: 'service' })}
              aria-pressed={urlState.pivot === 'service'}
              className={cn(
                'rounded-nt-instrument px-3 text-xs',
                urlState.pivot !== 'service' && 'text-nt-ink-muted hover:text-nt-ink'
              )}
            >
              Dịch vụ x Ngày
            </Button>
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
          <QueryErrorBanner
            message={
              shiftsQuery.error instanceof TenantAdminApiError
                ? shiftsQuery.error.message
                : 'Không thể tải lịch ca làm việc. Vui lòng thử lại.'
            }
            onRetry={() => void shiftsQuery.refetch()}
            isRetrying={shiftsQuery.isFetching}
          />
        )}

        {servicePointsQuery.isError && (
          <QueryErrorBanner
            data-testid="schedule-service-points-error"
            message={
              servicePointsQuery.error instanceof TenantAdminApiError
                ? servicePointsQuery.error.message
                : 'Không thể tải danh sách Điểm phục vụ. Vui lòng thử lại.'
            }
            onRetry={() => void servicePointsQuery.refetch()}
            isRetrying={servicePointsQuery.isFetching}
          />
        )}

        {servicesQuery.isError && (
          <QueryErrorBanner
            data-testid="schedule-services-error"
            message={
              servicesQuery.error instanceof TenantAdminApiError
                ? servicesQuery.error.message
                : 'Không thể tải danh sách dịch vụ. Vui lòng thử lại.'
            }
            onRetry={() => void servicesQuery.refetch()}
            isRetrying={servicesQuery.isFetching}
          />
        )}

        <section className="overflow-hidden rounded-nt-pane border border-nt-rule bg-nt-surface focus-within:overflow-visible">
          <ScrollableRegion
            ref={calendarScrollRef}
            data-testid="schedule-calendar-scroll"
            aria-label={`Bảng lịch ca làm việc theo ${urlState.pivot === 'staff' ? 'Điểm phục vụ' : 'dịch vụ'} tuần ${formatDayHeader(weekStart)} – ${formatDayHeader(weekEnd)}`}
            stickyStartOffset={218}
            className="rounded-nt-pane overscroll-x-contain"
          >
            <DataTable className="min-w-[1050px] table-fixed border-separate border-spacing-0 text-xs">
              <DataTableCaption>
                {`Lịch ca làm việc theo ${urlState.pivot === 'staff' ? 'Điểm phục vụ' : 'dịch vụ'} tuần ${formatDayHeader(weekStart)} – ${formatDayHeader(weekEnd)}`}
              </DataTableCaption>
              <thead>
                <tr className="bg-nt-paper text-nt-ink-muted">
                  <DataTableHead className="w-[190px] border-b border-r border-nt-rule bg-nt-paper px-3 py-3 font-semibold sm:sticky sm:left-0 sm:z-10 sm:w-[210px]">
                    {urlState.pivot === 'staff' ? 'Điểm phục vụ' : 'Dịch vụ'}
                  </DataTableHead>
                  {weekDates.map((dateIso, index) => {
                    const isToday = dateIso === todayIso;
                    const isPast = dateIso < todayIso;
                    return (
                      <DataTableHead
                        key={dateIso}
                        className={cn(
                          'border-b border-r border-nt-rule px-2.5 py-2.5 text-center font-semibold last:border-r-0',
                          isToday && 'bg-nt-brand-wash/60 text-nt-brand',
                          isPast && 'bg-nt-well text-nt-ink'
                        )}
                      >
                        <div>{WEEKDAY_SHORT_LABELS[index]}</div>
                        <div className="font-tabular text-[11px] font-normal">
                          {formatDayHeader(dateIso)}
                        </div>
                      </DataTableHead>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="[&_tr:last-child>td]:border-b-0 [&_tr:last-child>th]:border-b-0">
                {isMatrixLoading ? (
                  <tr>
                    <td colSpan={8} className="p-0">
                      <TableSkeleton
                        rows={4}
                        columns={8}
                        showHeader={false}
                        surface="bare"
                        label="Đang tải lịch ca làm việc…"
                      />
                    </td>
                  </tr>
                ) : matrixRows.length === 0 ? (
                  hasPrerequisiteError ? null : (
                    <tr>
                      <td colSpan={8} className="px-4 py-10 text-center">
                        <div className="mx-auto flex max-w-lg flex-col items-center gap-3">
                          <p className="text-sm font-medium text-nt-ink">
                            {missingActiveServices && missingActiveServicePoints
                              ? 'Chưa có dịch vụ và Điểm phục vụ đang hoạt động để hiển thị lịch.'
                              : missingActiveServices
                                ? 'Chưa có dịch vụ đang hoạt động để hiển thị lịch.'
                                : missingActiveServicePoints
                                  ? 'Chưa có Điểm phục vụ đang hoạt động để hiển thị lịch.'
                                  : 'Chưa có Điểm phục vụ hoặc dịch vụ hoạt động để hiển thị lịch.'}
                          </p>
                          <p className="text-xs text-nt-ink-muted">
                            Hãy thiết lập các tài nguyên tiền đề đang hoạt động trước khi xếp ca làm
                            việc.
                          </p>
                          {(missingActiveServices || missingActiveServicePoints) && (
                            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                              {missingActiveServices && (
                                <Button
                                  asChild
                                  size="sm"
                                  variant="default"
                                  className="min-h-[38px]"
                                >
                                  <Link href={`${tenantBasePath}/services`}>Tạo dịch vụ</Link>
                                </Button>
                              )}
                              {missingActiveServicePoints && (
                                <Button
                                  asChild
                                  size="sm"
                                  variant={missingActiveServices ? 'secondary' : 'default'}
                                  className="min-h-[38px]"
                                >
                                  <Link href={`${tenantBasePath}/staff`}>Tạo Điểm phục vụ</Link>
                                </Button>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                ) : (
                  matrixRows.map((row) => (
                    <tr key={row.id} className="align-top">
                      <DataTableRowHead className="border-b border-r border-nt-rule bg-nt-surface px-3 py-3 sm:sticky sm:left-0 sm:z-10">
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
                      </DataTableRowHead>

                      {weekDates.map((dateIso) => {
                        const isPast = dateIso < todayIso;
                        const canQuickAdd = !row.inactive && !isPast;
                        const isActiveCreateCell =
                          createDraft !== null &&
                          createDraft.workDate === dateIso &&
                          (urlState.pivot === 'staff'
                            ? createDraft.staffId === row.id
                            : createDraft.serviceId === row.id);
                        const cellShifts = shifts.filter((shift) =>
                          urlState.pivot === 'staff'
                            ? shift.staffId === row.id && shift.workDate === dateIso
                            : shift.serviceId === row.id && shift.workDate === dateIso
                        );

                        return (
                          <td
                            key={dateIso}
                            className={cn(
                              'border-b border-r border-nt-rule p-2 last:border-r-0',
                              isPast && 'bg-nt-well/70',
                              isActiveCreateCell &&
                                'bg-nt-brand-wash/40 ring-2 ring-inset ring-nt-brand'
                            )}
                          >
                            <div className="space-y-1.5">
                              {cellShifts.map((shift) => {
                                const isCancelled = shift.status === 'CANCELLED';
                                const isCompleted = shift.status === 'COMPLETED';
                                const isReadOnly = isPast || shift.status !== 'SCHEDULED';

                                return (
                                  <div
                                    key={shift.id}
                                    data-shift-status={shift.status}
                                    className={cn(
                                      'rounded-nt-control border p-2 transition-colors',
                                      isCancelled
                                        ? 'border-dashed border-nt-rule-strong bg-nt-well text-nt-ink-muted'
                                        : isCompleted
                                          ? 'border-nt-rule bg-nt-well/70 text-nt-ink-muted'
                                          : 'border-nt-brand-border bg-nt-brand-wash/50 text-nt-ink'
                                    )}
                                  >
                                    <div
                                      className={cn(
                                        'font-tabular whitespace-nowrap font-semibold',
                                        isCancelled && 'line-through'
                                      )}
                                    >
                                      {formatShortTime(shift.shiftStart)}–
                                      {formatShortTime(shift.shiftEnd)}
                                    </div>
                                    <div className="truncate text-[11px] text-nt-ink-muted">
                                      {urlState.pivot === 'staff'
                                        ? (shift.serviceName ?? 'Dịch vụ')
                                        : (shift.staffFullName ?? 'Điểm phục vụ')}
                                    </div>
                                    {isCancelled && (
                                      <p className="mt-0.5 text-[10px] font-medium text-nt-ink-muted">
                                        Đã hủy
                                      </p>
                                    )}
                                    {isCompleted && (
                                      <p className="mt-0.5 text-[10px] font-medium text-nt-ink-muted">
                                        Hoàn thành
                                      </p>
                                    )}

                                    {!isReadOnly && (
                                      <div className="mt-1.5 flex flex-wrap items-center gap-1">
                                        <Button
                                          type="button"
                                          variant="outline"
                                          size="sm"
                                          onClick={() => setEditingShift(shift)}
                                          aria-label={`Chỉnh sửa giờ ca ${formatShortTime(shift.shiftStart)}`}
                                          className="gap-1 rounded-nt-instrument border-nt-rule-strong bg-nt-surface px-2 text-xs font-medium text-nt-ink hover:bg-nt-paper"
                                        >
                                          <Pencil
                                            className="h-3 w-3"
                                            strokeWidth={1.5}
                                            aria-hidden="true"
                                          />
                                          <span>Sửa</span>
                                        </Button>

                                        <Button
                                          type="button"
                                          variant="outline"
                                          size="sm"
                                          title="Hủy ca làm việc"
                                          aria-label={`Hủy ca ${formatShortTime(shift.shiftStart)}`}
                                          onClick={() => setCancellingShift(shift)}
                                          className="gap-1 rounded-nt-instrument border-nt-crimson-ink bg-nt-surface px-2 text-xs font-medium text-nt-crimson-ink hover:bg-nt-crimson-wash"
                                        >
                                          <CircleX
                                            className="h-3 w-3"
                                            strokeWidth={1.5}
                                            aria-hidden="true"
                                          />
                                          <span>Hủy ca</span>
                                        </Button>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}

                              {canQuickAdd && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  aria-label={`Thêm ca cho ${row.title} ngày ${formatDayHeader(dateIso)}`}
                                  onClick={() =>
                                    setCreateDraft(
                                      urlState.pivot === 'staff'
                                        ? { workDate: dateIso, staffId: row.id }
                                        : { workDate: dateIso, serviceId: row.id }
                                    )
                                  }
                                  className="w-full border-dashed border-nt-rule-strong bg-transparent px-2 text-xs font-medium text-nt-ink-muted hover:border-nt-brand hover:bg-nt-brand-wash/35 hover:text-nt-brand"
                                >
                                  + Thêm ca
                                </Button>
                              )}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </DataTable>
          </ScrollableRegion>
        </section>
      </div>

      {createDraft && (
        <CreateShiftDrawer
          tenantSlug={tenantSlug}
          open
          todayIso={todayIso}
          activeServicePoints={activeServicePoints}
          initialWorkDate={createDraft.workDate}
          initialStaffId={createDraft.staffId}
          initialServiceId={createDraft.serviceId}
          onActiveDateChange={(nextWorkDate) =>
            setCreateDraft((prev) => (prev ? { ...prev, workDate: nextWorkDate } : prev))
          }
          onClose={() => setCreateDraft(null)}
        />
      )}

      {editingShift && (
        <EditShiftDrawer
          key={editingShift.id}
          tenantSlug={tenantSlug}
          shift={editingShift}
          onClose={() => setEditingShift(null)}
        />
      )}

      {cancellingShift && (
        <CancelShiftDialog
          key={cancellingShift.id}
          tenantSlug={tenantSlug}
          shift={cancellingShift}
          onClose={() => setCancellingShift(null)}
          onFallbackToEdit={(shift) => setEditingShift(shift)}
        />
      )}

      {slotsDrawerOpen && (
        <SlotInspectorDrawer
          tenantSlug={tenantSlug}
          open
          todayIso={todayIso}
          allServices={allServices}
          onClose={() => setSlotsDrawerOpen(false)}
        />
      )}

      {policyDrawerOpen && (
        <BookingPolicyDrawer
          tenantSlug={tenantSlug}
          open
          onClose={() => setPolicyDrawerOpen(false)}
        />
      )}
    </div>
  );
}
