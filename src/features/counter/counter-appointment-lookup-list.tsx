'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarCheck, RefreshCw } from 'lucide-react';
import { parseAsString, useQueryState } from 'nuqs';
import { useEffect, useMemo, useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { CardListSkeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip } from '@/components/ui/tooltip';
import type { TimeSlot } from '@/features/booking/booking.schema';
import { toUtcWorkDate } from '@/lib/bff/server-clock';
import { cn } from '@/lib/utils';

import {
  cancelCounterAppointment,
  fetchCounterRescheduleSlots,
  rescheduleCounterAppointment,
} from './counter-intake-api';
import {
  COUNTER_APPOINTMENT_STATUSES,
  COUNTER_APPOINTMENT_STATUS_LABELS,
  type CounterReceptionPoint,
} from './counter-intake.schema';
import {
  filterCounterAppointments,
  filterTodayCounterAppointments,
  normalizeAppointmentStatusFilter,
  resolveAppointmentCheckInBlockReason,
} from './counter-intake-view';
import { resolveCounterErrorMessage } from './counter-queue-view';
import type { CounterAppointment } from './counter-snapshot.schema';

export const counterAppointmentLookupQueryKeys = {
  allRescheduleSlots: (tenantSlug: string) =>
    ['counter', 'appointments', 'reschedule-slots', tenantSlug] as const,
  rescheduleSlots: (tenantSlug: string, serviceId: string, workDate: string) =>
    ['counter', 'appointments', 'reschedule-slots', tenantSlug, serviceId, workDate] as const,
};

const EMPTY_SLOTS: TimeSlot[] = [];

interface RowActionState {
  appointmentId: string;
  kind: 'cancel' | 'reschedule';
}

interface RowFeedbackState {
  appointmentId: string;
  kind: 'success' | 'error';
  message: string;
}

const MANAGE_APPOINTMENT_BLOCK_REASON =
  'Chỉ lịch hẹn đã xác nhận mới có thể hủy hoặc đổi khung giờ.';

export interface CounterAppointmentLookupListProps {
  tenantSlug: string;
  appointments: CounterAppointment[];
  isLoadingAppointments: boolean;
  appointmentsError: string | null;
  selectedPoint: CounterReceptionPoint | null;
  isSubmittingAppointment: boolean;
  onRefreshAppointments: () => void;
  onRowCheckIn: (appointment: CounterAppointment) => void;
  onAppointmentUpdated: (appointment: CounterAppointment) => void;
}

/**
 * Today's facility Appointment lookup with URL-synced search and status
 * filters plus staff-privilege cancel and reschedule bypass.
 */
export function CounterAppointmentLookupList({
  tenantSlug,
  appointments,
  isLoadingAppointments,
  appointmentsError,
  selectedPoint,
  isSubmittingAppointment,
  onRefreshAppointments,
  onRowCheckIn,
  onAppointmentUpdated,
}: CounterAppointmentLookupListProps) {
  const [urlQuery, setUrlQuery] = useQueryState(
    'q',
    parseAsString.withOptions({ history: 'replace', shallow: true })
  );
  const [urlStatus, setUrlStatus] = useQueryState(
    'status',
    parseAsString.withOptions({ history: 'replace', shallow: true })
  );

  const queryClient = useQueryClient();
  const [activeRowAction, setActiveRowAction] = useState<RowActionState | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);
  const [rowFeedback, setRowFeedback] = useState<RowFeedbackState | null>(null);
  const [selectedSlotId, setSelectedSlotId] = useState('');
  const [rescheduleValidationError, setRescheduleValidationError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      void queryClient.cancelQueries({
        queryKey: counterAppointmentLookupQueryKeys.allRescheduleSlots(tenantSlug),
      });
    };
  }, [queryClient, tenantSlug]);

  const activeRescheduleAppointment = useMemo(() => {
    if (activeRowAction?.kind !== 'reschedule') {
      return null;
    }
    return appointments.find((item) => item.id === activeRowAction.appointmentId) ?? null;
  }, [activeRowAction, appointments]);

  const rescheduleServiceId = activeRescheduleAppointment?.serviceId?.trim() ?? '';
  const rescheduleWorkDate = activeRescheduleAppointment?.workDate?.trim() ?? '';
  const canFetchRescheduleSlots = Boolean(
    activeRescheduleAppointment && rescheduleServiceId && rescheduleWorkDate
  );

  const rescheduleSlotsQuery = useQuery<TimeSlot[], Error>({
    queryKey: counterAppointmentLookupQueryKeys.rescheduleSlots(
      tenantSlug,
      rescheduleServiceId,
      rescheduleWorkDate
    ),
    queryFn: ({ signal }) =>
      fetchCounterRescheduleSlots(tenantSlug, rescheduleServiceId, rescheduleWorkDate, signal),
    enabled: canFetchRescheduleSlots,
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });

  const rescheduleSlots = canFetchRescheduleSlots
    ? (rescheduleSlotsQuery.data ?? EMPTY_SLOTS)
    : EMPTY_SLOTS;
  const slotsLoading = canFetchRescheduleSlots && rescheduleSlotsQuery.isFetching;
  const slotsError =
    rescheduleValidationError ??
    (canFetchRescheduleSlots && rescheduleSlotsQuery.error
      ? resolveCounterErrorMessage(
          rescheduleSlotsQuery.error,
          'Không thể tải khung giờ trống. Vui lòng thử lại.'
        )
      : null);

  const todayWorkDate = toUtcWorkDate();
  const appointmentQuery = urlQuery ?? '';
  const statusFilter = normalizeAppointmentStatusFilter(urlStatus);
  const todayAppointments = useMemo(
    () => filterTodayCounterAppointments(appointments, todayWorkDate),
    [appointments, todayWorkDate]
  );
  const visibleAppointments = useMemo(
    () =>
      filterCounterAppointments(todayAppointments, {
        query: appointmentQuery,
        status: statusFilter,
      }),
    [todayAppointments, appointmentQuery, statusFilter]
  );

  const closeRowAction = () => {
    void queryClient.cancelQueries({
      queryKey: counterAppointmentLookupQueryKeys.allRescheduleSlots(tenantSlug),
    });
    setRescheduleValidationError(null);
    setActiveRowAction(null);
  };

  const openCancel = (appointment: CounterAppointment) => {
    void queryClient.cancelQueries({
      queryKey: counterAppointmentLookupQueryKeys.allRescheduleSlots(tenantSlug),
    });
    setRescheduleValidationError(null);
    setActiveRowAction({ appointmentId: appointment.id, kind: 'cancel' });
    setCancelReason('');
    setRowFeedback(null);
  };

  const openReschedule = (appointment: CounterAppointment) => {
    const serviceId = appointment.serviceId?.trim() ?? '';
    const workDate = appointment.workDate?.trim() ?? '';
    const sameQueryKey =
      canFetchRescheduleSlots &&
      serviceId === rescheduleServiceId &&
      workDate === rescheduleWorkDate;

    void queryClient.cancelQueries({
      queryKey: counterAppointmentLookupQueryKeys.allRescheduleSlots(tenantSlug),
    });

    setActiveRowAction({ appointmentId: appointment.id, kind: 'reschedule' });
    setSelectedSlotId('');
    setRowFeedback(null);
    if (!serviceId || !workDate) {
      setRescheduleValidationError(
        'Lịch hẹn thiếu thông tin dịch vụ hoặc ngày để tìm khung giờ mới.'
      );
      return;
    }
    setRescheduleValidationError(null);
    if (sameQueryKey) {
      void rescheduleSlotsQuery.refetch({ cancelRefetch: true });
    }
  };

  const handleCancelAppointment = async (appointment: CounterAppointment) => {
    setRowBusyId(appointment.id);
    setRowFeedback(null);
    try {
      const updated = await cancelCounterAppointment(appointment.id, {
        cancellationReason: cancelReason,
      });
      onAppointmentUpdated(updated);
      closeRowAction();
      setCancelReason('');
      setRowFeedback({
        appointmentId: appointment.id,
        kind: 'success',
        message: `Đã hủy lịch hẹn ${appointment.appointmentCode}.`,
      });
    } catch (caught) {
      setRowFeedback({
        appointmentId: appointment.id,
        kind: 'error',
        message: resolveCounterErrorMessage(caught, 'Không thể hủy lịch hẹn. Vui lòng thử lại.'),
      });
    } finally {
      setRowBusyId(null);
    }
  };

  const handleRescheduleAppointment = async (appointment: CounterAppointment) => {
    if (!selectedSlotId) {
      setRescheduleValidationError('Vui lòng chọn khung giờ mới.');
      return;
    }
    setRescheduleValidationError(null);
    setRowBusyId(appointment.id);
    setRowFeedback(null);
    try {
      const updated = await rescheduleCounterAppointment(appointment.id, {
        newSlotId: selectedSlotId,
      });
      onAppointmentUpdated(updated);
      closeRowAction();
      setSelectedSlotId('');
      setRowFeedback({
        appointmentId: appointment.id,
        kind: 'success',
        message: `Đã đổi khung giờ lịch hẹn ${appointment.appointmentCode}.`,
      });
    } catch (caught) {
      setRowFeedback({
        appointmentId: appointment.id,
        kind: 'error',
        message: resolveCounterErrorMessage(
          caught,
          'Không thể đổi khung giờ lịch hẹn. Vui lòng thử lại.'
        ),
      });
    } finally {
      setRowBusyId(null);
    }
  };

  const renderDateRange = (slot: TimeSlot) => `${slot.slotStart} - ${slot.slotEnd}`;

  return (
    <section
      aria-labelledby="appointment-lookup-heading"
      className="space-y-3 rounded-nt-pane border border-nt-rule bg-nt-surface p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="appointment-lookup-heading" className="text-sm font-semibold text-nt-ink">
            Lịch hẹn hôm nay
          </h2>
          <p className="text-xs text-nt-ink-muted">
            Nhân viên quầy được bỏ qua thời hạn hủy hoặc đổi khung giờ của khách.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRefreshAppointments}
          disabled={isLoadingAppointments}
          className="gap-1.5 bg-nt-surface text-xs"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Tải lại lịch hẹn</span>
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="min-w-[200px] flex-1 space-y-1">
          <label htmlFor="appointment-search" className="block text-xs font-semibold text-nt-ink">
            Tìm theo mã lịch hẹn, tên, số điện thoại hoặc dịch vụ
          </label>
          <Input
            id="appointment-search"
            type="search"
            value={appointmentQuery}
            onChange={(event) => void setUrlQuery(event.target.value || null)}
            placeholder="Nhập để tìm lịch hẹn"
            className="min-h-10 px-3 py-2"
          />
        </div>
        <div className="space-y-1">
          <label
            htmlFor="appointment-status-filter"
            className="block text-xs font-semibold text-nt-ink"
          >
            Trạng thái lịch hẹn
          </label>
          <Select
            id="appointment-status-filter"
            value={statusFilter}
            onChange={(event) =>
              void setUrlStatus(event.target.value === 'ALL' ? null : event.target.value)
            }
            className="min-h-10 w-auto px-3 py-2"
          >
            <option value="ALL">Tất cả</option>
            {COUNTER_APPOINTMENT_STATUSES.map((status) => (
              <option key={status} value={status}>
                {COUNTER_APPOINTMENT_STATUS_LABELS[status]}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {appointmentsError ? (
        <Alert variant="destructive" data-testid="appointments-error">
          <AlertDescription>{appointmentsError}</AlertDescription>
        </Alert>
      ) : null}
      {isLoadingAppointments && appointments.length === 0 ? (
        <CardListSkeleton
          count={3}
          itemHeightClassName="h-16"
          surface="bare"
          compact
          label="Đang tải lịch hẹn..."
        />
      ) : null}
      {!isLoadingAppointments && !appointmentsError && todayAppointments.length === 0 ? (
        <p role="status" className="text-sm text-nt-ink-muted" data-testid="appointments-empty">
          Hôm nay chưa có lịch hẹn nào.
        </p>
      ) : null}
      {todayAppointments.length > 0 && visibleAppointments.length === 0 ? (
        <p
          role="status"
          className="text-sm text-nt-ink-muted"
          data-testid="appointments-filtered-empty"
        >
          Không tìm thấy lịch hẹn phù hợp với bộ lọc.
        </p>
      ) : null}

      <ul className="space-y-2">
        {visibleAppointments.map((appointment) => {
          const checkInBlockReason = resolveAppointmentCheckInBlockReason(
            appointment,
            selectedPoint
          );
          const checkInBlocked = checkInBlockReason !== null;
          const checkInUnavailable = checkInBlocked || isSubmittingAppointment;
          const canManage = appointment.status === 'CONFIRMED';
          const manageBlocked = !canManage;
          const manageUnavailable = manageBlocked || rowBusyId !== null;
          const rowAction =
            activeRowAction?.appointmentId === appointment.id ? activeRowAction : null;
          const checkInTooltipId = `appointment-checkin-tooltip-${appointment.id}`;
          const cancelTooltipId = `appointment-cancel-tooltip-${appointment.id}`;
          const rescheduleTooltipId = `appointment-reschedule-tooltip-${appointment.id}`;
          return (
            <li
              key={appointment.id}
              data-testid={`appointment-row-${appointment.appointmentCode}`}
              className="space-y-2 rounded-nt-control border border-nt-rule bg-nt-paper p-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-tabular text-sm font-bold text-nt-ink">
                      {appointment.appointmentCode}
                    </span>
                    <span className="rounded-nt-control border border-nt-rule bg-nt-surface px-2 py-0.5 text-xs font-semibold text-nt-ink-muted">
                      {COUNTER_APPOINTMENT_STATUS_LABELS[appointment.status]}
                    </span>
                  </div>
                  <p className="mt-1 text-sm font-medium text-nt-ink">
                    {appointment.customerName ?? 'Khách chưa có tên'}
                  </p>
                  <p className="text-xs text-nt-ink-muted">
                    {appointment.serviceName ?? 'Dịch vụ tại quầy'} ·{' '}
                    {appointment.slotStart ?? '--:--'}
                    {appointment.slotEnd ? ` - ${appointment.slotEnd}` : ''}
                    {appointment.customerPhone ? ` · ${appointment.customerPhone}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Tooltip
                    id={checkInTooltipId}
                    content={checkInBlockReason}
                    disabled={!checkInBlocked}
                    testId={checkInTooltipId}
                  >
                    <Button
                      type="button"
                      size="sm"
                      aria-disabled={checkInUnavailable ? 'true' : undefined}
                      aria-describedby={checkInBlocked ? checkInTooltipId : undefined}
                      onClick={(event) => {
                        if (checkInUnavailable) {
                          event.preventDefault();
                          return;
                        }
                        onRowCheckIn(appointment);
                      }}
                      className="gap-1.5 text-xs"
                    >
                      <CalendarCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Check-in nhanh</span>
                    </Button>
                  </Tooltip>
                  <Tooltip
                    id={cancelTooltipId}
                    content={MANAGE_APPOINTMENT_BLOCK_REASON}
                    disabled={!manageBlocked}
                    testId={cancelTooltipId}
                  >
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-expanded={rowAction?.kind === 'cancel'}
                      aria-disabled={manageUnavailable ? 'true' : undefined}
                      aria-describedby={manageBlocked ? cancelTooltipId : undefined}
                      onClick={(event) => {
                        if (manageUnavailable) {
                          event.preventDefault();
                          return;
                        }
                        openCancel(appointment);
                      }}
                      className="bg-nt-surface text-xs"
                    >
                      Hủy lịch hẹn
                    </Button>
                  </Tooltip>
                  <Tooltip
                    id={rescheduleTooltipId}
                    content={MANAGE_APPOINTMENT_BLOCK_REASON}
                    disabled={!manageBlocked}
                    testId={rescheduleTooltipId}
                  >
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-expanded={rowAction?.kind === 'reschedule'}
                      aria-disabled={manageUnavailable ? 'true' : undefined}
                      aria-describedby={manageBlocked ? rescheduleTooltipId : undefined}
                      onClick={(event) => {
                        if (manageUnavailable) {
                          event.preventDefault();
                          return;
                        }
                        void openReschedule(appointment);
                      }}
                      className="bg-nt-surface text-xs"
                    >
                      Đổi khung giờ
                    </Button>
                  </Tooltip>
                </div>
              </div>

              {rowAction?.kind === 'cancel' ? (
                <div
                  data-row-action="cancel"
                  className="space-y-2 rounded-nt-control border border-nt-rule bg-nt-surface p-3"
                >
                  <label
                    htmlFor={`cancel-reason-${appointment.id}`}
                    className="block text-xs font-semibold text-nt-ink"
                  >
                    Lý do hủy (không bắt buộc)
                  </label>
                  <Textarea
                    id={`cancel-reason-${appointment.id}`}
                    maxLength={500}
                    value={cancelReason}
                    onChange={(event) => setCancelReason(event.target.value)}
                    className="min-h-20 px-3 py-2"
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={rowBusyId === appointment.id}
                      onClick={() => void handleCancelAppointment(appointment)}
                      className="text-xs"
                    >
                      Xác nhận hủy
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={closeRowAction}
                      className="bg-nt-surface text-xs"
                    >
                      Đóng
                    </Button>
                  </div>
                </div>
              ) : null}

              {rowAction?.kind === 'reschedule' ? (
                <div
                  data-row-action="reschedule"
                  className="space-y-2 rounded-nt-control border border-nt-rule bg-nt-surface p-3"
                >
                  <label
                    htmlFor={`reschedule-slot-${appointment.id}`}
                    className="block text-xs font-semibold text-nt-ink"
                  >
                    Chọn khung giờ mới
                  </label>
                  {slotsLoading ? (
                    <CardListSkeleton
                      count={4}
                      columns={2}
                      itemHeightClassName="h-9"
                      surface="bare"
                      compact
                      label="Đang tải khung giờ trống..."
                    />
                  ) : slotsError ? (
                    <div
                      role="alert"
                      className="space-y-2 rounded-nt-control border border-nt-crimson-border bg-nt-crimson-wash p-3 text-xs text-nt-crimson-ink"
                    >
                      <p>{slotsError}</p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void openReschedule(appointment)}
                        className="border-nt-crimson-ink bg-nt-surface text-xs"
                      >
                        Thử lại
                      </Button>
                    </div>
                  ) : rescheduleSlots.length === 0 ? (
                    <p className="text-xs text-nt-ink-muted">
                      Không có khung giờ trống cho ngày này.
                    </p>
                  ) : (
                    <Select
                      id={`reschedule-slot-${appointment.id}`}
                      value={selectedSlotId}
                      onChange={(event) => setSelectedSlotId(event.target.value)}
                      className="min-h-10 px-3 py-2"
                    >
                      <option value="">Chọn khung giờ</option>
                      {rescheduleSlots.map((slot) => (
                        <option key={slot.id} value={slot.id}>
                          {renderDateRange(slot)}
                        </option>
                      ))}
                    </Select>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={rowBusyId === appointment.id || !selectedSlotId || slotsLoading}
                      onClick={() => void handleRescheduleAppointment(appointment)}
                      className="text-xs"
                    >
                      Xác nhận đổi khung giờ
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={closeRowAction}
                      className="bg-nt-surface text-xs"
                    >
                      Đóng
                    </Button>
                  </div>
                </div>
              ) : null}

              {rowFeedback?.appointmentId === appointment.id ? (
                <p
                  role={rowFeedback.kind === 'error' ? 'alert' : 'status'}
                  data-testid={`row-feedback-${appointment.id}`}
                  className={cn(
                    'rounded-nt-control border p-2.5 text-xs',
                    rowFeedback.kind === 'error'
                      ? 'border-nt-crimson-border bg-nt-crimson-wash text-nt-crimson-ink'
                      : 'border-nt-moss-border bg-nt-moss-wash text-nt-moss-ink'
                  )}
                >
                  {rowFeedback.message}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
