'use client';

import { useQuery } from '@tanstack/react-query';
import { TriangleExclamationPoint, CalendarClock, Info, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { CardListSkeleton } from '@/components/ui/skeleton';
import {
  BookingApiError,
  fetchAvailableSlots,
  fetchMonthSlotAvailability,
  fetchServicePointDirectory,
  sendDelegatedBookingOtp,
  verifyDelegatedBookingOtp,
} from '@/features/booking/booking-client';
import { BookingDatePicker } from '@/features/booking/booking-date-picker';
import { isSlotConflictError } from '@/features/booking/booking-error-guards';
import type {
  ServicePointDirectoryData,
  ServicePointDirectoryItem,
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

const RESCHEDULE_NO_HOLD_NOTICE = 'Khung giờ mới chỉ được giữ sau khi bạn nhấn xác nhận đổi lịch.';

const rescheduleSlotPickerQueryKeys = {
  directory: (tenantSlug: string, serviceId: string) =>
    ['appointments', 'reschedule', tenantSlug, 'service-points', serviceId] as const,
  monthAvailability: (tenantSlug: string, serviceId: string, month: string) =>
    ['appointments', 'reschedule', tenantSlug, 'slot-availability', serviceId, month] as const,
  slots: (tenantSlug: string, serviceId: string, date: string) =>
    ['appointments', 'reschedule', tenantSlug, 'slots', serviceId, date] as const,
};

const EMPTY_SLOTS: TimeSlot[] = [];

type VerificationStep = 'idle' | 'delegated_otp' | 'phone';

function pickInitialDate(
  directory: ServicePointDirectoryData,
  servicePointId: string | null,
  preferredDate: string
): string | null {
  if (servicePointId === null) {
    if (directory.windowDates.includes(preferredDate)) {
      return preferredDate;
    }
    return directory.windowDates[0] ?? null;
  }

  const servicePoint = directory.servicePoints.find((sp) => sp.id === servicePointId);
  if (!servicePoint || servicePoint.availableDates.length === 0) {
    return null;
  }

  if (servicePoint.availableDates.includes(preferredDate)) {
    return preferredDate;
  }
  return servicePoint.availableDates[0] ?? null;
}

interface RescheduleSlotPickerContentProps {
  tenantSlug: string;
  appointment: AppointmentPublic;
  presentation: AppointmentPresentation;
  onClose: () => void;
  onRescheduled: (updated: AppointmentPublic) => void;
  onPreventCloseChange: (preventClose: boolean) => void;
  onSendDelegatedOtp?: EmailOtpSheetProps['onSendOtp'];
  onVerifyDelegatedOtp?: EmailOtpSheetProps['onVerifyOtp'];
}

function RescheduleSlotPickerContent({
  tenantSlug,
  appointment,
  presentation,
  onClose,
  onRescheduled,
  onPreventCloseChange,
  onSendDelegatedOtp,
  onVerifyDelegatedOtp,
}: RescheduleSlotPickerContentProps) {
  const initialProviderId = appointment.requestedProviderId ?? null;

  const [selectedServicePointId, setSelectedServicePointId] = useState<string | null>(
    initialProviderId
  );
  const [selectedDateOverride, setSelectedDateOverride] = useState<string | null | undefined>(
    undefined
  );
  const [visibleMonthOverride, setVisibleMonthOverride] = useState<string | null>(null);

  const [selectedSlot, setSelectedSlot] = useState<TimeSlot | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [appt017Message, setAppt017Message] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [verificationStep, setVerificationStep] = useState<VerificationStep>('idle');

  const directoryQuery = useQuery<ServicePointDirectoryData, Error>({
    queryKey: rescheduleSlotPickerQueryKeys.directory(tenantSlug, appointment.serviceId),
    queryFn: ({ signal }) =>
      fetchServicePointDirectory(tenantSlug, appointment.serviceId, { signal }),
    retry: false,
    refetchOnWindowFocus: false,
  });

  const directory = directoryQuery.data ?? null;
  const directoryLoading =
    directoryQuery.isPending || (directoryQuery.isFetching && !directoryQuery.data);
  const directoryError = directoryQuery.error
    ? directoryQuery.error instanceof BookingApiError
      ? directoryQuery.error.message
      : 'Không thể tải danh sách điểm phục vụ. Vui lòng thử lại.'
    : null;

  const selectedDate = useMemo(() => {
    if (selectedDateOverride !== undefined) {
      return selectedDateOverride;
    }
    if (!directory) {
      return null;
    }
    return pickInitialDate(directory, selectedServicePointId, appointment.workDate);
  }, [selectedDateOverride, directory, selectedServicePointId, appointment.workDate]);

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

  const monthAvailabilityQuery = useQuery({
    queryKey: rescheduleSlotPickerQueryKeys.monthAvailability(
      tenantSlug,
      appointment.serviceId,
      activeVisibleMonth ?? ''
    ),
    queryFn: ({ signal }) =>
      fetchMonthSlotAvailability(
        tenantSlug,
        appointment.serviceId,
        activeVisibleMonth ?? '',
        signal
      ),
    enabled: Boolean(activeVisibleMonth),
    staleTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const availabilityLoading = Boolean(activeVisibleMonth) && monthAvailabilityQuery.isPending;
  const monthAvailableDates = useMemo<ReadonlySet<string> | null>(
    () =>
      monthAvailabilityQuery.data ? new Set(monthAvailabilityQuery.data.availableDates) : null,
    [monthAvailabilityQuery.data]
  );

  const slotsQuery = useQuery<TimeSlot[], Error>({
    queryKey: rescheduleSlotPickerQueryKeys.slots(
      tenantSlug,
      appointment.serviceId,
      selectedDate ?? ''
    ),
    queryFn: async ({ signal }) => {
      try {
        return await fetchAvailableSlots(
          tenantSlug,
          appointment.serviceId,
          selectedDate ?? '',
          signal
        );
      } catch (error) {
        if (error instanceof BookingApiError && error.errorCode === 'APPT_009') {
          return [];
        }
        throw error;
      }
    },
    enabled: Boolean(selectedDate),
    retry: false,
    refetchOnWindowFocus: false,
  });

  const slotsLoading = Boolean(selectedDate) && slotsQuery.isFetching;
  const slots = slotsQuery.data ?? EMPTY_SLOTS;
  const slotsError = slotsQuery.error
    ? slotsQuery.error instanceof BookingApiError
      ? slotsQuery.error.message
      : 'Không thể tải danh sách khung giờ. Vui lòng thử lại.'
    : null;

  useEffect(() => {
    onPreventCloseChange(isSubmitting || verificationStep !== 'idle');
  }, [isSubmitting, verificationStep, onPreventCloseChange]);

  const selectedServicePoint = useMemo<ServicePointDirectoryItem | null>(() => {
    if (!directory || !selectedServicePointId) {
      return null;
    }
    return directory.servicePoints.find((sp) => sp.id === selectedServicePointId) ?? null;
  }, [directory, selectedServicePointId]);

  const enabledDates = useMemo<ReadonlySet<string> | null>(() => {
    if (selectedServicePointId === null) {
      return monthAvailableDates;
    }
    if (!selectedServicePoint) {
      // Explicit Service Point has zero shifts in the window: block all dates rather than falling back to pooled.
      return new Set<string>();
    }
    const servicePointDates = new Set(selectedServicePoint.availableDates);
    if (!monthAvailableDates) {
      return servicePointDates;
    }
    const intersection = new Set<string>();
    for (const dateIso of servicePointDates) {
      if (monthAvailableDates.has(dateIso)) {
        intersection.add(dateIso);
      }
    }
    return intersection;
  }, [selectedServicePointId, selectedServicePoint, monthAvailableDates]);

  const isExplicitProviderUnavailableForWindow = Boolean(
    directory &&
    selectedServicePointId !== null &&
    (!selectedServicePoint || selectedServicePoint.availableDates.length === 0)
  );

  const slotEligibility = useMemo(
    () =>
      filterEligibleTimeSlots(slots, {
        selectedServicePointId,
        minLeadTimeHours: directory?.minLeadTimeHours ?? 0,
        timeZone: directory?.timeZone,
      }),
    [slots, selectedServicePointId, directory?.minLeadTimeHours, directory?.timeZone]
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

  const appt017Alternatives = useMemo<ServicePointDirectoryItem[]>(() => {
    if (!directory || !selectedSlot) {
      return [];
    }
    const slotProviderIds = selectedSlot.availableServicePointIds;
    return directory.servicePoints.filter((sp) => {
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
      setSelectedDateOverride(
        pickInitialDate(directory, servicePointId, selectedDate ?? appointment.workDate)
      );
    } else {
      setSelectedDateOverride(null);
    }
  }

  function handleSelectDate(dateIso: string): void {
    setSelectedDateOverride(dateIso);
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

      if (isSlotConflictError(error)) {
        setSelectedSlot(null);
        setConflictMessage(error.message);
        void slotsQuery.refetch();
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
      : (selectedServicePoint?.fullName ??
        appointment.requestedProviderName ??
        'Điểm phục vụ đã chọn');

  const canConfirmReschedule =
    !isSubmitting &&
    Boolean(selectedSlot) &&
    !appt017Message &&
    !isExplicitProviderUnavailableForWindow;

  return (
    <>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <CalendarClock
              className="h-5 w-5 shrink-0 text-nt-tenant-brand-ink"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <DialogTitle className="text-base font-bold leading-snug text-nt-ink">
              Đổi lịch hẹn
            </DialogTitle>
          </div>
          <DialogDescription className="text-sm text-nt-ink-muted">
            {appointment.serviceName} · Lịch hiện tại: {formatAppointmentDate(appointment.workDate)}
            , {formatSlotRange(appointment.slotStart, appointment.slotEnd)}
          </DialogDescription>
          <p className="text-xs text-nt-ink-subtle">
            Điểm phục vụ hiện tại:{' '}
            <span className="font-semibold text-nt-ink">
              {appointment.requestedProviderName ?? POOLED_SERVICE_POINT_LABEL}
            </span>
          </p>
        </div>
        <DialogCloseButton disabled={isSubmitting} />
      </div>

      <Alert variant="info" role="status" className="mb-4">
        <Info className="h-4 w-4" aria-hidden="true" />
        <AlertDescription>{RESCHEDULE_NO_HOLD_NOTICE}</AlertDescription>
      </Alert>

      {errorText ? (
        <Alert variant="destructive" className="mb-4">
          <TriangleExclamationPoint className="h-4 w-4" aria-hidden="true" />
          <AlertDescription>{errorText}</AlertDescription>
        </Alert>
      ) : null}

      {conflictMessage ? (
        <Alert variant="warning" className="mb-4">
          <TriangleExclamationPoint className="h-4 w-4" aria-hidden="true" />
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
          <TriangleExclamationPoint className="h-4 w-4" aria-hidden="true" />
          <AlertTitle>Không thể tải lịch phục vụ</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>{directoryError}</p>
            <Button
              type="button"
              variant="secondary"
              size="default"
              onClick={() => void directoryQuery.refetch()}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Thử lại
            </Button>
          </AlertDescription>
        </Alert>
      ) : directory ? (
        <div className="space-y-4">
          <ServicePointDirectoryPicker
            servicePointSelectionMode={directory.servicePointSelectionMode}
            servicePoints={directory.servicePoints}
            selectedServicePointId={selectedServicePointId}
            disabled={isSubmitting}
            onSelectServicePoint={handleSelectServicePoint}
          />

          {isExplicitProviderUnavailableForWindow ? (
            <Alert variant="warning" className="space-y-3">
              <TriangleExclamationPoint className="h-4 w-4" aria-hidden="true" />
              <AlertTitle>Điểm phục vụ hiện tại không khả dụng</AlertTitle>
              <AlertDescription className="space-y-3">
                <p>
                  {activeServicePointLabel} không có lịch trực phù hợp trong thời gian mở đặt. Vui
                  lòng chọn điểm phục vụ khác hoặc chọn {POOLED_SERVICE_POINT_LABEL}.
                </p>
                <div className="flex flex-wrap gap-2">
                  {directory.servicePoints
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
            visibleMonth={activeVisibleMonth}
            disabled={isSubmitting}
            isLoadingAvailability={availabilityLoading}
            emptyMessage={
              selectedServicePoint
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
                  <TriangleExclamationPoint className="h-4 w-4" aria-hidden="true" />
                  <AlertDescription className="space-y-2">
                    <p>
                      {activeServicePointLabel} chưa còn khung giờ trống vào ngày này. Bạn có thể
                      chọn ngày khác, chọn điểm phục vụ khác, hoặc chọn {POOLED_SERVICE_POINT_LABEL}
                      .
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
                timeZone={directory.timeZone}
                isLoading={slotsLoading}
                isDisabled={isSubmitting}
                errorMessage={slotsError}
                onRetry={() => void slotsQuery.refetch()}
                onSelectSlot={handleSelectSlot}
              />
            </div>
          ) : null}

          {appt017Message ? (
            <Alert variant="warning" className="space-y-3">
              <TriangleExclamationPoint className="h-4 w-4" aria-hidden="true" />
              <AlertTitle>Cần chọn lại điểm phục vụ</AlertTitle>
              <AlertDescription className="space-y-3">
                <p>{appt017Message}</p>
                <div className="flex flex-wrap gap-2">
                  {appt017Alternatives.map((servicePoint) => (
                    <Button
                      key={servicePoint.id}
                      type="button"
                      variant="secondary"
                      size="default"
                      disabled={isSubmitting}
                      onClick={() => {
                        setSelectedServicePointId(servicePoint.id);
                        setAppt017Message(null);
                        setErrorText(null);
                      }}
                      className="min-h-[44px] border-nt-amber-ink bg-nt-customer-card text-nt-ink"
                    >
                      {servicePoint.fullName}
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
              className="min-h-[48px] flex-1 bg-nt-tenant-brand text-nt-tenant-brand-contrast hover:bg-nt-tenant-brand/90"
            >
              {isSubmitting ? 'Đang đổi lịch...' : 'Xác nhận đổi lịch'}
            </Button>
          </div>
        </div>
      ) : null}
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
    </>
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
  const [preventClose, setPreventClose] = useState(false);
  const isVisible = open && appointment.canModify;
  const contentKey = `${appointment.appointmentCode}:${appointment.requestedProviderId ?? 'pooled'}:${appointment.workDate}`;

  return (
    <Dialog
      open={isVisible}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !preventClose) {
          onClose();
        }
      }}
    >
      <DialogContent
        align="bottom-sm-center"
        data-presentation={presentation}
        preventClose={preventClose}
        showCloseButton={false}
        overlayClassName="bg-nt-ink/40"
        className="max-h-[92vh] max-w-lg overflow-y-auto rounded-nt-ticket bg-nt-customer-card p-3 min-[360px]:p-4 sm:p-5"
      >
        {isVisible ? (
          <RescheduleSlotPickerContent
            key={contentKey}
            tenantSlug={tenantSlug}
            appointment={appointment}
            presentation={presentation}
            onClose={onClose}
            onRescheduled={onRescheduled}
            onPreventCloseChange={setPreventClose}
            onSendDelegatedOtp={onSendDelegatedOtp}
            onVerifyDelegatedOtp={onVerifyDelegatedOtp}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
