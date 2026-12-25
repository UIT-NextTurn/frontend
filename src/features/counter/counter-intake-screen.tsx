'use client';

import { MapPin, RefreshCw } from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { CardListSkeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

import {
  CounterAppointmentIntakePanel,
  type AppointmentPanelState,
} from './counter-appointment-intake-panel';
import { CounterAppointmentLookupList } from './counter-appointment-lookup-list';
import { CounterWalkInIntakePanel } from './counter-walk-in-intake-panel';
import { fetchCounterServices } from './counter-api';
import {
  checkInDeskAppointment,
  fetchCounterAppointments,
  fetchCounterReceptionPoints,
} from './counter-intake-api';
import {
  DESK_MISSING_RECEPTION_POINT_MESSAGE,
  type CounterReceptionPoint,
} from './counter-intake.schema';
import {
  buildDeskAppointmentPayload,
  readCounterIntakeError,
  readIntakeErrorMetaString,
  resolveActiveReceptionPoint,
  resolveLateCheckInServiceId,
  selectActiveReceptionPoints,
  type DeskAppointmentAttemptReference,
} from './counter-intake-view';
import { resolveCounterErrorMessage, selectActiveServices } from './counter-queue-view';
import {
  readRememberedReceptionPointId,
  writeRememberedReceptionPointId,
} from './counter-reception-storage';
import { isAbortError } from './counter-request';
import type { CounterAppointment, CounterService, CounterTicket } from './counter-snapshot.schema';

type IntakeTab = 'appointment' | 'walkin';

const APPOINTMENT_CHECKIN_RULE_ERROR_CODES = new Set([
  'SERVICE_MISMATCH_WITH_RECEPTION',
  'APPT_001',
  'APPT_013',
]);

interface IssuedNotice {
  kind: IntakeTab;
  ticket: CounterTicket;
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
  const [lastAppointmentAttempt, setLastAppointmentAttempt] =
    useState<DeskAppointmentAttemptReference | null>(null);
  const [appointmentFieldError, setAppointmentFieldError] = useState<string | null>(null);
  const [appointmentPanel, setAppointmentPanel] = useState<AppointmentPanelState | null>(null);
  const [walkInServiceId, setWalkInServiceId] = useState('');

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
  };

  const handleAppointmentFailure = (caught: unknown, attempt: DeskAppointmentAttemptReference) => {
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

  const applyUpdatedAppointment = (updated: CounterAppointment) => {
    setAppointments((previous) => {
      const exists = previous.some((appointment) => appointment.id === updated.id);
      if (!exists) {
        return [...previous, updated];
      }
      return previous.map((appointment) => (appointment.id === updated.id ? updated : appointment));
    });
  };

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
                <Button
                  ref={(element) => {
                    tabRefs.current.appointment = element;
                  }}
                  id="intake-tab-appointment"
                  type="button"
                  variant="ghost"
                  size="sm"
                  role="tab"
                  aria-selected={activeTab === 'appointment'}
                  aria-controls="intake-panel-appointment"
                  tabIndex={activeTab === 'appointment' ? 0 : -1}
                  onClick={() => selectIntakeTab('appointment')}
                  onKeyDown={handleIntakeTabKeyDown}
                  className={cn(
                    'text-xs',
                    activeTab === 'appointment'
                      ? 'bg-nt-surface text-nt-ink shadow-xs hover:bg-nt-surface'
                      : 'text-nt-ink-muted hover:text-nt-ink'
                  )}
                >
                  Lịch hẹn
                </Button>
                <Button
                  ref={(element) => {
                    tabRefs.current.walkin = element;
                  }}
                  id="intake-tab-walkin"
                  type="button"
                  variant="ghost"
                  size="sm"
                  role="tab"
                  aria-selected={activeTab === 'walkin'}
                  aria-controls="intake-panel-walkin"
                  tabIndex={activeTab === 'walkin' ? 0 : -1}
                  onClick={() => selectIntakeTab('walkin')}
                  onKeyDown={handleIntakeTabKeyDown}
                  className={cn(
                    'text-xs',
                    activeTab === 'walkin'
                      ? 'bg-nt-surface text-nt-ink shadow-xs hover:bg-nt-surface'
                      : 'text-nt-ink-muted hover:text-nt-ink'
                  )}
                >
                  Khách vãng lai
                </Button>
              </div>

              <div
                role="tabpanel"
                id="intake-panel-appointment"
                aria-labelledby="intake-tab-appointment"
                tabIndex={0}
                hidden={activeTab !== 'appointment'}
                className="space-y-3"
              >
                <CounterAppointmentIntakePanel
                  selectedPoint={selectedPoint}
                  appointmentInput={appointmentInput}
                  onAppointmentInputChange={setAppointmentInput}
                  isSubmitting={isSubmittingAppointment}
                  fieldError={appointmentFieldError}
                  panel={appointmentPanel}
                  onSubmit={handleAppointmentFormSubmit}
                  onRetry={handleRetryAppointment}
                  onSwitchToWalkIn={handleSwitchToWalkIn}
                  onReloadReceptionPoints={() => void loadReceptionPoints()}
                />
              </div>

              <div
                role="tabpanel"
                id="intake-panel-walkin"
                aria-labelledby="intake-tab-walkin"
                tabIndex={0}
                hidden={activeTab !== 'walkin'}
                className="space-y-3"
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
              </div>
            </section>

            <CounterAppointmentLookupList
              tenantSlug={tenantSlug}
              appointments={appointments}
              isLoadingAppointments={isLoadingAppointments}
              appointmentsError={appointmentsError}
              selectedPoint={selectedPoint}
              isSubmittingAppointment={isSubmittingAppointment}
              onRefreshAppointments={() => void loadAppointments()}
              onRowCheckIn={handleRowAppointmentCheckIn}
              onAppointmentUpdated={applyUpdatedAppointment}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
