'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MapPin, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { CardListSkeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { usePortalSessionGuard } from '@/features/auth/portal-session-guard';
import { DEFAULT_TENANT_TIMEZONE, toTenantWorkDate } from '@/lib/bff/server-clock';

import {
  CounterAppointmentIntakePanel,
  type AppointmentPanelState,
} from './counter-appointment-intake-panel';
import {
  CounterAppointmentLookupList,
  type ReassignAppointmentOutcome,
} from './counter-appointment-lookup-list';
import { evaluateCounterReservations } from './counter-appointment-reservation';
import { CounterSessionExpiredCard } from './counter-session-expired-card';
import { CounterWalkInIntakePanel } from './counter-walk-in-intake-panel';
import { fetchCounterServices, fetchCounterSnapshot } from './counter-api';
import {
  checkInDeskAppointment,
  fetchCounterAppointments,
  fetchCounterReceptionPoints,
  immediateIntakeAppointment,
  reassignAppointmentServicePoint,
  type CounterAppointmentsResult,
} from './counter-intake-api';
import { COUNTER_INTAKE_CONFLICT_FALLBACK, IMMEDIATE_INTAKE_COPY } from './counter-intake-copy';
import {
  DESK_MISSING_RECEPTION_POINT_MESSAGE,
  type CounterReceptionPoint,
} from './counter-intake.schema';
import {
  buildDeskAppointmentPayload,
  canImmediateIntakeAppointment,
  filterTodayCounterAppointments,
  findMatchingAppointmentByInput,
  isCounterConcurrencyConflict,
  listEligibleReassignmentServicePoints,
  readCounterIntakeError,
  readIntakeErrorMetaString,
  resolveActiveReceptionPoint,
  resolveAppointedServicePointAvailability,
  resolveLateCheckInServiceId,
  selectActiveReceptionPoints,
  type DeskAppointmentAttemptReference,
} from './counter-intake-view';
import { resolveCounterErrorMessage, selectActiveServices } from './counter-queue-view';
import {
  readRememberedReceptionPointId,
  writeRememberedReceptionPointId,
} from './counter-reception-storage';
import type {
  CounterAppointment,
  CounterService,
  CounterServicePointLoad,
  CounterSnapshot,
  CounterTicket,
} from './counter-snapshot.schema';
import type { ReassignAppointmentProviderRequest } from './counter-transition.schema';

type IntakeTab = 'appointment' | 'walkin';

const counterIntakeQueryKeys = {
  receptionPoints: (tenantCode: string) =>
    ['counter', 'intake', tenantCode, 'reception-points'] as const,
  services: (tenantCode: string) => ['counter', 'intake', tenantCode, 'services'] as const,
  appointments: (tenantCode: string) => ['counter', 'intake', tenantCode, 'appointments'] as const,
  snapshot: (tenantCode: string) => ['counter', 'intake', tenantCode, 'snapshot'] as const,
  servicePointsByService: (tenantCode: string, serviceIds: readonly string[]) =>
    ['counter', 'intake', tenantCode, 'service-points-by-service', serviceIds] as const,
};

const SNAPSHOT_REFRESH_INTERVAL_MS = 10_000;

const EMPTY_RECEPTION_POINTS: CounterReceptionPoint[] = [];
const EMPTY_SERVICES: CounterService[] = [];
const EMPTY_APPOINTMENTS: CounterAppointment[] = [];
const EMPTY_SERVICE_POINTS: CounterServicePointLoad[] = [];
const EMPTY_TICKETS: CounterTicket[] = [];

const APPOINTMENT_CHECKIN_RULE_ERROR_CODES = new Set([
  'SERVICE_MISMATCH_WITH_RECEPTION',
  'APPT_001',
  'APPT_013',
]);

interface IssuedNotice {
  kind: IntakeTab | 'immediate';
  ticket: CounterTicket;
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
  const queryClient = useQueryClient();
  const {
    isSessionExpired: guardSessionExpired,
    markSessionExpired,
    clearSessionExpired,
  } = usePortalSessionGuard();
  const scopeKey = `${tenantCode}:${userId}`;
  const [manualSessionExpired, setManualSessionExpired] = useState(false);
  const [clearedErrorAt, setClearedErrorAt] = useState(0);
  const [selectionState, setSelectionState] = useState<{
    scopeKey: string;
    pointId: string | null;
  }>(() => ({
    scopeKey,
    pointId: readRememberedReceptionPointId(tenantCode, userId),
  }));
  const [activeTab, setActiveTab] = useState<IntakeTab>('appointment');
  const [issuedNotice, setIssuedNotice] = useState<IssuedNotice | null>(null);

  const [appointmentInput, setAppointmentInput] = useState('');
  const [isSubmittingAppointment, setIsSubmittingAppointment] = useState(false);
  const [isSubmittingImmediateIntake, setIsSubmittingImmediateIntake] = useState(false);
  const [isReassigning, setIsReassigning] = useState(false);
  const [conflictBanner, setConflictBanner] = useState<string | null>(null);
  const [reassignmentNotice, setReassignmentNotice] = useState<string | null>(null);
  const [lastAppointmentAttempt, setLastAppointmentAttempt] =
    useState<DeskAppointmentAttemptReference | null>(null);
  const [appointmentFieldError, setAppointmentFieldError] = useState<string | null>(null);
  const [appointmentPanel, setAppointmentPanel] = useState<AppointmentPanelState | null>(null);
  const [walkInServiceId, setWalkInServiceId] = useState('');
  const mutationInFlightRef = useRef(false);

  const queriesEnabled = !guardSessionExpired && !manualSessionExpired;

  const receptionPointsQuery = useQuery<CounterReceptionPoint[], Error>({
    queryKey: counterIntakeQueryKeys.receptionPoints(tenantCode),
    queryFn: ({ signal }) => fetchCounterReceptionPoints(signal),
    enabled: queriesEnabled,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const servicesQuery = useQuery<CounterService[], Error>({
    queryKey: counterIntakeQueryKeys.services(tenantCode),
    queryFn: ({ signal }) => fetchCounterServices(signal),
    enabled: queriesEnabled,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const appointmentsQuery = useQuery<CounterAppointmentsResult, Error>({
    queryKey: counterIntakeQueryKeys.appointments(tenantCode),
    queryFn: ({ signal }) => fetchCounterAppointments(signal),
    enabled: queriesEnabled,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const snapshotQuery = useQuery<CounterSnapshot, Error>({
    queryKey: counterIntakeQueryKeys.snapshot(tenantCode),
    queryFn: ({ signal }) => fetchCounterSnapshot(null, signal),
    enabled: queriesEnabled,
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval: queriesEnabled ? SNAPSHOT_REFRESH_INTERVAL_MS : false,
  });

  const receptionPoints = receptionPointsQuery.data ?? EMPTY_RECEPTION_POINTS;
  const services = servicesQuery.data ?? EMPTY_SERVICES;
  const appointments = appointmentsQuery.data?.appointments ?? EMPTY_APPOINTMENTS;
  const tenantTimeZone =
    appointmentsQuery.data?.tenantTimeZone ??
    snapshotQuery.data?.tenantTimeZone ??
    DEFAULT_TENANT_TIMEZONE;

  const activeReceptionPoints = useMemo(
    () => selectActiveReceptionPoints(receptionPoints),
    [receptionPoints]
  );

  const candidatePointId =
    selectionState.scopeKey === scopeKey
      ? selectionState.pointId
      : readRememberedReceptionPointId(tenantCode, userId);

  const selectedPoint = useMemo(() => {
    if (!receptionPointsQuery.isSuccess) {
      return null;
    }
    return resolveActiveReceptionPoint(candidatePointId, receptionPoints);
  }, [candidatePointId, receptionPoints, receptionPointsQuery.isSuccess]);

  const selectedPointId = selectedPoint?.id ?? null;

  useEffect(() => {
    if (receptionPointsQuery.isSuccess && candidatePointId && !selectedPoint) {
      writeRememberedReceptionPointId(tenantCode, userId, null);
    }
  }, [candidatePointId, receptionPointsQuery.isSuccess, selectedPoint, tenantCode, userId]);

  const scopedServiceId = selectedPoint?.serviceId?.trim() || null;

  const matchedAppointment = useMemo(
    () => findMatchingAppointmentByInput(appointmentInput, appointments),
    [appointmentInput, appointments]
  );

  const todayWorkDate = toTenantWorkDate(undefined, tenantTimeZone);
  const workloadServiceIds = useMemo(() => {
    const ids = new Set<string>();
    if (scopedServiceId) {
      ids.add(scopedServiceId);
    }
    const matchedServiceId = matchedAppointment?.serviceId?.trim();
    if (matchedServiceId) {
      ids.add(matchedServiceId);
    }
    const todayAppointments = filterTodayCounterAppointments(appointments, todayWorkDate);
    for (const appointment of todayAppointments) {
      if (appointment.status !== 'CONFIRMED') {
        continue;
      }
      const serviceId = appointment.serviceId?.trim();
      if (serviceId) {
        ids.add(serviceId);
      }
    }
    return Array.from(ids).sort();
  }, [appointments, matchedAppointment?.serviceId, scopedServiceId, todayWorkDate]);

  const servicePointWorkloadsQuery = useQuery<Record<string, CounterServicePointLoad[]>, Error>({
    queryKey: counterIntakeQueryKeys.servicePointsByService(tenantCode, workloadServiceIds),
    queryFn: async ({ signal }) => {
      const entries = await Promise.all(
        workloadServiceIds.map(async (serviceId) => {
          const snapshot = await fetchCounterSnapshot(serviceId, signal);
          return [serviceId, snapshot.board.servicePoints] as const;
        })
      );
      return Object.fromEntries(entries);
    },
    enabled: queriesEnabled && workloadServiceIds.length > 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval:
      queriesEnabled && workloadServiceIds.length > 0 ? SNAPSHOT_REFRESH_INTERVAL_MS : false,
  });

  const hasQuery401 =
    (receptionPointsQuery.errorUpdatedAt > clearedErrorAt &&
      readCounterIntakeError(receptionPointsQuery.error)?.status === 401) ||
    (servicesQuery.errorUpdatedAt > clearedErrorAt &&
      readCounterIntakeError(servicesQuery.error)?.status === 401) ||
    (appointmentsQuery.errorUpdatedAt > clearedErrorAt &&
      readCounterIntakeError(appointmentsQuery.error)?.status === 401) ||
    (snapshotQuery.errorUpdatedAt > clearedErrorAt &&
      readCounterIntakeError(snapshotQuery.error)?.status === 401) ||
    (servicePointWorkloadsQuery.errorUpdatedAt > clearedErrorAt &&
      readCounterIntakeError(servicePointWorkloadsQuery.error)?.status === 401);

  const sessionExpired = guardSessionExpired || manualSessionExpired || hasQuery401;

  useEffect(() => {
    if (hasQuery401) {
      markSessionExpired();
    }
  }, [hasQuery401, markSessionExpired]);

  const servicePointsByServiceId = useMemo(
    () => servicePointWorkloadsQuery.data ?? {},
    [servicePointWorkloadsQuery.data]
  );
  const servicePoints = snapshotQuery.data?.board.servicePoints ?? EMPTY_SERVICE_POINTS;
  const snapshotTickets = snapshotQuery.data?.tickets ?? EMPTY_TICKETS;
  const snapshotLoaded = snapshotQuery.isSuccess && snapshotQuery.data !== undefined;
  const snapshotNowMs = useMemo(() => {
    const serverTime = snapshotQuery.data?.serverTimeUtc;
    if (serverTime) {
      const parsed = Date.parse(serverTime);
      if (Number.isFinite(parsed)) {
        return parsed;
      }
    }
    return snapshotQuery.dataUpdatedAt > 0 ? snapshotQuery.dataUpdatedAt : 0;
  }, [snapshotQuery.data?.serverTimeUtc, snapshotQuery.dataUpdatedAt]);
  const reservationEvaluation = useMemo(
    () =>
      evaluateCounterReservations({
        appointments:
          appointments.length > 0 ? appointments : (snapshotQuery.data?.appointments ?? []),
        services,
        tickets: snapshotTickets,
        nowMs: snapshotNowMs,
        timeZone: tenantTimeZone,
      }),
    [
      appointments,
      services,
      snapshotQuery.data?.appointments,
      snapshotTickets,
      snapshotNowMs,
      tenantTimeZone,
    ]
  );
  const isLoadingPoints = receptionPointsQuery.isFetching;
  const isLoadingAppointments = appointmentsQuery.isFetching;
  const pointsError =
    receptionPointsQuery.error && receptionPointsQuery.errorUpdatedAt > clearedErrorAt
      ? resolveCounterErrorMessage(
          receptionPointsQuery.error,
          'Không thể tải danh sách Điểm tiếp đón. Vui lòng thử lại.'
        )
      : null;
  const servicesError =
    servicesQuery.error && servicesQuery.errorUpdatedAt > clearedErrorAt
      ? resolveCounterErrorMessage(
          servicesQuery.error,
          'Không thể tải danh mục dịch vụ. Vui lòng thử lại.'
        )
      : null;
  const appointmentsError =
    appointmentsQuery.error && appointmentsQuery.errorUpdatedAt > clearedErrorAt
      ? resolveCounterErrorMessage(
          appointmentsQuery.error,
          'Không thể tải danh sách lịch hẹn. Vui lòng thử lại.'
        )
      : null;

  const activeServices = useMemo(() => selectActiveServices(services), [services]);

  const loadReceptionPoints = () => receptionPointsQuery.refetch();
  const loadServices = () => servicesQuery.refetch();
  const loadAppointments = () => appointmentsQuery.refetch();
  const loadSnapshot = () =>
    Promise.all([
      snapshotQuery.refetch(),
      ...(workloadServiceIds.length > 0 ? [servicePointWorkloadsQuery.refetch()] : []),
    ]);

  const handleRetrySession = () => {
    setManualSessionExpired(false);
    setClearedErrorAt(
      Math.max(
        Date.now(),
        receptionPointsQuery.errorUpdatedAt,
        servicesQuery.errorUpdatedAt,
        appointmentsQuery.errorUpdatedAt,
        snapshotQuery.errorUpdatedAt,
        servicePointWorkloadsQuery.errorUpdatedAt
      )
    );
    clearSessionExpired();
    void Promise.all([
      receptionPointsQuery.refetch(),
      servicesQuery.refetch(),
      appointmentsQuery.refetch(),
      snapshotQuery.refetch(),
      ...(workloadServiceIds.length > 0 ? [servicePointWorkloadsQuery.refetch()] : []),
    ]);
  };

  const handleSelectReceptionPoint = (value: string) => {
    const nextId = value.trim() || null;
    setSelectionState({ scopeKey, pointId: nextId });
    writeRememberedReceptionPointId(tenantCode, userId, nextId);
    setIssuedNotice(null);
    setAppointmentPanel(null);
    setAppointmentFieldError(null);
  };

  const handleAppointmentFailure = (caught: unknown, attempt: DeskAppointmentAttemptReference) => {
    const info = readCounterIntakeError(caught);
    if (info?.status === 401) {
      setManualSessionExpired(true);
      markSessionExpired();
      return;
    }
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
        currentDateTime: readIntakeErrorMetaString(info?.meta, 'currentDateTime'),
        slotStart: readIntakeErrorMetaString(info?.meta, 'slotStart'),
        slotStartAt: readIntakeErrorMetaString(info?.meta, 'slotStartAt'),
        earliestCheckInAt: readIntakeErrorMetaString(info?.meta, 'earliestCheckInAt'),
        latestCheckInAt: readIntakeErrorMetaString(info?.meta, 'latestCheckInAt'),
      });
      return;
    }
    if (code === 'TICKET_013') {
      setAppointmentPanel({
        kind: 'late',
        message: info?.message ?? 'Lịch hẹn đã quá khung giờ check-in.',
        currentDateTime: readIntakeErrorMetaString(info?.meta, 'currentDateTime'),
        slotStart: readIntakeErrorMetaString(info?.meta, 'slotStart'),
        slotStartAt: readIntakeErrorMetaString(info?.meta, 'slotStartAt'),
        earliestCheckInAt: readIntakeErrorMetaString(info?.meta, 'earliestCheckInAt'),
        latestCheckInAt: readIntakeErrorMetaString(info?.meta, 'latestCheckInAt'),
        serviceId: resolveLateCheckInServiceId(
          readIntakeErrorMetaString(info?.meta, 'serviceId'),
          attempt,
          appointments
        ),
      });
      return;
    }
    const fieldMessage = info?.fieldErrors?.appointmentId ?? info?.fieldErrors?.qrToken;
    if (fieldMessage) {
      setAppointmentFieldError(fieldMessage);
      return;
    }
    const isRuleError =
      (code !== undefined && APPOINTMENT_CHECKIN_RULE_ERROR_CODES.has(code)) ||
      info?.status === 400 ||
      info?.status === 409;
    if (isRuleError) {
      setAppointmentPanel({
        kind: 'rule_error',
        message: resolveCounterErrorMessage(
          caught,
          'Không thể check-in lịch hẹn. Vui lòng thử lại.'
        ),
        slotStart: readIntakeErrorMetaString(info?.meta, 'slotStart'),
        earliestCheckInAt: readIntakeErrorMetaString(info?.meta, 'earliestCheckInAt'),
      });
      return;
    }
    setAppointmentPanel({
      kind: 'general',
      message: resolveCounterErrorMessage(caught, 'Không thể check-in lịch hẹn. Vui lòng thử lại.'),
    });
  };

  const submitAppointmentAttempt = async (
    attempt: DeskAppointmentAttemptReference,
    pointId: string
  ) => {
    if (mutationInFlightRef.current) {
      return;
    }
    mutationInFlightRef.current = true;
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
      handleAppointmentFailure(caught, attempt);
    } finally {
      mutationInFlightRef.current = false;
      setIsSubmittingAppointment(false);
    }
  };

  const handleAppointmentFormSubmit = async (validatedInput: string) => {
    setAppointmentFieldError(null);
    setAppointmentPanel(null);
    if (!selectedPoint) {
      setAppointmentPanel({
        kind: 'general',
        message: DESK_MISSING_RECEPTION_POINT_MESSAGE,
      });
      return;
    }
    await submitAppointmentAttempt(buildDeskAppointmentPayload(validatedInput), selectedPoint.id);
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

  const applyUpdatedAppointment = (updated: CounterAppointment) => {
    queryClient.setQueryData<CounterAppointmentsResult>(
      counterIntakeQueryKeys.appointments(tenantCode),
      (previous) => {
        const currentAppointments = previous?.appointments ?? EMPTY_APPOINTMENTS;
        const currentTimeZone = previous?.tenantTimeZone ?? tenantTimeZone;
        const exists = currentAppointments.some((appointment) => appointment.id === updated.id);
        return {
          tenantTimeZone: currentTimeZone,
          appointments: exists
            ? currentAppointments.map((appointment) =>
                appointment.id === updated.id ? updated : appointment
              )
            : [...currentAppointments, updated],
        };
      }
    );
  };

  const matchedServiceId = matchedAppointment?.serviceId?.trim() || '';
  const matchedServicePoints = matchedServiceId
    ? (servicePointsByServiceId[matchedServiceId] ?? EMPTY_SERVICE_POINTS)
    : EMPTY_SERVICE_POINTS;
  const matchedSnapshotLoaded = Boolean(
    matchedServiceId &&
    Object.prototype.hasOwnProperty.call(servicePointsByServiceId, matchedServiceId)
  );
  const matchedAvailability = useMemo(
    () =>
      matchedAppointment
        ? resolveAppointedServicePointAvailability(
            matchedAppointment,
            matchedServicePoints,
            reservationEvaluation,
            matchedSnapshotLoaded
          )
        : null,
    [matchedAppointment, matchedServicePoints, matchedSnapshotLoaded, reservationEvaluation]
  );
  const matchedEligibleServicePoints = useMemo(
    () =>
      matchedAvailability
        ? listEligibleReassignmentServicePoints(
            matchedServicePoints,
            reservationEvaluation,
            matchedAvailability.providerId
          )
        : [],
    [matchedAvailability, matchedServicePoints, reservationEvaluation]
  );
  const matchedImmediateEligibility = useMemo(
    () =>
      matchedAppointment && matchedAvailability
        ? canImmediateIntakeAppointment(
            matchedAppointment,
            matchedAvailability,
            matchedEligibleServicePoints,
            selectedPoint,
            matchedSnapshotLoaded
          )
        : null,
    [
      matchedAppointment,
      matchedAvailability,
      matchedEligibleServicePoints,
      matchedSnapshotLoaded,
      selectedPoint,
    ]
  );

  const handleReassignAppointment = async (
    appointment: CounterAppointment,
    input: ReassignAppointmentProviderRequest
  ): Promise<ReassignAppointmentOutcome> => {
    if (mutationInFlightRef.current) {
      return { ok: false, error: 'Đang xử lý thao tác khác. Vui lòng đợi hoàn tất.' };
    }
    mutationInFlightRef.current = true;
    setIsReassigning(true);
    setConflictBanner(null);
    setReassignmentNotice(null);
    try {
      const updated = await reassignAppointmentServicePoint(appointment.id, input);
      applyUpdatedAppointment(updated);
      setReassignmentNotice(`Đã chuyển Điểm phục vụ cho lịch hẹn ${appointment.appointmentCode}.`);
      void Promise.all([loadAppointments(), loadSnapshot()]);
      return { ok: true };
    } catch (caught) {
      const info = readCounterIntakeError(caught);
      if (info?.status === 401) {
        setManualSessionExpired(true);
        markSessionExpired();
      }
      const isConflict = isCounterConcurrencyConflict(info);
      const message = resolveCounterErrorMessage(
        caught,
        isConflict
          ? COUNTER_INTAKE_CONFLICT_FALLBACK
          : 'Không thể chuyển Điểm phục vụ cho lịch hẹn. Vui lòng thử lại.'
      );
      if (isConflict) {
        setConflictBanner(message);
        void Promise.all([loadSnapshot(), loadAppointments()]);
        return { ok: false, error: null };
      }
      return { ok: false, error: message };
    } finally {
      mutationInFlightRef.current = false;
      setIsReassigning(false);
    }
  };

  const handleImmediateIntake = async (appointment: CounterAppointment) => {
    if (!selectedPoint) {
      setAppointmentPanel({
        kind: 'general',
        message: DESK_MISSING_RECEPTION_POINT_MESSAGE,
      });
      return;
    }
    if (mutationInFlightRef.current) {
      return;
    }
    mutationInFlightRef.current = true;
    setIsSubmittingImmediateIntake(true);
    setConflictBanner(null);
    setReassignmentNotice(null);
    setAppointmentPanel(null);
    setAppointmentFieldError(null);
    setIssuedNotice(null);
    const providerId = appointment.requestedProviderId?.trim();
    const attempt: DeskAppointmentAttemptReference = { appointmentId: appointment.id };
    setLastAppointmentAttempt(attempt);
    try {
      const ticket = await immediateIntakeAppointment({
        appointmentId: appointment.id,
        receptionPointId: selectedPoint.id,
        ...(providerId ? { providerId } : { autoRoute: true }),
      });
      setIssuedNotice({ kind: 'immediate', ticket });
      setAppointmentInput('');
      void Promise.all([loadAppointments(), loadSnapshot()]);
    } catch (caught) {
      const info = readCounterIntakeError(caught);
      if (info?.status === 401) {
        setManualSessionExpired(true);
        markSessionExpired();
        return;
      }
      if (isCounterConcurrencyConflict(info)) {
        setConflictBanner(resolveCounterErrorMessage(caught, COUNTER_INTAKE_CONFLICT_FALLBACK));
        void Promise.all([loadSnapshot(), loadAppointments()]);
        return;
      }
      handleAppointmentFailure(caught, attempt);
    } finally {
      mutationInFlightRef.current = false;
      setIsSubmittingImmediateIntake(false);
    }
  };

  if (sessionExpired) {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-nt-paper" data-testid="counter-intake-screen">
        <CounterSessionExpiredCard tenantCode={tenantCode} onRetry={handleRetrySession} />
      </div>
    );
  }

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
              <Select
                id="intake-reception-point"
                aria-label="Điểm tiếp đón"
                value={selectedPointId ?? ''}
                onChange={(event) => handleSelectReceptionPoint(event.target.value)}
                disabled={isLoadingPoints || activeReceptionPoints.length === 0}
                className="min-h-10 w-auto min-w-[220px] px-3 py-2"
              >
                <option value="">Chọn Điểm tiếp đón</option>
                {activeReceptionPoints.map((point) => (
                  <option key={point.id} value={point.id}>
                    {point.pointName}
                    {point.locationLabel ? ` — ${point.locationLabel}` : ''}
                  </option>
                ))}
              </Select>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void loadReceptionPoints()}
              disabled={isLoadingPoints}
              className="gap-1.5 bg-nt-surface text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Làm mới</span>
            </Button>
          </div>
        </div>

        {isLoadingPoints ? (
          <CardListSkeleton
            count={1}
            itemHeightClassName="h-9"
            surface="bare"
            compact
            label="Đang tải danh sách Điểm tiếp đón..."
            className="mt-2"
          />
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
          {conflictBanner ? (
            <Alert variant="destructive" role="alert" data-testid="intake-conflict-banner">
              <AlertTitle>Cần kiểm tra lại trạng thái Điểm phục vụ</AlertTitle>
              <AlertDescription>{conflictBanner}</AlertDescription>
            </Alert>
          ) : null}

          {reassignmentNotice ? (
            <Alert variant="success" role="status" data-testid="intake-reassignment-notice">
              <AlertTitle>Đã cập nhật Điểm phục vụ</AlertTitle>
              <AlertDescription>{reassignmentNotice}</AlertDescription>
            </Alert>
          ) : null}

          {issuedNotice ? (
            <Alert variant="success" role="status" data-testid="intake-issued-ticket">
              <AlertTitle>
                {issuedNotice.kind === 'immediate'
                  ? IMMEDIATE_INTAKE_COPY.successTitle
                  : issuedNotice.kind === 'appointment'
                    ? 'Đã check-in lịch hẹn'
                    : 'Đã phát hành phiếu vãng lai'}
              </AlertTitle>
              <AlertDescription>
                Phiếu thứ tự{' '}
                <strong className="font-tabular">{issuedNotice.ticket.ticketCode}</strong> —{' '}
                {issuedNotice.ticket.serviceName ?? 'Dịch vụ tại quầy'}
                {issuedNotice.kind === 'immediate' ? ' (Đang phục vụ)' : ''}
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
                  <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                    <span>{servicesError}</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void loadServices()}
                      disabled={servicesQuery.isFetching}
                      className="gap-1.5 bg-nt-surface text-xs"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Thử lại</span>
                    </Button>
                  </AlertDescription>
                </Alert>
              ) : null}

              <Tabs
                value={activeTab}
                onValueChange={(nextValue) => {
                  if (nextValue === 'appointment' || nextValue === 'walkin') {
                    setActiveTab(nextValue);
                  }
                }}
                className="space-y-3"
              >
                <TabsList
                  variant="segmented"
                  aria-label="Hình thức tiếp nhận"
                  className="grid w-full grid-cols-2 gap-1"
                >
                  <TabsTrigger
                    variant="segmented"
                    value="appointment"
                    id="intake-tab-appointment"
                    aria-controls="intake-panel-appointment"
                    className="text-xs"
                  >
                    Lịch hẹn
                  </TabsTrigger>
                  <TabsTrigger
                    variant="segmented"
                    value="walkin"
                    id="intake-tab-walkin"
                    aria-controls="intake-panel-walkin"
                    className="text-xs"
                  >
                    Khách vãng lai
                  </TabsTrigger>
                </TabsList>

                <TabsContent
                  value="appointment"
                  id="intake-panel-appointment"
                  aria-labelledby="intake-tab-appointment"
                  forceMount
                  hidden={activeTab !== 'appointment'}
                  className="space-y-3 data-[state=inactive]:hidden"
                >
                  <CounterAppointmentIntakePanel
                    selectedPoint={selectedPoint}
                    appointmentInput={appointmentInput}
                    onAppointmentInputChange={setAppointmentInput}
                    isSubmitting={isSubmittingAppointment}
                    fieldError={appointmentFieldError}
                    panel={appointmentPanel}
                    matchedAppointment={matchedAppointment}
                    matchedAvailability={matchedAvailability}
                    eligibleServicePoints={matchedEligibleServicePoints}
                    immediateEligibility={matchedImmediateEligibility}
                    isImmediateIntakeBusy={isSubmittingImmediateIntake}
                    isReassigning={isReassigning}
                    onImmediateIntake={(appointment) => void handleImmediateIntake(appointment)}
                    onReassignAppointment={handleReassignAppointment}
                    onSubmit={handleAppointmentFormSubmit}
                    onRetry={handleRetryAppointment}
                    onSwitchToWalkIn={handleSwitchToWalkIn}
                    onReloadReceptionPoints={() => void loadReceptionPoints()}
                  />
                </TabsContent>

                <TabsContent
                  value="walkin"
                  id="intake-panel-walkin"
                  aria-labelledby="intake-tab-walkin"
                  forceMount
                  hidden={activeTab !== 'walkin'}
                  className="space-y-3 data-[state=inactive]:hidden"
                >
                  <CounterWalkInIntakePanel
                    tenantSlug={tenantSlug}
                    selectedPoint={selectedPoint}
                    scopedServiceId={scopedServiceId}
                    activeServices={activeServices}
                    serviceId={walkInServiceId}
                    onServiceChange={setWalkInServiceId}
                    onIssued={(ticket) => setIssuedNotice({ kind: 'walkin', ticket })}
                    onSubmissionStart={() => setIssuedNotice(null)}
                    onReloadReceptionPoints={() => void loadReceptionPoints()}
                  />
                </TabsContent>
              </Tabs>
            </section>

            <CounterAppointmentLookupList
              tenantSlug={tenantSlug}
              tenantTimeZone={tenantTimeZone}
              appointments={appointments}
              isLoadingAppointments={isLoadingAppointments}
              appointmentsError={appointmentsError}
              selectedPoint={selectedPoint}
              isSubmittingAppointment={isSubmittingAppointment}
              servicePoints={servicePoints}
              servicePointsByServiceId={servicePointsByServiceId}
              reservationEvaluation={reservationEvaluation}
              snapshotLoaded={snapshotLoaded}
              isImmediateIntakeBusy={isSubmittingImmediateIntake}
              isReassigning={isReassigning}
              onRefreshAppointments={() => {
                void loadAppointments();
                void loadSnapshot();
              }}
              onRowCheckIn={handleRowAppointmentCheckIn}
              onImmediateIntake={(appointment) => void handleImmediateIntake(appointment)}
              onReassignAppointment={handleReassignAppointment}
              onAppointmentUpdated={applyUpdatedAppointment}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
