'use client';

import { AlertTriangle, CalendarClock, Info, RefreshCw, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { CardListSkeleton } from '@/components/ui/skeleton';
import {
  BookingApiError,
  fetchAvailableSlots,
  fetchMonthSlotAvailability,
  fetchSpecialistDirectory,
  sendDelegatedBookingOtp,
  verifyDelegatedBookingOtp,
} from '@/features/booking/booking-client';
import { BookingDatePicker } from '@/features/booking/booking-date-picker';
import type {
  SpecialistDirectoryData,
  SpecialistDirectoryItem,
  TimeSlot,
} from '@/features/booking/booking.schema';
import {
  POOLED_SERVICE_POINT_LABEL,
  ServicePointDirectoryPicker,
} from '@/features/booking/service-point-picker';
import { filterEligibleTimeSlots, formatSlotTimeRange } from '@/features/booking/slot-filtering';
import { TimeSlotGrid } from '@/features/booking/time-slot-grid';
import { EmailOtpSheet, type EmailOtpSheetProps } from '@/features/customer-auth/email-otp-sheet';

import {
  AppointmentApiError,
  formatDeadlineExceededMessage,
  rescheduleAppointment,
  resolveAppointmentErrorMessage,
} from './appointment-api';
import { AppointmentPhoneVerificationForm } from './appointment-phone-verification-form';
import {
  type AppointmentPresentation,
  type AppointmentPublic,
  formatAppointmentDate,
  formatSlotRange,
} from './appointment.schema';

export interface RescheduleSlotPickerProps {
  open: boolean;
  tenantSlug: string;
  appointment: AppointmentPublic;
  presentation?: AppointmentPresentation;
  onClose: () => void;
  onRescheduled: (updated: AppointmentPublic) => void;
  onSendDelegatedOtp?: EmailOtpSheetProps['onSendOtp'];
  onVerifyDelegatedOtp?: EmailOtpSheetProps['onVerifyOtp'];
}

export const RESCHEDULE_NO_HOLD_NOTICE =
  'Khung giờ mới chỉ được giữ sau khi bạn nhấn xác nhận đổi lịch.';

type VerificationStep = 'idle' | 'delegated_otp' | 'phone';

interface DirectoryState {
  reloadKey: number;
  data: SpecialistDirectoryData | null;
  error: string | null;
}

interface SlotsState {
  fetchKey: string;
  slots: TimeSlot[];
  error: string | null;
}

interface MonthAvailabilityEntry {
  status: 'loading' | 'ready' | 'error';
  availableDates: ReadonlySet<string>;
}

function pickInitialDate(
  directory: SpecialistDirectoryData,
  servicePointId: string | null,
  preferredDate: string
): string | null {
  if (servicePointId === null) {
    if (directory.windowDates.includes(preferredDate)) {
      return preferredDate;
    }
    return directory.windowDates[0] ?? null;
  }

  const specialist = directory.specialists.find((sp) => sp.id === servicePointId);
  if (!specialist || specialist.availableDates.length === 0) {
    return null;
  }

  if (specialist.availableDates.includes(preferredDate)) {
    return preferredDate;
  }
  return specialist.availableDates[0] ?? null;
}

interface RescheduleSlotPickerContentProps {
  tenantSlug: string;
  appointment: AppointmentPublic;
  presentation: AppointmentPresentation;
  onClose: () => void;
  onRescheduled: (updated: AppointmentPublic) => void;
  onSendDelegatedOtp?: EmailOtpSheetProps['onSendOtp'];
  onVerifyDelegatedOtp?: EmailOtpSheetProps['onVerifyOtp'];
}

function RescheduleSlotPickerContent({
  tenantSlug,
  appointment,
  presentation,
  onClose,
  onRescheduled,
  onSendDelegatedOtp,
  onVerifyDelegatedOtp,
}: RescheduleSlotPickerContentProps) {
  const titleId = useId();
  const initialProviderId = appointment.requestedProviderId ?? null;

  const [directoryReloadKey, setDirectoryReloadKey] = useState<number>(0);
  const [directoryState, setDirectoryState] = useState<DirectoryState>({
    reloadKey: -1,
    data: null,
    error: null,
  });

  const [selectedServicePointId, setSelectedServicePointId] = useState<string | null>(
    initialProviderId
  );
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [visibleMonthOverride, setVisibleMonthOverride] = useState<string | null>(null);
  const [monthAvailability, setMonthAvailability] = useState<
    Record<string, MonthAvailabilityEntry>
  >({});
  const requestedMonthsRef = useRef<Set<string>>(new Set());
  const isMountedRef = useRef<boolean>(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const [slotsReloadKey, setSlotsReloadKey] = useState<number>(0);
  const [slotsState, setSlotsState] = useState<SlotsState>({
    fetchKey: '',
    slots: [],
    error: null,
  });

  const [selectedSlot, setSelectedSlot] = useState<TimeSlot | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [appt017Message, setAppt017Message] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [verificationStep, setVerificationStep] = useState<VerificationStep>('idle');

  const directory = directoryState.reloadKey === directoryReloadKey ? directoryState.data : null;
  const directoryError =
    directoryState.reloadKey === directoryReloadKey ? directoryState.error : null;
  const directoryLoading = directoryState.reloadKey !== directoryReloadKey;

  const activeSlotsFetchKey = selectedDate ? `${selectedDate}:${slotsReloadKey}` : null;
  const slotsLoading = activeSlotsFetchKey !== null && slotsState.fetchKey !== activeSlotsFetchKey;

  const firstWindowMonth = directory?.windowDates[0]?.slice(0, 7) ?? null;
  const activeVisibleMonth = useMemo(() => {
    if (!directory || directory.windowDates.length === 0) {
      return null;
    }
    const isMonthInWindow = (month: string) =>
      directory.windowDates.some((dateIso) => dateIso.startsWith(`${month}-`));
    if (visibleMonthOverride && isMonthInWindow(visibleMonthOverride)) {
      return visibleMonthOverride;
    }
    const selectedMonth = selectedDate?.slice(0, 7) ?? null;
    if (selectedMonth && isMonthInWindow(selectedMonth)) {
      return selectedMonth;
    }
    return firstWindowMonth;
  }, [directory, visibleMonthOverride, selectedDate, firstWindowMonth]);

  const activeMonthAvailability = activeVisibleMonth
    ? (monthAvailability[activeVisibleMonth] ?? null)
    : null;
  const availabilityLoading =
    Boolean(activeVisibleMonth) &&
    (!activeMonthAvailability || activeMonthAvailability.status === 'loading');
  const monthAvailableDates =
    activeMonthAvailability?.status === 'ready' ? activeMonthAvailability.availableDates : null;
  const slots = useMemo(
    () =>
      activeSlotsFetchKey !== null && slotsState.fetchKey === activeSlotsFetchKey
        ? slotsState.slots
        : [],
    [activeSlotsFetchKey, slotsState]
  );
  const slotsError =
    activeSlotsFetchKey !== null && slotsState.fetchKey === activeSlotsFetchKey
      ? slotsState.error
      : null;

  useEffect(() => {
    let isActive = true;

    fetchSpecialistDirectory(tenantSlug, appointment.serviceId)
      .then((data) => {
        if (!isActive) {
          return;
        }
        setDirectoryState({ reloadKey: directoryReloadKey, data, error: null });
        const initialDate = pickInitialDate(
          data,
          appointment.requestedProviderId ?? null,
          appointment.workDate
        );
        setSelectedDate(initialDate);
      })
      .catch((error: unknown) => {
        if (!isActive) {
          return;
        }
        setDirectoryState({
          reloadKey: directoryReloadKey,
          data: null,
          error:
            error instanceof BookingApiError
              ? error.message
              : 'Không thể tải danh sách điểm phục vụ. Vui lòng thử lại.',
        });
      });

    return () => {
      isActive = false;
    };
  }, [
    tenantSlug,
    appointment.serviceId,
    appointment.requestedProviderId,
    appointment.workDate,
    directoryReloadKey,
  ]);

  useEffect(() => {
    if (!selectedDate || !activeSlotsFetchKey) {
      return undefined;
    }

    let isActive = true;

    fetchAvailableSlots(tenantSlug, appointment.serviceId, selectedDate)
      .then((data) => {
        if (isActive) {
          setSlotsState({ fetchKey: activeSlotsFetchKey, slots: data, error: null });
        }
      })
      .catch((error: unknown) => {
        if (!isActive) {
          return;
        }
        if (error instanceof BookingApiError && error.errorCode === 'APPT_009') {
          setSlotsState({ fetchKey: activeSlotsFetchKey, slots: [], error: null });
          return;
        }
        setSlotsState({
          fetchKey: activeSlotsFetchKey,
          slots: [],
          error:
            error instanceof BookingApiError
              ? error.message
              : 'Không thể tải danh sách khung giờ. Vui lòng thử lại.',
        });
      });

    return () => {
      isActive = false;
    };
  }, [tenantSlug, appointment.serviceId, selectedDate, activeSlotsFetchKey]);

  useEffect(() => {
    if (!activeVisibleMonth) {
      return;
    }

    const requestKey = `${tenantSlug}:${appointment.serviceId}:${activeVisibleMonth}`;
    if (requestedMonthsRef.current.has(requestKey)) {
      return;
    }
    requestedMonthsRef.current.add(requestKey);

    const requestedMonth = activeVisibleMonth;
    setMonthAvailability((prev) => ({
      ...prev,
      [requestedMonth]: { status: 'loading', availableDates: new Set() },
    }));

    fetchMonthSlotAvailability(tenantSlug, appointment.serviceId, requestedMonth)
      .then((data) => {
        if (!isMountedRef.current) {
          return;
        }
        setMonthAvailability((prev) => ({
          ...prev,
          [requestedMonth]: {
            status: 'ready',
            availableDates: new Set(data.availableDates),
          },
        }));
      })
      .catch(() => {
        if (!isMountedRef.current) {
          return;
        }
        setMonthAvailability((prev) => ({
          ...prev,
          [requestedMonth]: { status: 'error', availableDates: new Set() },
        }));
      });
  }, [activeVisibleMonth, tenantSlug, appointment.serviceId]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting && verificationStep === 'idle') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isSubmitting, verificationStep, onClose]);

  const selectedSpecialist = useMemo<SpecialistDirectoryItem | null>(() => {
    if (!directory || !selectedServicePointId) {
      return null;
    }
    return directory.specialists.find((sp) => sp.id === selectedServicePointId) ?? null;
  }, [directory, selectedServicePointId]);

  const enabledDates = useMemo<ReadonlySet<string> | null>(() => {
    if (selectedServicePointId === null) {
      return monthAvailableDates;
    }
    if (!selectedSpecialist) {
      // Explicit Service Point has zero shifts in the window: block all dates rather than falling back to pooled.
      return new Set<string>();
    }
    const specialistDates = new Set(selectedSpecialist.availableDates);
    if (!monthAvailableDates) {
      return specialistDates;
    }
    const intersection = new Set<string>();
    for (const dateIso of specialistDates) {
      if (monthAvailableDates.has(dateIso)) {
        intersection.add(dateIso);
      }
    }
    return intersection;
  }, [selectedServicePointId, selectedSpecialist, monthAvailableDates]);

  const isExplicitProviderUnavailableForWindow = Boolean(
    directory &&
    selectedServicePointId !== null &&
    (!selectedSpecialist || selectedSpecialist.availableDates.length === 0)
  );

  const slotEligibility = useMemo(
    () =>
      filterEligibleTimeSlots(slots, {
        selectedServicePointId,
        minLeadTimeHours: directory?.minLeadTimeHours ?? 0,
      }),
    [slots, selectedServicePointId, directory?.minLeadTimeHours]
  );

  const isExplicitProviderUnavailableOnSelectedDate = Boolean(
    directory &&
    selectedDate &&
    !slotsLoading &&
    !slotsError &&
    selectedServicePointId !== null &&
    !isExplicitProviderUnavailableForWindow &&
    slotEligibility.eligible.length === 0 &&
    slotEligibility.leadTimeBlocked.length === 0
  );

  const appt017Alternatives = useMemo<SpecialistDirectoryItem[]>(() => {
    if (!directory || !selectedSlot) {
      return [];
    }
    const slotProviderIds = selectedSlot.availableServicePointIds;
    return directory.specialists.filter((sp) => {
      if (sp.id === selectedServicePointId) {
        return false;
      }
      if (Array.isArray(slotProviderIds)) {
        return slotProviderIds.includes(sp.id);
      }
      return false;
    });
  }, [directory, selectedSlot, selectedServicePointId]);

  function handleSelectServicePoint(servicePointId: string | null): void {
    setSelectedServicePointId(servicePointId);
    setVisibleMonthOverride(null);
    setSelectedSlot(null);
    setConflictMessage(null);
    setAppt017Message(null);
    setErrorText(null);
    if (directory) {
      setSelectedDate(
        pickInitialDate(directory, servicePointId, selectedDate ?? appointment.workDate)
      );
    } else {
      setSelectedDate(null);
    }
  }

  function handleSelectDate(dateIso: string): void {
    setSelectedDate(dateIso);
    setSelectedSlot(null);
    setConflictMessage(null);
    setAppt017Message(null);
    setErrorText(null);
  }

  function handleSelectSlot(slot: TimeSlot): void {
    setSelectedSlot(slot);
    setConflictMessage(null);
    setAppt017Message(null);
    setErrorText(null);
  }

  async function submitReschedule(customerPhone?: string): Promise<void> {
    if (!selectedSlot || isSubmitting || appt017Message) {
      return;
    }

    setIsSubmitting(true);
    setConflictMessage(null);
    setErrorText(null);

    const providerPayload: {
      requestedProviderId?: string | null;
      clearRequestedProvider?: boolean;
    } = {};

    if (selectedServicePointId !== initialProviderId) {
      if (selectedServicePointId === null) {
        providerPayload.clearRequestedProvider = true;
        providerPayload.requestedProviderId = null;
      } else {
        providerPayload.requestedProviderId = selectedServicePointId;
      }
    }

    try {
      const updated = await rescheduleAppointment({
        tenantSlug,
        appointmentCode: appointment.appointmentCode,
        newSlotId: selectedSlot.id,
        ...providerPayload,
        ...(customerPhone ? { customerPhone } : {}),
      });
      setVerificationStep('idle');
      onRescheduled(updated);
    } catch (error) {
      if (!(error instanceof AppointmentApiError)) {
        setErrorText(resolveAppointmentErrorMessage(error));
        return;
      }

      if (error.status === 401 && error.requiresVerification) {
        setVerificationStep(
          error.verificationPurpose === 'delegated_manage' ? 'delegated_otp' : 'phone'
        );
        return;
      }

      if (error.errorCode === 'APPT_017') {
        setAppt017Message(error.message);
        return;
      }

      if (error.status === 409 || error.errorCode === 'APPT_002' || error.errorCode === 'CAL_014') {
        setSelectedSlot(null);
        setConflictMessage(error.message);
        setSlotsReloadKey((prev) => prev + 1);
        return;
      }

      if (error.errorCode === 'APPT_007') {
        const hours = error.cancellationDeadlineHours ?? directory?.cancellationDeadlineHours;
        setErrorText(formatDeadlineExceededMessage(hours));
        return;
      }

      setErrorText(error.message);
    } finally {
      setIsSubmitting(false);
    }
  }

  const activeServicePointLabel =
    selectedServicePointId === null
      ? POOLED_SERVICE_POINT_LABEL
      : (selectedSpecialist?.fullName ??
        appointment.requestedProviderName ??
        'Điểm phục vụ đã chọn');

  const canConfirmReschedule =
    !isSubmitting &&
    Boolean(selectedSlot) &&
    !appt017Message &&
    !isExplicitProviderUnavailableForWindow;

  return (
    <div
      data-presentation={presentation}
      className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-nt-ink/40 p-3 sm:items-center sm:p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-nt-ticket border border-nt-rule bg-nt-customer-card p-4 text-nt-ink shadow-nt-modal sm:p-5"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <CalendarClock
                className="h-5 w-5 shrink-0 text-nt-tenant-brand"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <h2 id={titleId} className="text-base font-bold leading-snug text-nt-ink">
                Đổi lịch hẹn
              </h2>
            </div>
            <p className="text-sm text-nt-ink-muted">
              {appointment.serviceName} · Lịch hiện tại:{' '}
              {formatAppointmentDate(appointment.workDate)},{' '}
              {formatSlotRange(appointment.slotStart, appointment.slotEnd)}
            </p>
            <p className="text-xs text-nt-ink-subtle">
              Điểm phục vụ hiện tại:{' '}
              <span className="font-semibold text-nt-ink">
                {appointment.requestedProviderName ?? POOLED_SERVICE_POINT_LABEL}
              </span>
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Đóng"
            disabled={isSubmitting}
            onClick={onClose}
            className="h-11 w-11 shrink-0"
          >
            <X className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
          </Button>
        </div>

        <Alert variant="info" role="status" className="mb-4">
          <Info className="h-4 w-4" aria-hidden="true" />
          <AlertDescription>{RESCHEDULE_NO_HOLD_NOTICE}</AlertDescription>
        </Alert>

        {errorText ? (
          <Alert variant="destructive" className="mb-4">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            <AlertDescription>{errorText}</AlertDescription>
          </Alert>
        ) : null}

        {conflictMessage ? (
          <Alert variant="warning" className="mb-4">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            <AlertDescription>{conflictMessage}</AlertDescription>
          </Alert>
        ) : null}

        {verificationStep === 'phone' ? (
          <div className="space-y-3">
            <p className="text-sm text-nt-ink-muted">
              Vui lòng nhập số điện thoại đã đặt lịch để hoàn tất đổi lịch hẹn.
            </p>
            <AppointmentPhoneVerificationForm
              appointmentCode={appointment.appointmentCode}
              presentation={presentation}
              submitLabel="Xác minh và đổi lịch"
              onSubmit={(phone) => submitReschedule(phone)}
            />
            <Button
              type="button"
              variant="secondary"
              size="default"
              onClick={() => setVerificationStep('idle')}
              className="w-full min-h-[44px]"
            >
              Quay lại
            </Button>
          </div>
        ) : directoryLoading ? (
          <CardListSkeleton
            count={3}
            itemHeightClassName="h-12"
            surface="customer"
            compact
            label="Đang tải lịch phục vụ..."
          />
        ) : directoryError ? (
          <Alert variant="destructive" className="space-y-2">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            <AlertTitle>Không thể tải lịch phục vụ</AlertTitle>
            <AlertDescription className="space-y-3">
              <p>{directoryError}</p>
              <Button
                type="button"
                variant="secondary"
                size="default"
                onClick={() => setDirectoryReloadKey((prev) => prev + 1)}
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Thử lại
              </Button>
            </AlertDescription>
          </Alert>
        ) : directory ? (
          <div className="space-y-4">
            <ServicePointDirectoryPicker
              specialistSelectionMode={directory.specialistSelectionMode}
              specialists={directory.specialists}
              selectedServicePointId={selectedServicePointId}
              disabled={isSubmitting}
              onSelectServicePoint={handleSelectServicePoint}
            />

            {isExplicitProviderUnavailableForWindow ? (
              <Alert variant="warning" className="space-y-3">
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                <AlertTitle>Điểm phục vụ hiện tại không khả dụng</AlertTitle>
                <AlertDescription className="space-y-3">
                  <p>
                    {activeServicePointLabel} không có lịch trực phù hợp trong thời gian mở đặt. Vui
                    lòng chọn điểm phục vụ khác hoặc chọn {POOLED_SERVICE_POINT_LABEL}.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {directory.specialists
                      .filter(
                        (sp) => sp.availableDates.length > 0 && sp.id !== selectedServicePointId
                      )
                      .map((sp) => (
                        <Button
                          key={sp.id}
                          type="button"
                          variant="secondary"
                          size="default"
                          onClick={() => handleSelectServicePoint(sp.id)}
                          className="min-h-[44px]"
                        >
                          {sp.fullName}
                        </Button>
                      ))}
                    <Button
                      type="button"
                      variant="default"
                      size="default"
                      onClick={() => handleSelectServicePoint(null)}
                      className="min-h-[44px] bg-nt-tenant-brand text-nt-tenant-brand-contrast hover:bg-nt-tenant-brand/90"
                    >
                      {POOLED_SERVICE_POINT_LABEL}
                    </Button>
                  </div>
                </AlertDescription>
              </Alert>
            ) : null}

            <BookingDatePicker
              windowDates={directory.windowDates}
              enabledDates={enabledDates}
              selectedDate={selectedDate}
              disabled={isSubmitting}
              isLoadingAvailability={availabilityLoading}
              emptyMessage={
                selectedSpecialist
                  ? undefined
                  : 'Chưa có khung giờ trống trong tháng này. Vui lòng chọn tháng khác hoặc thử lại sau.'
              }
              onVisibleMonthChange={setVisibleMonthOverride}
              onSelectDate={handleSelectDate}
            />

            {selectedDate && !isExplicitProviderUnavailableForWindow ? (
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-nt-ink">Chọn khung giờ mới</h3>

                {isExplicitProviderUnavailableOnSelectedDate ? (
                  <Alert variant="warning" className="space-y-2">
                    <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                    <AlertDescription className="space-y-2">
                      <p>
                        {activeServicePointLabel} chưa còn khung giờ trống vào ngày này. Bạn có thể
                        chọn ngày khác, chọn điểm phục vụ khác, hoặc chọn{' '}
                        {POOLED_SERVICE_POINT_LABEL}.
                      </p>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => handleSelectServicePoint(null)}
                        className="min-h-[44px]"
                      >
                        {POOLED_SERVICE_POINT_LABEL}
                      </Button>
                    </AlertDescription>
                  </Alert>
                ) : null}

                <TimeSlotGrid
                  slots={slots}
                  selectedSlotId={selectedSlot?.id ?? null}
                  selectedServicePointId={selectedServicePointId}
                  minLeadTimeHours={directory.minLeadTimeHours}
                  isLoading={slotsLoading}
                  isDisabled={isSubmitting}
                  errorMessage={slotsError}
                  onRetry={() => setSlotsReloadKey((prev) => prev + 1)}
                  onSelectSlot={handleSelectSlot}
                />
              </div>
            ) : null}

            {appt017Message ? (
              <Alert variant="warning" className="space-y-3">
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                <AlertTitle>Cần chọn lại điểm phục vụ</AlertTitle>
                <AlertDescription className="space-y-3">
                  <p>{appt017Message}</p>
                  <div className="flex flex-wrap gap-2">
                    {appt017Alternatives.map((specialist) => (
                      <Button
                        key={specialist.id}
                        type="button"
                        variant="secondary"
                        size="default"
                        disabled={isSubmitting}
                        onClick={() => {
                          setSelectedServicePointId(specialist.id);
                          setAppt017Message(null);
                          setErrorText(null);
                        }}
                        className="min-h-[44px] border-nt-amber-ink bg-nt-customer-card text-nt-ink"
                      >
                        {specialist.fullName}
                      </Button>
                    ))}
                    <Button
                      type="button"
                      variant="default"
                      size="default"
                      disabled={isSubmitting}
                      onClick={() => {
                        setSelectedServicePointId(null);
                        setAppt017Message(null);
                        setErrorText(null);
                      }}
                      className="min-h-[44px] bg-nt-tenant-brand text-nt-tenant-brand-contrast hover:bg-nt-tenant-brand/90"
                    >
                      {POOLED_SERVICE_POINT_LABEL}
                    </Button>
                  </div>
                </AlertDescription>
              </Alert>
            ) : null}

            {selectedSlot && selectedDate ? (
              <div className="rounded-nt-pane border border-nt-rule bg-nt-well px-3.5 py-2.5 text-sm">
                <p className="font-semibold text-nt-ink">
                  Khung giờ mới: {formatAppointmentDate(selectedDate)},{' '}
                  {formatSlotTimeRange(selectedSlot.slotStart, selectedSlot.slotEnd)}
                </p>
                <p className="text-xs text-nt-ink-muted">Điểm phục vụ: {activeServicePointLabel}</p>
              </div>
            ) : null}

            <div className="flex flex-col gap-2 border-t border-nt-rule pt-3 sm:flex-row">
              <Button
                type="button"
                variant="secondary"
                size="lg"
                disabled={isSubmitting}
                onClick={onClose}
                className="min-h-[48px] sm:w-auto"
              >
                Quay lại
              </Button>
              <Button
                type="button"
                size="lg"
                disabled={!canConfirmReschedule}
                onClick={() => {
                  void submitReschedule();
                }}
                className="min-h-[48px] flex-1 bg-nt-tenant-brand text-nt-tenant-brand-contrast hover:bg-nt-tenant-brand/90 focus-visible:ring-nt-tenant-brand/25"
              >
                {isSubmitting ? 'Đang đổi lịch...' : 'Xác nhận đổi lịch'}
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      <EmailOtpSheet
        open={verificationStep === 'delegated_otp'}
        tenantCode={tenantSlug}
        purpose="delegated_manage"
        onSendOtp={onSendDelegatedOtp ?? sendDelegatedBookingOtp}
        onVerifyOtp={onVerifyDelegatedOtp ?? verifyDelegatedBookingOtp}
        onClose={() => setVerificationStep('idle')}
        onVerified={async () => {
          setVerificationStep('idle');
          await submitReschedule();
        }}
      />
    </div>
  );
}

/**
 * Widget-ready two-tap Reschedule picker. Reuses the Service Point-first,
 * provider-aware Time Slot grid respecting `minLeadTimeHours` and
 * `maxAdvanceBookingDays`, performs no `Slot Holding`, preserves the appointed
 * Service Point by default, never substitutes silently, and enforces explicit
 * recovery on unavailability, `APPT_017`, `409 APPT_002`/`CAL_014`, and
 * delegated Appointments.
 */
export function RescheduleSlotPicker({
  open,
  tenantSlug,
  appointment,
  presentation = 'web',
  onClose,
  onRescheduled,
  onSendDelegatedOtp,
  onVerifyDelegatedOtp,
}: RescheduleSlotPickerProps) {
  if (!open || !appointment.canModify) {
    return null;
  }

  const contentKey = `${appointment.appointmentCode}:${appointment.requestedProviderId ?? 'pooled'}:${appointment.workDate}`;
  return (
    <RescheduleSlotPickerContent
      key={contentKey}
      tenantSlug={tenantSlug}
      appointment={appointment}
      presentation={presentation}
      onClose={onClose}
      onRescheduled={onRescheduled}
      onSendDelegatedOtp={onSendDelegatedOtp}
      onVerifyDelegatedOtp={onVerifyDelegatedOtp}
    />
  );
}
