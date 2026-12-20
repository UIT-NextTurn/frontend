'use client';

import {
  AlertCircle,
  CalendarCheck,
  Clock,
  Footprints,
  HelpCircle,
  MapPin,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { parseAsString, useQueryState } from 'nuqs';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import type { TimeSlot } from '@/features/booking/booking.schema';
import { toUtcWorkDate } from '@/lib/bff/server-clock';
import { cn } from '@/lib/utils';

import {
  cancelCounterAppointment,
  checkInDeskAppointment,
  fetchCounterAppointments,
  fetchCounterReceptionPoints,
  fetchCounterRescheduleSlots,
  issueDeskWalkIn,
  rescheduleCounterAppointment,
} from './counter-intake-api';
import {
  COUNTER_APPOINTMENT_STATUSES,
  COUNTER_APPOINTMENT_STATUS_LABELS,
  DESK_MISSING_RECEPTION_POINT_MESSAGE,
  type CounterReceptionPoint,
} from './counter-intake.schema';
import {
  buildDeskAppointmentPayload,
  buildTicketRecoveryHref,
  filterCounterAppointments,
  filterTodayCounterAppointments,
  normalizeAppointmentStatusFilter,
  readCounterIntakeError,
  readIntakeErrorMetaString,
  resolveActiveReceptionPoint,
  resolveAppointmentCheckInBlockReason,
  resolveWalkInServiceId,
  selectActiveReceptionPoints,
  validateCounterWalkInPhone,
} from './counter-intake-view';
import { fetchCounterServices } from './counter-api';
import {
  readRememberedReceptionPointId,
  writeRememberedReceptionPointId,
} from './counter-reception-storage';
import { isAbortError } from './counter-request';
import { resolveCounterErrorMessage, selectActiveServices } from './counter-queue-view';
import type { CounterAppointment, CounterService, CounterTicket } from './counter-snapshot.schema';

type IntakeTab = 'appointment' | 'walkin';

interface IssuedNotice {
  kind: IntakeTab;
  ticket: CounterTicket;
}

type AppointmentPanelState =
  | { kind: 'checkin003'; message: string }
  | { kind: 'expired'; message: string }
  | {
      kind: 'early';
      message: string;
      slotStart: string | null;
      earliestCheckInAt: string | null;
    }
  | { kind: 'late'; message: string; serviceId: string | null }
  | { kind: 'general'; message: string };

type WalkInPanelState =
  | { kind: 'checkin003'; message: string }
  | { kind: 'expired'; message: string }
  | { kind: 'capacity_full'; message: string }
  | {
      kind: 'duplicate';
      message: string;
      customerPhone: string;
      serviceId: string | null;
    }
  | { kind: 'general'; message: string };

interface RowActionState {
  appointmentId: string;
  kind: 'cancel' | 'reschedule';
}

interface RowFeedbackState {
  appointmentId: string;
  kind: 'success' | 'error';
  message: string;
}

function reconcileSelectedReceptionPointId(
  currentId: string | null,
  points: CounterReceptionPoint[],
  tenantCode: string,
  userId: string
): string | null {
  if (currentId) {
    const stillActive = points.some((point) => point.id === currentId && point.status === 'ACTIVE');
    if (stillActive) {
      return currentId;
    }
    writeRememberedReceptionPointId(tenantCode, userId, null);
    return null;
  }
  const remembered = readRememberedReceptionPointId(tenantCode, userId);
  const active = resolveActiveReceptionPoint(remembered, points);
  if (active) {
    return active.id;
  }
  if (remembered) {
    writeRememberedReceptionPointId(tenantCode, userId, null);
  }
  return null;
}

export interface CounterIntakeScreenProps {
  tenantSlug: string;
  tenantCode: string;
  userId: string;
}

/**
 * Counter Staff desk intake workstation at `/<tenantSlug>/counter/intake`:
 * Reception Point selection persisted per `<tenantCode>:<userId>`, Appointment
 * check-in and Walk-in issuance with Service scoping, and today's facility
 * Appointment lookup with staff-privilege cancel and reschedule bypass.
 */
export function CounterIntakeScreen({ tenantSlug, tenantCode, userId }: CounterIntakeScreenProps) {
  const [urlQuery, setUrlQuery] = useQueryState(
    'q',
    parseAsString.withOptions({ history: 'replace', shallow: true })
  );
  const [urlStatus, setUrlStatus] = useQueryState(
    'status',
    parseAsString.withOptions({ history: 'replace', shallow: true })
  );

  const [receptionPoints, setReceptionPoints] = useState<CounterReceptionPoint[]>([]);
  const [services, setServices] = useState<CounterService[]>([]);
  const [appointments, setAppointments] = useState<CounterAppointment[]>([]);
  const [isLoadingPoints, setIsLoadingPoints] = useState(true);
  const [isLoadingAppointments, setIsLoadingAppointments] = useState(true);
  const [pointsError, setPointsError] = useState<string | null>(null);
  const [servicesError, setServicesError] = useState<string | null>(null);
  const [appointmentsError, setAppointmentsError] = useState<string | null>(null);
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<IntakeTab>('appointment');
  const [issuedNotice, setIssuedNotice] = useState<IssuedNotice | null>(null);

  const [appointmentInput, setAppointmentInput] = useState('');
  const [isSubmittingAppointment, setIsSubmittingAppointment] = useState(false);
  const [lastAppointmentAttempt, setLastAppointmentAttempt] = useState<{
    appointmentId?: string;
    qrToken?: string;
  } | null>(null);
  const [appointmentFieldError, setAppointmentFieldError] = useState<string | null>(null);
  const [appointmentPanel, setAppointmentPanel] = useState<AppointmentPanelState | null>(null);

  const [walkInServiceId, setWalkInServiceId] = useState('');
  const [walkInPhone, setWalkInPhone] = useState('');
  const [walkInName, setWalkInName] = useState('');
  const [isSubmittingWalkIn, setIsSubmittingWalkIn] = useState(false);
  const [walkInServiceError, setWalkInServiceError] = useState<string | null>(null);
  const [walkInPhoneError, setWalkInPhoneError] = useState<string | null>(null);
  const [showPhoneLessHelp, setShowPhoneLessHelp] = useState(false);
  const [walkInPanel, setWalkInPanel] = useState<WalkInPanelState | null>(null);
  const phoneInputRef = useRef<HTMLInputElement | null>(null);

  const [activeRowAction, setActiveRowAction] = useState<RowActionState | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);
  const [rowFeedback, setRowFeedback] = useState<RowFeedbackState | null>(null);
  const [rescheduleSlots, setRescheduleSlots] = useState<TimeSlot[]>([]);
  const [selectedSlotId, setSelectedSlotId] = useState('');
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);

  const tabRefs = useRef<Record<IntakeTab, HTMLButtonElement | null>>({
    appointment: null,
    walkin: null,
  });
  const pointsRequestIdRef = useRef(0);
  const appointmentsRequestIdRef = useRef(0);
  const pointsAbortRef = useRef<AbortController | null>(null);
  const appointmentsAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      pointsAbortRef.current?.abort();
      appointmentsAbortRef.current?.abort();
    };
  }, []);

  const loadReceptionPoints = async () => {
    pointsAbortRef.current?.abort();
    const controller = new AbortController();
    pointsAbortRef.current = controller;
    const requestId = ++pointsRequestIdRef.current;
    setIsLoadingPoints(true);
    setPointsError(null);
    try {
      const points = await fetchCounterReceptionPoints(controller.signal);
      if (requestId !== pointsRequestIdRef.current || controller.signal.aborted) {
        return;
      }
      setReceptionPoints(points);
      setSelectedPointId((current) =>
        reconcileSelectedReceptionPointId(current, points, tenantCode, userId)
      );
    } catch (caught) {
      if (
        requestId !== pointsRequestIdRef.current ||
        controller.signal.aborted ||
        isAbortError(caught)
      ) {
        return;
      }
      setPointsError(
        resolveCounterErrorMessage(
          caught,
          'Không thể tải danh sách Điểm tiếp đón. Vui lòng thử lại.'
        )
      );
    } finally {
      if (requestId === pointsRequestIdRef.current && !controller.signal.aborted) {
        setIsLoadingPoints(false);
      }
    }
  };

  const loadAppointments = async () => {
    appointmentsAbortRef.current?.abort();
    const controller = new AbortController();
    appointmentsAbortRef.current = controller;
    const requestId = ++appointmentsRequestIdRef.current;
    setIsLoadingAppointments(true);
    setAppointmentsError(null);
    try {
      const list = await fetchCounterAppointments(controller.signal);
      if (requestId !== appointmentsRequestIdRef.current || controller.signal.aborted) {
        return;
      }
      setAppointments(list);
    } catch (caught) {
      if (
        requestId !== appointmentsRequestIdRef.current ||
        controller.signal.aborted ||
        isAbortError(caught)
      ) {
        return;
      }
      setAppointmentsError(
        resolveCounterErrorMessage(caught, 'Không thể tải danh sách lịch hẹn. Vui lòng thử lại.')
      );
    } finally {
      if (requestId === appointmentsRequestIdRef.current && !controller.signal.aborted) {
        setIsLoadingAppointments(false);
      }
    }
  };

  useEffect(() => {
    let cancelled = false;
    const bootstrap = async () => {
      const [pointsResult, servicesResult, appointmentsResult] = await Promise.allSettled([
        fetchCounterReceptionPoints(),
        fetchCounterServices(),
        fetchCounterAppointments(),
      ]);
      if (cancelled) {
        return;
      }
      setIsLoadingPoints(false);
      if (pointsResult.status === 'fulfilled') {
        setReceptionPoints(pointsResult.value);
        setSelectedPointId(
          reconcileSelectedReceptionPointId(null, pointsResult.value, tenantCode, userId)
        );
      } else {
        setPointsError(
          resolveCounterErrorMessage(
            pointsResult.reason,
            'Không thể tải danh sách Điểm tiếp đón. Vui lòng thử lại.'
          )
        );
      }
      if (servicesResult.status === 'fulfilled') {
        setServices(servicesResult.value);
      } else {
        setServicesError(
          resolveCounterErrorMessage(
            servicesResult.reason,
            'Không thể tải danh mục dịch vụ. Vui lòng thử lại.'
          )
        );
      }
      setIsLoadingAppointments(false);
      if (appointmentsResult.status === 'fulfilled') {
        setAppointments(appointmentsResult.value);
      } else {
        setAppointmentsError(
          resolveCounterErrorMessage(
            appointmentsResult.reason,
            'Không thể tải danh sách lịch hẹn. Vui lòng thử lại.'
          )
        );
      }
    };
    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [tenantCode, userId]);

  const activeReceptionPoints = useMemo(
    () => selectActiveReceptionPoints(receptionPoints),
    [receptionPoints]
  );
  const selectedPoint = useMemo(
    () => activeReceptionPoints.find((point) => point.id === selectedPointId) ?? null,
    [activeReceptionPoints, selectedPointId]
  );
  const scopedServiceId = selectedPoint?.serviceId?.trim() || null;
  const activeServices = useMemo(() => selectActiveServices(services), [services]);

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

  const selectIntakeTab = (tab: IntakeTab, moveFocus = false) => {
    setActiveTab(tab);
    if (moveFocus) {
      tabRefs.current[tab]?.focus();
    }
  };

  const handleIntakeTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    let nextTab: IntakeTab | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      nextTab = activeTab === 'appointment' ? 'walkin' : 'appointment';
    } else if (event.key === 'Home') {
      nextTab = 'appointment';
    } else if (event.key === 'End') {
      nextTab = 'walkin';
    }
    if (!nextTab) {
      return;
    }
    event.preventDefault();
    selectIntakeTab(nextTab, true);
  };

  const handleSelectReceptionPoint = (value: string) => {
    const nextId = value.trim() || null;
    setSelectedPointId(nextId);
    writeRememberedReceptionPointId(tenantCode, userId, nextId);
    setIssuedNotice(null);
    setAppointmentPanel(null);
    setAppointmentFieldError(null);
    setWalkInPanel(null);
    setWalkInPhoneError(null);
    setWalkInServiceError(null);
  };

  const handleAppointmentFailure = (caught: unknown) => {
    const info = readCounterIntakeError(caught);
    const code = info?.errorCode;
    setAppointmentFieldError(null);
    setActiveTab('appointment');

    if (code === 'CHECKIN_003') {
      setAppointmentPanel({
        kind: 'checkin003',
        message:
          info?.message ??
          'Điểm tiếp đón hiện đang tạm ngưng. Vui lòng chọn Điểm tiếp đón khác đang hoạt động.',
      });
      return;
    }
    if (code === 'CHECKIN_005') {
      setAppointmentPanel({
        kind: 'expired',
        message:
          info?.message ??
          'Mã QR điểm tiếp đón đã hết hạn. Vui lòng thử lại để lấy mã mới tại quầy.',
      });
      return;
    }
    if (code === 'TICKET_012') {
      setAppointmentPanel({
        kind: 'early',
        message: info?.message ?? 'Chưa đến thời điểm check-in cho lịch hẹn này.',
        slotStart: readIntakeErrorMetaString(info?.meta, 'slotStart'),
        earliestCheckInAt: readIntakeErrorMetaString(info?.meta, 'earliestCheckInAt'),
      });
      return;
    }
    if (code === 'TICKET_013') {
      setAppointmentPanel({
        kind: 'late',
        message: info?.message ?? 'Lịch hẹn đã quá khung giờ check-in.',
        serviceId: readIntakeErrorMetaString(info?.meta, 'serviceId'),
      });
      return;
    }
    const fieldMessage = info?.fieldErrors?.appointmentId ?? info?.fieldErrors?.qrToken;
    if (fieldMessage) {
      setAppointmentFieldError(fieldMessage);
      return;
    }
    setAppointmentPanel({
      kind: 'general',
      message: resolveCounterErrorMessage(caught, 'Không thể check-in lịch hẹn. Vui lòng thử lại.'),
    });
  };

  const submitAppointmentAttempt = async (
    attempt: { appointmentId?: string; qrToken?: string },
    pointId: string
  ) => {
    setIsSubmittingAppointment(true);
    setAppointmentPanel(null);
    setAppointmentFieldError(null);
    setIssuedNotice(null);
    setLastAppointmentAttempt(attempt);
    try {
      const ticket = await checkInDeskAppointment({
        receptionPointId: pointId,
        ...attempt,
      });
      setIssuedNotice({ kind: 'appointment', ticket });
      setAppointmentInput('');
      void loadAppointments();
    } catch (caught) {
      handleAppointmentFailure(caught);
    } finally {
      setIsSubmittingAppointment(false);
    }
  };

  const handleAppointmentFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAppointmentFieldError(null);
    setAppointmentPanel(null);
    if (!selectedPoint) {
      setAppointmentPanel({
        kind: 'general',
        message: DESK_MISSING_RECEPTION_POINT_MESSAGE,
      });
      return;
    }
    const trimmed = appointmentInput.trim();
    if (!trimmed) {
      setAppointmentFieldError('Vui lòng nhập mã lịch hẹn hoặc mã QR lịch hẹn.');
      return;
    }
    void submitAppointmentAttempt(buildDeskAppointmentPayload(trimmed), selectedPoint.id);
  };

  const handleRetryAppointment = () => {
    if (!selectedPoint || !lastAppointmentAttempt) {
      return;
    }
    void submitAppointmentAttempt(lastAppointmentAttempt, selectedPoint.id);
  };

  const handleRowAppointmentCheckIn = (appointment: CounterAppointment) => {
    if (!selectedPoint) {
      return;
    }
    void submitAppointmentAttempt({ appointmentId: appointment.id }, selectedPoint.id);
  };

  const handleSwitchToWalkIn = (preselectedServiceId?: string | null) => {
    setActiveTab('walkin');
    setAppointmentPanel(null);
    if (preselectedServiceId && !scopedServiceId) {
      setWalkInServiceId(preselectedServiceId);
    }
  };

  const submitWalkIn = async () => {
    setWalkInServiceError(null);
    setWalkInPhoneError(null);
    setWalkInPanel(null);
    setIssuedNotice(null);
    if (!selectedPoint) {
      setWalkInPanel({ kind: 'general', message: DESK_MISSING_RECEPTION_POINT_MESSAGE });
      return;
    }
    const effectiveServiceId = resolveWalkInServiceId(selectedPoint, walkInServiceId);
    if (!effectiveServiceId) {
      setWalkInServiceError('Vui lòng chọn dịch vụ.');
      return;
    }
    const phoneError = validateCounterWalkInPhone(walkInPhone);
    if (phoneError) {
      setWalkInPhoneError(phoneError);
      phoneInputRef.current?.focus();
      return;
    }

    const cleanedPhone = walkInPhone.trim();
    const cleanedName = walkInName.trim();
    setIsSubmittingWalkIn(true);
    try {
      const ticket = await issueDeskWalkIn({
        receptionPointId: selectedPoint.id,
        serviceId: effectiveServiceId,
        customerPhone: cleanedPhone,
        ...(cleanedName ? { customerName: cleanedName } : {}),
      });
      setIssuedNotice({ kind: 'walkin', ticket });
      setWalkInPhone('');
      setWalkInName('');
      setShowPhoneLessHelp(false);
    } catch (caught) {
      const info = readCounterIntakeError(caught);
      const code = info?.errorCode;
      if (code === 'CHECKIN_003') {
        setWalkInPanel({
          kind: 'checkin003',
          message:
            info?.message ??
            'Điểm tiếp đón hiện đang tạm ngưng. Vui lòng chọn Điểm tiếp đón khác đang hoạt động.',
        });
        return;
      }
      if (code === 'CHECKIN_005') {
        setWalkInPanel({
          kind: 'expired',
          message:
            info?.message ??
            'Mã QR điểm tiếp đón đã hết hạn. Vui lòng thử lại để lấy mã mới tại quầy.',
        });
        return;
      }
      if (code === 'TICKET_011') {
        setWalkInPanel({
          kind: 'capacity_full',
          message: info?.message ?? 'Hiện chưa thể lấy số trực tiếp cho dịch vụ này.',
        });
        return;
      }
      if (code === 'TICKET_015') {
        setWalkInPanel({
          kind: 'duplicate',
          message:
            info?.message ??
            'Số điện thoại này hiện đã có phiếu thứ tự đang hoạt động cho dịch vụ đã chọn.',
          customerPhone: cleanedPhone,
          serviceId: effectiveServiceId,
        });
        return;
      }
      const phoneFieldError = info?.fieldErrors?.customerPhone;
      if (phoneFieldError) {
        setWalkInPhoneError(phoneFieldError);
        return;
      }
      const serviceFieldError = info?.fieldErrors?.serviceId;
      if (serviceFieldError) {
        setWalkInServiceError(serviceFieldError);
        return;
      }
      setWalkInPanel({
        kind: 'general',
        message: resolveCounterErrorMessage(
          caught,
          'Không thể phát hành phiếu vãng lai. Vui lòng thử lại.'
        ),
      });
    } finally {
      setIsSubmittingWalkIn(false);
    }
  };

  const handleWalkInFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitWalkIn();
  };

  const handleUseCompanionPhone = () => {
    setShowPhoneLessHelp(false);
    phoneInputRef.current?.focus();
  };

  const applyUpdatedAppointment = (updated: CounterAppointment) => {
    setAppointments((previous) => {
      const exists = previous.some((appointment) => appointment.id === updated.id);
      if (!exists) {
        return [...previous, updated];
      }
      return previous.map((appointment) => (appointment.id === updated.id ? updated : appointment));
    });
  };

  const openCancel = (appointment: CounterAppointment) => {
    setActiveRowAction({ appointmentId: appointment.id, kind: 'cancel' });
    setCancelReason('');
    setRowFeedback(null);
  };

  const openReschedule = async (appointment: CounterAppointment) => {
    setActiveRowAction({ appointmentId: appointment.id, kind: 'reschedule' });
    setSelectedSlotId('');
    setRescheduleSlots([]);
    setSlotsError(null);
    setRowFeedback(null);
    const serviceId = appointment.serviceId?.trim() ?? '';
    const workDate = appointment.workDate?.trim() ?? '';
    if (!serviceId || !workDate) {
      setSlotsError('Lịch hẹn thiếu thông tin dịch vụ hoặc ngày để tìm khung giờ mới.');
      return;
    }
    setSlotsLoading(true);
    try {
      const slots = await fetchCounterRescheduleSlots(tenantSlug, serviceId, workDate);
      setRescheduleSlots(slots);
    } catch (caught) {
      setSlotsError(
        resolveCounterErrorMessage(caught, 'Không thể tải khung giờ trống. Vui lòng thử lại.')
      );
    } finally {
      setSlotsLoading(false);
    }
  };

  const handleCancelAppointment = async (appointment: CounterAppointment) => {
    setRowBusyId(appointment.id);
    setRowFeedback(null);
    try {
      const updated = await cancelCounterAppointment(appointment.id, {
        cancellationReason: cancelReason,
      });
      applyUpdatedAppointment(updated);
      setActiveRowAction(null);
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
      setSlotsError('Vui lòng chọn khung giờ mới.');
      return;
    }
    setRowBusyId(appointment.id);
    setRowFeedback(null);
    try {
      const updated = await rescheduleCounterAppointment(appointment.id, {
        newSlotId: selectedSlotId,
      });
      applyUpdatedAppointment(updated);
      setActiveRowAction(null);
      setSelectedSlotId('');
      setRescheduleSlots([]);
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
    <div className="flex min-h-0 flex-1 flex-col bg-nt-paper" data-testid="counter-intake-screen">
      <h1 className="sr-only">Tiếp nhận tại quầy</h1>

      <header className="border-b border-nt-rule bg-nt-surface px-4 py-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-nt-ink">Tiếp nhận tại quầy</h2>
            <p className="text-xs text-nt-ink-muted">
              Chọn Điểm tiếp đón đang hoạt động trước khi check-in lịch hẹn hoặc lấy số vãng lai.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <label
                htmlFor="intake-reception-point"
                className="block text-xs font-semibold text-nt-ink"
              >
                Điểm tiếp đón
              </label>
              <select
                id="intake-reception-point"
                aria-label="Điểm tiếp đón"
                value={selectedPointId ?? ''}
                onChange={(event) => handleSelectReceptionPoint(event.target.value)}
                disabled={isLoadingPoints || activeReceptionPoints.length === 0}
                className="min-h-10 min-w-[220px] rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink focus:border-nt-brand focus:outline-none disabled:opacity-60"
              >
                <option value="">Chọn Điểm tiếp đón</option>
                {activeReceptionPoints.map((point) => (
                  <option key={point.id} value={point.id}>
                    {point.pointName}
                    {point.locationLabel ? ` — ${point.locationLabel}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => void loadReceptionPoints()}
              disabled={isLoadingPoints}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-xs font-semibold text-nt-ink hover:bg-nt-well disabled:opacity-60"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Làm mới</span>
            </button>
          </div>
        </div>

        {isLoadingPoints ? (
          <p role="status" className="mt-2 text-xs text-nt-ink-muted">
            Đang tải danh sách Điểm tiếp đón...
          </p>
        ) : null}
        {pointsError ? (
          <Alert variant="destructive" className="mt-2" data-testid="points-error">
            <AlertDescription>{pointsError}</AlertDescription>
          </Alert>
        ) : null}
        {!isLoadingPoints && !pointsError && activeReceptionPoints.length === 0 ? (
          <Alert variant="warning" className="mt-2">
            <AlertDescription>
              Chưa có Điểm tiếp đón đang hoạt động. Vui lòng liên hệ Quản trị viên cơ sở.
            </AlertDescription>
          </Alert>
        ) : null}
        {selectedPoint ? (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-nt-ink-muted">
            <span className="font-semibold text-nt-ink">{selectedPoint.pointName}</span>
            {selectedPoint.locationLabel ? (
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 text-nt-brand" aria-hidden="true" />
                {selectedPoint.locationLabel}
              </span>
            ) : null}
            {scopedServiceId ? (
              <span className="rounded-nt-control border border-nt-brand-border bg-nt-brand-wash px-2 py-0.5 font-medium text-nt-brand">
                Dịch vụ: {selectedPoint.serviceName ?? scopedServiceId}
              </span>
            ) : null}
          </div>
        ) : null}
        {!selectedPoint && !isLoadingPoints ? (
          <Alert variant="info" className="mt-2" data-testid="intake-point-required">
            <AlertDescription>
              Chọn Điểm tiếp đón đang hoạt động để bật check-in lịch hẹn và lấy số vãng lai.
            </AlertDescription>
          </Alert>
        ) : null}
      </header>

      <div className="flex-1 overflow-y-auto">
        <div className="space-y-4 p-4">
          {issuedNotice ? (
            <Alert variant="success" role="status" data-testid="intake-issued-ticket">
              <AlertTitle>
                {issuedNotice.kind === 'appointment'
                  ? 'Đã check-in lịch hẹn'
                  : 'Đã phát hành phiếu vãng lai'}
              </AlertTitle>
              <AlertDescription>
                Phiếu thứ tự{' '}
                <strong className="font-tabular">{issuedNotice.ticket.ticketCode}</strong> —{' '}
                {issuedNotice.ticket.serviceName ?? 'Dịch vụ tại quầy'}
                {issuedNotice.ticket.receptionPointName
                  ? ` tại ${issuedNotice.ticket.receptionPointName}`
                  : ''}
                .
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
            <section
              aria-labelledby="intake-panel-heading"
              className="space-y-3 rounded-nt-pane border border-nt-rule bg-nt-surface p-4"
            >
              <h2 id="intake-panel-heading" className="text-sm font-semibold text-nt-ink">
                Tiếp nhận nhanh
              </h2>

              {servicesError ? (
                <Alert variant="warning" data-testid="services-error">
                  <AlertDescription>{servicesError}</AlertDescription>
                </Alert>
              ) : null}

              <div
                role="tablist"
                aria-label="Hình thức tiếp nhận"
                className="grid grid-cols-2 gap-1 rounded-nt-control bg-nt-well p-1"
              >
                <button
                  ref={(element) => {
                    tabRefs.current.appointment = element;
                  }}
                  id="intake-tab-appointment"
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'appointment'}
                  aria-controls="intake-panel-appointment"
                  tabIndex={activeTab === 'appointment' ? 0 : -1}
                  onClick={() => selectIntakeTab('appointment')}
                  onKeyDown={handleIntakeTabKeyDown}
                  className={cn(
                    'min-h-10 rounded-nt-control px-3 text-xs font-semibold transition-colors',
                    activeTab === 'appointment'
                      ? 'bg-nt-surface text-nt-ink shadow-xs'
                      : 'text-nt-ink-muted hover:text-nt-ink'
                  )}
                >
                  Lịch hẹn
                </button>
                <button
                  ref={(element) => {
                    tabRefs.current.walkin = element;
                  }}
                  id="intake-tab-walkin"
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'walkin'}
                  aria-controls="intake-panel-walkin"
                  tabIndex={activeTab === 'walkin' ? 0 : -1}
                  onClick={() => selectIntakeTab('walkin')}
                  onKeyDown={handleIntakeTabKeyDown}
                  className={cn(
                    'min-h-10 rounded-nt-control px-3 text-xs font-semibold transition-colors',
                    activeTab === 'walkin'
                      ? 'bg-nt-surface text-nt-ink shadow-xs'
                      : 'text-nt-ink-muted hover:text-nt-ink'
                  )}
                >
                  Khách vãng lai
                </button>
              </div>

              {activeTab === 'appointment' ? (
                <div
                  role="tabpanel"
                  id="intake-panel-appointment"
                  aria-labelledby="intake-tab-appointment"
                  tabIndex={0}
                  className="space-y-3"
                >
                  <form onSubmit={handleAppointmentFormSubmit} className="space-y-3" noValidate>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="intake-appointment-input"
                        className="block text-sm font-medium text-nt-ink"
                      >
                        Mã lịch hẹn hoặc mã QR lịch hẹn
                      </label>
                      <input
                        id="intake-appointment-input"
                        name="appointmentId"
                        type="text"
                        value={appointmentInput}
                        onChange={(event) => setAppointmentInput(event.target.value)}
                        disabled={!selectedPoint || isSubmittingAppointment}
                        placeholder="Ví dụ: APT-20261220-0001"
                        className="min-h-11 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink placeholder:text-nt-ink-subtle focus:border-nt-brand focus:outline-none disabled:opacity-60"
                      />
                      <p className="text-xs text-nt-ink-subtle">
                        Nhập mã lịch hẹn hoặc quét mã QR lịch hẹn của khách.
                      </p>
                      {appointmentFieldError ? (
                        <p role="alert" className="text-xs font-medium text-nt-crimson-ink">
                          {appointmentFieldError}
                        </p>
                      ) : null}
                    </div>

                    <button
                      type="submit"
                      disabled={!selectedPoint || isSubmittingAppointment}
                      className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-nt-control bg-nt-tenant-brand px-4 text-sm font-semibold text-nt-tenant-brand-contrast transition-opacity hover:opacity-90 disabled:opacity-60"
                    >
                      <CalendarCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        {isSubmittingAppointment ? 'Đang check-in...' : 'Check-in lịch hẹn'}
                      </span>
                    </button>
                  </form>

                  {appointmentPanel?.kind === 'early' ? (
                    <div
                      role="alert"
                      data-appointment-recovery="early"
                      className="space-y-3 rounded-nt-pane border border-nt-amber-border bg-nt-amber-wash p-4 text-sm text-nt-amber-ink"
                    >
                      <div className="flex items-start gap-2.5">
                        <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <div className="space-y-1">
                          <p className="font-semibold">Chưa đến giờ check-in</p>
                          <p>{appointmentPanel.message}</p>
                          {appointmentPanel.slotStart ? (
                            <p className="font-tabular font-medium">
                              Giờ hẹn: {appointmentPanel.slotStart}
                            </p>
                          ) : null}
                          {appointmentPanel.earliestCheckInAt ? (
                            <p className="font-tabular font-medium">
                              Thời điểm check-in sớm nhất: {appointmentPanel.earliestCheckInAt}
                            </p>
                          ) : null}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={isSubmittingAppointment}
                        onClick={handleRetryAppointment}
                        className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-nt-control border border-nt-amber-border bg-nt-surface px-4 text-sm font-semibold text-nt-ink hover:bg-nt-well disabled:opacity-60"
                      >
                        <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Thử lại</span>
                      </button>
                    </div>
                  ) : null}

                  {appointmentPanel?.kind === 'late' ? (
                    <div
                      role="alert"
                      data-appointment-recovery="late"
                      className="space-y-3 rounded-nt-pane border border-nt-crimson-border bg-nt-crimson-wash p-4 text-sm text-nt-crimson-ink"
                    >
                      <p className="font-semibold">Đã quá khung giờ check-in</p>
                      <p>{appointmentPanel.message}</p>
                      <button
                        type="button"
                        onClick={() => handleSwitchToWalkIn(appointmentPanel.serviceId)}
                        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-nt-control bg-nt-tenant-brand px-4 text-sm font-semibold text-nt-tenant-brand-contrast transition-opacity hover:opacity-90"
                      >
                        <Footprints className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Lấy số vãng lai</span>
                      </button>
                    </div>
                  ) : null}

                  {appointmentPanel?.kind === 'expired' ? (
                    <div
                      role="alert"
                      data-appointment-recovery="expired"
                      className="space-y-3 rounded-nt-pane border border-nt-amber-border bg-nt-amber-wash p-4 text-sm text-nt-amber-ink"
                    >
                      <p className="font-semibold">Mã QR Điểm tiếp đón đã hết hạn</p>
                      <p>{appointmentPanel.message}</p>
                      <button
                        type="button"
                        disabled={isSubmittingAppointment}
                        onClick={handleRetryAppointment}
                        className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-nt-control border border-nt-amber-border bg-nt-surface px-4 text-sm font-semibold text-nt-ink hover:bg-nt-well disabled:opacity-60"
                      >
                        <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Thử lại</span>
                      </button>
                    </div>
                  ) : null}

                  {appointmentPanel?.kind === 'checkin003' ? (
                    <div
                      role="alert"
                      data-appointment-recovery="inactive"
                      className="space-y-3 rounded-nt-pane border border-nt-crimson-border bg-nt-crimson-wash p-4 text-sm text-nt-crimson-ink"
                    >
                      <p className="font-semibold">Điểm tiếp đón đang tạm ngưng</p>
                      <p>{appointmentPanel.message}</p>
                      <button
                        type="button"
                        onClick={() => void loadReceptionPoints()}
                        className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-nt-control border border-nt-crimson-border bg-nt-surface px-4 text-sm font-semibold text-nt-ink hover:bg-nt-well"
                      >
                        <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Tải lại Điểm tiếp đón</span>
                      </button>
                    </div>
                  ) : null}

                  {appointmentPanel?.kind === 'general' ? (
                    <Alert
                      variant="destructive"
                      data-appointment-recovery="general"
                      data-testid="appointment-general-error"
                    >
                      <AlertDescription>{appointmentPanel.message}</AlertDescription>
                    </Alert>
                  ) : null}
                </div>
              ) : (
                <div
                  role="tabpanel"
                  id="intake-panel-walkin"
                  aria-labelledby="intake-tab-walkin"
                  tabIndex={0}
                  className="space-y-3"
                >
                  <form onSubmit={handleWalkInFormSubmit} className="space-y-3" noValidate>
                    <div className="space-y-1.5">
                      <p className="text-sm font-medium text-nt-ink">Dịch vụ</p>
                      {scopedServiceId ? (
                        <div
                          data-scoped-service="true"
                          className="rounded-nt-control border border-nt-brand-border bg-nt-brand-wash/50 p-3"
                        >
                          <p className="text-sm font-semibold text-nt-ink">
                            {selectedPoint?.serviceName ?? scopedServiceId}
                          </p>
                          <p className="mt-0.5 text-xs text-nt-ink-muted">
                            Dịch vụ được gắn cố định theo Điểm tiếp đón đã chọn.
                          </p>
                        </div>
                      ) : (
                        <select
                          id="intake-walkin-service"
                          aria-label="Dịch vụ"
                          value={walkInServiceId}
                          onChange={(event) => setWalkInServiceId(event.target.value)}
                          disabled={!selectedPoint || isSubmittingWalkIn}
                          className="min-h-11 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink focus:border-nt-brand focus:outline-none disabled:opacity-60"
                        >
                          <option value="">Chọn dịch vụ</option>
                          {activeServices.map((service) => (
                            <option key={service.id} value={service.id}>
                              {service.serviceName}
                            </option>
                          ))}
                        </select>
                      )}
                      {walkInServiceError ? (
                        <p role="alert" className="text-xs font-medium text-nt-crimson-ink">
                          {walkInServiceError}
                        </p>
                      ) : null}
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="intake-walkin-phone"
                          className="block text-sm font-medium text-nt-ink"
                        >
                          Số điện thoại (bắt buộc, 10 chữ số)
                        </label>
                        <button
                          type="button"
                          disabled={!selectedPoint}
                          onClick={() => setShowPhoneLessHelp((open) => !open)}
                          className="inline-flex min-h-8 items-center gap-1 text-xs font-semibold text-nt-brand hover:underline disabled:opacity-60"
                        >
                          <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Không có số điện thoại?</span>
                        </button>
                      </div>
                      <input
                        ref={phoneInputRef}
                        id="intake-walkin-phone"
                        name="customerPhone"
                        type="tel"
                        inputMode="numeric"
                        autoComplete="tel"
                        maxLength={10}
                        value={walkInPhone}
                        onChange={(event) => setWalkInPhone(event.target.value)}
                        disabled={!selectedPoint || isSubmittingWalkIn}
                        placeholder="0901234567"
                        className="min-h-11 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink placeholder:text-nt-ink-subtle focus:border-nt-brand focus:outline-none disabled:opacity-60"
                      />
                      {walkInPhoneError ? (
                        <p role="alert" className="text-xs font-medium text-nt-crimson-ink">
                          {walkInPhoneError}
                        </p>
                      ) : null}
                    </div>

                    {showPhoneLessHelp ? (
                      <div
                        data-phoneless-guidance="true"
                        className="space-y-3 rounded-nt-pane border border-nt-rule bg-nt-paper p-4 text-sm"
                      >
                        <p className="font-semibold text-nt-ink">
                          Số điện thoại là bắt buộc để phát hành và khôi phục phiếu
                        </p>
                        <p className="text-xs leading-relaxed text-nt-ink-muted">
                          MVP hiện chưa hỗ trợ cấp phiếu vãng lai không có số điện thoại. Nhân viên
                          quầy không thể phát hành phiếu với số điện thoại giữ chỗ{' '}
                          <span className="font-mono">0000000000</span>; vui lòng dùng số điện thoại
                          10 chữ số của người đi cùng.
                        </p>
                        <button
                          type="button"
                          onClick={handleUseCompanionPhone}
                          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-nt-control border border-nt-brand bg-nt-surface px-3.5 text-xs font-semibold text-nt-brand hover:bg-nt-brand-wash"
                        >
                          <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>Dùng số của người đi cùng</span>
                        </button>
                      </div>
                    ) : null}

                    <div className="space-y-1.5">
                      <label
                        htmlFor="intake-walkin-name"
                        className="block text-sm font-medium text-nt-ink"
                      >
                        Họ và tên (không bắt buộc)
                      </label>
                      <input
                        id="intake-walkin-name"
                        name="customerName"
                        type="text"
                        maxLength={150}
                        value={walkInName}
                        onChange={(event) => setWalkInName(event.target.value)}
                        disabled={!selectedPoint || isSubmittingWalkIn}
                        placeholder="Nguyễn Văn A"
                        className="min-h-11 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink placeholder:text-nt-ink-subtle focus:border-nt-brand focus:outline-none disabled:opacity-60"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={!selectedPoint || isSubmittingWalkIn}
                      className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-nt-control bg-nt-tenant-brand px-4 text-sm font-semibold text-nt-tenant-brand-contrast transition-opacity hover:opacity-90 disabled:opacity-60"
                    >
                      <Footprints className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        {isSubmittingWalkIn ? 'Đang phát hành phiếu...' : 'Lấy số vãng lai'}
                      </span>
                    </button>
                  </form>

                  {walkInPanel?.kind === 'capacity_full' ? (
                    <div
                      role="alert"
                      data-walkin-recovery="capacity_full"
                      className="space-y-2 rounded-nt-pane border border-nt-crimson-border bg-nt-crimson-wash p-4 text-sm text-nt-crimson-ink"
                    >
                      <div className="flex items-start gap-2">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <div className="space-y-1">
                          <p className="font-semibold">Hiện chưa thể lấy số trực tiếp</p>
                          <p>{walkInPanel.message}</p>
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {walkInPanel?.kind === 'duplicate' ? (
                    <div
                      role="alert"
                      data-walkin-recovery="duplicate"
                      className="space-y-3 rounded-nt-pane border border-nt-amber-border bg-nt-amber-wash p-4 text-sm text-nt-amber-ink"
                    >
                      <p className="font-semibold">Số điện thoại đã có phiếu đang hoạt động</p>
                      <p>{walkInPanel.message}</p>
                      <Link
                        href={buildTicketRecoveryHref(tenantSlug, {
                          customerPhone: walkInPanel.customerPhone,
                          serviceId: walkInPanel.serviceId,
                        })}
                        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-nt-control bg-nt-tenant-brand px-4 text-sm font-semibold text-nt-tenant-brand-contrast"
                      >
                        <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Mở phiếu đang hoạt động</span>
                      </Link>
                    </div>
                  ) : null}

                  {walkInPanel?.kind === 'expired' ? (
                    <div
                      role="alert"
                      data-walkin-recovery="expired"
                      className="space-y-3 rounded-nt-pane border border-nt-amber-border bg-nt-amber-wash p-4 text-sm text-nt-amber-ink"
                    >
                      <p className="font-semibold">Mã QR Điểm tiếp đón đã hết hạn</p>
                      <p>{walkInPanel.message}</p>
                      <button
                        type="button"
                        disabled={isSubmittingWalkIn}
                        onClick={() => void submitWalkIn()}
                        className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-nt-control border border-nt-amber-border bg-nt-surface px-4 text-sm font-semibold text-nt-ink hover:bg-nt-well disabled:opacity-60"
                      >
                        <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Thử lại</span>
                      </button>
                    </div>
                  ) : null}

                  {walkInPanel?.kind === 'checkin003' ? (
                    <div
                      role="alert"
                      data-walkin-recovery="inactive"
                      className="space-y-3 rounded-nt-pane border border-nt-crimson-border bg-nt-crimson-wash p-4 text-sm text-nt-crimson-ink"
                    >
                      <p className="font-semibold">Điểm tiếp đón đang tạm ngưng</p>
                      <p>{walkInPanel.message}</p>
                      <button
                        type="button"
                        onClick={() => void loadReceptionPoints()}
                        className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-nt-control border border-nt-crimson-border bg-nt-surface px-4 text-sm font-semibold text-nt-ink hover:bg-nt-well"
                      >
                        <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Tải lại Điểm tiếp đón</span>
                      </button>
                    </div>
                  ) : null}

                  {walkInPanel?.kind === 'general' ? (
                    <Alert
                      variant="destructive"
                      data-walkin-recovery="general"
                      data-testid="walkin-general-error"
                    >
                      <AlertDescription>{walkInPanel.message}</AlertDescription>
                    </Alert>
                  ) : null}
                </div>
              )}
            </section>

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
                <button
                  type="button"
                  onClick={() => void loadAppointments()}
                  disabled={isLoadingAppointments}
                  className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-nt-control border border-nt-rule-strong bg-nt-surface px-2.5 text-xs font-semibold text-nt-ink hover:bg-nt-well disabled:opacity-60"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tải lại lịch hẹn</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                <div className="min-w-[200px] flex-1 space-y-1">
                  <label
                    htmlFor="appointment-search"
                    className="block text-xs font-semibold text-nt-ink"
                  >
                    Tìm theo mã lịch hẹn, tên, số điện thoại hoặc dịch vụ
                  </label>
                  <input
                    id="appointment-search"
                    type="search"
                    value={appointmentQuery}
                    onChange={(event) => void setUrlQuery(event.target.value || null)}
                    placeholder="Nhập để tìm lịch hẹn"
                    className="min-h-10 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink placeholder:text-nt-ink-subtle focus:border-nt-brand focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="appointment-status-filter"
                    className="block text-xs font-semibold text-nt-ink"
                  >
                    Trạng thái lịch hẹn
                  </label>
                  <select
                    id="appointment-status-filter"
                    value={statusFilter}
                    onChange={(event) =>
                      void setUrlStatus(event.target.value === 'ALL' ? null : event.target.value)
                    }
                    className="min-h-10 rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink focus:border-nt-brand focus:outline-none"
                  >
                    <option value="ALL">Tất cả</option>
                    {COUNTER_APPOINTMENT_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {COUNTER_APPOINTMENT_STATUS_LABELS[status]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {appointmentsError ? (
                <Alert variant="destructive" data-testid="appointments-error">
                  <AlertDescription>{appointmentsError}</AlertDescription>
                </Alert>
              ) : null}
              {isLoadingAppointments && appointments.length === 0 ? (
                <p role="status" className="text-xs text-nt-ink-muted">
                  Đang tải lịch hẹn...
                </p>
              ) : null}
              {!isLoadingAppointments && !appointmentsError && todayAppointments.length === 0 ? (
                <p className="text-sm text-nt-ink-muted" data-testid="appointments-empty">
                  Hôm nay chưa có lịch hẹn nào.
                </p>
              ) : null}
              {todayAppointments.length > 0 && visibleAppointments.length === 0 ? (
                <p className="text-sm text-nt-ink-muted" data-testid="appointments-filtered-empty">
                  Không tìm thấy lịch hẹn phù hợp với bộ lọc.
                </p>
              ) : null}

              <ul className="space-y-2">
                {visibleAppointments.map((appointment) => {
                  const checkInBlockReason = resolveAppointmentCheckInBlockReason(
                    appointment,
                    selectedPoint
                  );
                  const canManage = appointment.status === 'CONFIRMED';
                  const rowAction =
                    activeRowAction?.appointmentId === appointment.id ? activeRowAction : null;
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
                          <button
                            type="button"
                            title={checkInBlockReason ?? undefined}
                            disabled={checkInBlockReason !== null || isSubmittingAppointment}
                            onClick={() => handleRowAppointmentCheckIn(appointment)}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-nt-control bg-nt-tenant-brand px-3 text-xs font-semibold text-nt-tenant-brand-contrast disabled:opacity-50"
                          >
                            <CalendarCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Check-in nhanh</span>
                          </button>
                          <button
                            type="button"
                            title={
                              canManage
                                ? undefined
                                : 'Chỉ lịch hẹn đã xác nhận mới có thể hủy hoặc đổi khung giờ.'
                            }
                            disabled={!canManage || rowBusyId !== null}
                            onClick={() => openCancel(appointment)}
                            className="inline-flex min-h-9 items-center rounded-nt-control border border-nt-rule-strong bg-nt-surface px-2.5 text-xs font-semibold text-nt-ink hover:bg-nt-well disabled:opacity-50"
                          >
                            Hủy lịch hẹn
                          </button>
                          <button
                            type="button"
                            title={
                              canManage
                                ? undefined
                                : 'Chỉ lịch hẹn đã xác nhận mới có thể hủy hoặc đổi khung giờ.'
                            }
                            disabled={!canManage || rowBusyId !== null}
                            onClick={() => void openReschedule(appointment)}
                            className="inline-flex min-h-9 items-center rounded-nt-control border border-nt-rule-strong bg-nt-surface px-2.5 text-xs font-semibold text-nt-ink hover:bg-nt-well disabled:opacity-50"
                          >
                            Đổi khung giờ
                          </button>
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
                          <textarea
                            id={`cancel-reason-${appointment.id}`}
                            maxLength={500}
                            value={cancelReason}
                            onChange={(event) => setCancelReason(event.target.value)}
                            className="min-h-20 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 py-2 text-sm text-nt-ink focus:border-nt-brand focus:outline-none"
                          />
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={rowBusyId === appointment.id}
                              onClick={() => void handleCancelAppointment(appointment)}
                              className="inline-flex min-h-9 items-center rounded-nt-control bg-nt-crimson-ink px-3 text-xs font-semibold text-nt-surface disabled:opacity-60"
                            >
                              Xác nhận hủy
                            </button>
                            <button
                              type="button"
                              onClick={() => setActiveRowAction(null)}
                              className="inline-flex min-h-9 items-center rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-xs font-semibold text-nt-ink hover:bg-nt-well"
                            >
                              Đóng
                            </button>
                          </div>
                        </div>
                      ) : null}

                      {rowAction?.kind === 'reschedule' ? (
                        <div
                          data-row-action="reschedule"
                          className="space-y-2 rounded-nt-control border border-nt-rule bg-nt-surface p-3"
                        >
                          <p className="text-xs font-semibold text-nt-ink">Chọn khung giờ mới</p>
                          {slotsLoading ? (
                            <p role="status" className="text-xs text-nt-ink-muted">
                              Đang tải khung giờ trống...
                            </p>
                          ) : slotsError ? (
                            <div
                              role="alert"
                              className="space-y-2 rounded-nt-control border border-nt-crimson-border bg-nt-crimson-wash p-3 text-xs text-nt-crimson-ink"
                            >
                              <p>{slotsError}</p>
                              <button
                                type="button"
                                onClick={() => void openReschedule(appointment)}
                                className="inline-flex min-h-9 items-center rounded-nt-control border border-nt-crimson-border bg-nt-surface px-3 text-xs font-semibold text-nt-ink"
                              >
                                Thử lại
                              </button>
                            </div>
                          ) : rescheduleSlots.length === 0 ? (
                            <p className="text-xs text-nt-ink-muted">
                              Không có khung giờ trống cho ngày này.
                            </p>
                          ) : (
                            <select
                              id={`reschedule-slot-${appointment.id}`}
                              aria-label="Khung giờ mới"
                              value={selectedSlotId}
                              onChange={(event) => setSelectedSlotId(event.target.value)}
                              className="min-h-10 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink focus:border-nt-brand focus:outline-none"
                            >
                              <option value="">Chọn khung giờ</option>
                              {rescheduleSlots.map((slot) => (
                                <option key={slot.id} value={slot.id}>
                                  {renderDateRange(slot)}
                                </option>
                              ))}
                            </select>
                          )}
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={
                                rowBusyId === appointment.id || !selectedSlotId || slotsLoading
                              }
                              onClick={() => void handleRescheduleAppointment(appointment)}
                              className="inline-flex min-h-9 items-center rounded-nt-control bg-nt-tenant-brand px-3 text-xs font-semibold text-nt-tenant-brand-contrast disabled:opacity-60"
                            >
                              Xác nhận đổi khung giờ
                            </button>
                            <button
                              type="button"
                              onClick={() => setActiveRowAction(null)}
                              className="inline-flex min-h-9 items-center rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-xs font-semibold text-nt-ink hover:bg-nt-well"
                            >
                              Đóng
                            </button>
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
          </div>
        </div>
      </div>
    </div>
  );
}
