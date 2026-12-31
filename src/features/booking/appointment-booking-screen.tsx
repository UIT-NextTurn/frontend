'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { TriangleExclamationPoint, ArrowLeft, RefreshCw, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useLiveAnnouncer } from '@/components/ui/live-announcer';
import { RadioCardGroup, RadioCardItem } from '@/components/ui/radio-card-group';
import { CardListSkeleton } from '@/components/ui/skeleton';
import { CustomerPageHeader } from '@/features/customer/customer-page-header';
import {
  CustomerMainSurface,
  useCustomerWebShell,
} from '@/features/customer/customer-web-shell-context';
import {
  type EmailOtpSendPayload,
  type EmailOtpSendResult,
  type EmailOtpVerifyPayload,
  inspectCustomerSession,
} from '@/features/customer-auth/customer-otp-client';
import type { CustomerSessionPublic } from '@/features/customer-auth/customer-otp.schema';
import { EmailOtpSheet } from '@/features/customer-auth/email-otp-sheet';
import {
  fetchPublicServices,
  resolveDiscoveryErrorMessage,
} from '@/features/discovery/discovery-api';
import type { PublicService } from '@/features/discovery/discovery.schemas';
import { formatVnd } from '@/lib/format/vnd';
import {
  type BookedForMode,
  type CustomerLedgerEntry,
  recordLedgerEntry,
} from '@/lib/ledger/customer-ledger';
import { cn } from '@/lib/utils';

import {
  BookingApiError,
  createBookingAppointment,
  fetchAvailableSlots,
  fetchMonthSlotAvailability,
  fetchServicePointDirectory,
  holdBookingSlot,
  releaseBookingSlot,
  sendDelegatedBookingOtp,
  verifyDelegatedBookingOtp,
} from './booking-client';
import { BookingDatePicker } from './booking-date-picker';
import { isMissingOrInvalidHoldError, isSlotConflictError } from './booking-error-guards';
import { type BookingStepNumber, BookingStepper } from './booking-stepper';
import type {
  BookingConfirmationBannerState,
  CreatedAppointmentSummary,
  SlotHolding,
  TimeSlot,
} from './booking.schema';
import {
  type Appt017RecoveryState,
  ContactDetailsForm,
  type ContactDetailsFormValues,
} from './contact-details-form';
import { HoldCountdownBanner } from './hold-countdown-banner';
import { POOLED_SERVICE_POINT_LABEL, ServicePointDirectoryPicker } from './service-point-picker';
import { ServiceSwitcherSheet } from './service-switcher-sheet';
import { SlotConflictRecovery } from './slot-conflict-recovery';
import { findNearestAlternativeSlots, formatSlotTimeRange } from './slot-filtering';
import { TimeSlotGrid } from './time-slot-grid';

const BOOKING_BANNER_STORAGE_PREFIX = 'nt.booking.banner.';

export type BookingPresentation = 'web' | 'widget';

export interface BookingCompletionResult {
  appointment: CreatedAppointmentSummary;
  ledgerEntry: CustomerLedgerEntry;
  ledgerScope: string;
}

export interface DelegatedBookingControlContext {
  enabled: boolean;
  disabled: boolean;
  onToggle: (next: boolean) => void;
}

export interface AppointmentBookingScreenProps {
  tenantSlug: string;
  tenantName: string;
  initialServiceId?: string;
  presentation?: BookingPresentation;
  initialSelfSession?: CustomerSessionPublic | null;
  onBookingCompleted?: (result: BookingCompletionResult) => void;
  delegatedBookingEnabled?: boolean;
  onDelegatedBookingChange?: (enabled: boolean) => void;
  renderDelegatedBookingSlot?: (context: DelegatedBookingControlContext) => ReactNode;
  delegatedRecipientSession?: CustomerSessionPublic | null;
  onSendDelegatedOtp?: (payload: EmailOtpSendPayload) => Promise<EmailOtpSendResult>;
  onVerifyDelegatedOtp?: (payload: EmailOtpVerifyPayload) => Promise<CustomerSessionPublic>;
}

interface ActiveHoldState {
  slot: TimeSlot;
  holding: SlotHolding;
}

interface ConflictRecoveryState {
  message: string;
  alternatives: TimeSlot[];
}

interface DelegatedBookingSwitchCardProps {
  labelId: string;
  enabled: boolean;
  disabled: boolean;
  description: string;
  onToggle: (next: boolean) => void;
}

function DelegatedBookingSwitchCard({
  labelId,
  enabled,
  disabled,
  description,
  onToggle,
}: DelegatedBookingSwitchCardProps) {
  return (
    <div className="space-y-2 rounded-nt-pane border border-nt-rule bg-nt-well/60 px-3.5 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <UserPlus
            className="h-4 w-4 shrink-0 text-nt-tenant-brand-ink"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <div>
            <p id={labelId} className="text-sm font-semibold text-nt-ink">
              Đặt cho người khác
            </p>
            <p className="text-xs text-nt-ink-muted">{description}</p>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          role="switch"
          aria-checked={enabled}
          aria-labelledby={labelId}
          disabled={disabled}
          onClick={() => onToggle(!enabled)}
          className="relative h-11 w-14 shrink-0 p-0 hover:bg-transparent"
        >
          <span
            className={cn(
              'relative flex h-7 w-12 items-center rounded-full border transition-colors motion-reduce:transition-none',
              enabled
                ? 'border-nt-tenant-brand-border bg-nt-tenant-brand'
                : 'border-nt-rule-strong bg-nt-well'
            )}
          >
            <span
              className={cn(
                'inline-block h-5 w-5 transform rounded-full transition-transform motion-reduce:transition-none',
                enabled
                  ? 'translate-x-6 bg-nt-tenant-brand-contrast'
                  : 'translate-x-1 bg-nt-ink-muted'
              )}
            />
          </span>
        </Button>
      </div>
      {enabled ? (
        <p className="rounded-nt-control border border-nt-rule bg-nt-customer-card px-3 py-2 text-xs leading-relaxed text-nt-ink-muted">
          Người nhận lịch hẹn cần có email riêng (khác email phiên hiện tại) để nhận mã xác minh.
          Nếu người nhận không có email, tính năng đặt cho người khác chưa khả dụng; vui lòng tắt
          mục này, dùng email phiên của bạn và nhập tên người tham dự vào ô Họ và tên.
        </p>
      ) : null}
    </div>
  );
}

function persistOneTimeConfirmationBanner(state: BookingConfirmationBannerState): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    window.sessionStorage.setItem(
      `${BOOKING_BANNER_STORAGE_PREFIX}${state.appointmentCode}`,
      JSON.stringify(state)
    );
  } catch {
    // Ignore storage failures in restricted iframe contexts.
  }
}

/**
 * Three-step Service Point-first Customer Appointment booking flow (`/<tenantSlug>/book`).
 * Factored without web-only chrome so `/<tenantSlug>/widget` and Wave 3 slices reuse it cleanly.
 */
export function AppointmentBookingScreen({
  tenantSlug,
  tenantName,
  initialServiceId,
  presentation = 'web',
  initialSelfSession = null,
  onBookingCompleted,
  delegatedBookingEnabled,
  onDelegatedBookingChange,
  renderDelegatedBookingSlot,
  delegatedRecipientSession,
  onSendDelegatedOtp,
  onVerifyDelegatedOtp,
}: AppointmentBookingScreenProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { announce } = useLiveAnnouncer();
  const isWidget = presentation === 'widget';

  const [explicitServiceId, setExplicitServiceId] = useState<string | null>(
    initialServiceId?.trim() || null
  );
  const [isServiceSheetOpen, setIsServiceSheetOpen] = useState<boolean>(false);
  const [selectedServicePointId, setSelectedServicePointId] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [visibleMonthOverride, setVisibleMonthOverride] = useState<string | null>(null);
  const [currentStep, setCurrentStep] = useState<BookingStepNumber>(1);
  const previousStepRef = useRef<BookingStepNumber>(currentStep);
  const step1HeadingRef = useRef<HTMLHeadingElement>(null);
  const step2HeadingRef = useRef<HTMLHeadingElement>(null);
  const step3HeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (previousStepRef.current === currentStep) {
      return;
    }
    previousStepRef.current = currentStep;

    const headingByStep: Record<BookingStepNumber, HTMLHeadingElement | null> = {
      1: step1HeadingRef.current,
      2: step2HeadingRef.current,
      3: step3HeadingRef.current,
    };
    headingByStep[currentStep]?.focus();
  }, [currentStep]);

  const [internalDelegatedEnabled, setInternalDelegatedEnabled] = useState<boolean>(false);
  const isDelegatedEnabled = delegatedBookingEnabled ?? internalDelegatedEnabled;

  const [selfSessionOverride, setSelfSessionOverride] = useState<CustomerSessionPublic | null>(
    initialSelfSession
  );
  const [internalDelegatedSession, setInternalDelegatedSession] =
    useState<CustomerSessionPublic | null>(null);
  const activeDelegatedSession = delegatedRecipientSession ?? internalDelegatedSession;

  const [pendingOtpSlot, setPendingOtpSlot] = useState<TimeSlot | null>(null);
  const [pendingStep3SwitchMode, setPendingStep3SwitchMode] = useState<
    'delegated' | 'session' | null
  >(null);
  const [isHoldingSlot, setIsHoldingSlot] = useState<boolean>(false);
  const [isReleasingHold, setIsReleasingHold] = useState<boolean>(false);
  const [isExtendingHold, setIsExtendingHold] = useState<boolean>(false);
  const extendingHoldVersionRef = useRef<number | null>(null);
  const holdLifecycleVersionRef = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);
  const [activeHold, setActiveHold] = useState<ActiveHoldState | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      holdLifecycleVersionRef.current += 1;
    };
  }, []);

  const [conflictState, setConflictState] = useState<ConflictRecoveryState | null>(null);
  const [step2AlertMessage, setStep2AlertMessage] = useState<string | null>(null);

  const [contactDraft, setContactDraft] = useState<{ customerName: string; notes: string }>({
    customerName: '',
    notes: '',
  });
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitErrorMessage, setSubmitErrorMessage] = useState<string | null>(null);
  const [submitFieldErrors, setSubmitFieldErrors] = useState<Record<string, string> | undefined>(
    undefined
  );
  const [appt017Message, setAppt017Message] = useState<string | null>(null);

  const servicesQuery = useQuery({
    queryKey: ['booking', tenantSlug, 'services'],
    queryFn: () => fetchPublicServices(tenantSlug),
  });

  const sessionQuery = useQuery({
    queryKey: ['booking', tenantSlug, 'customer-session'],
    queryFn: () => inspectCustomerSession(tenantSlug),
    staleTime: 0,
    gcTime: 0,
  });

  const activeServices = useMemo(() => servicesQuery.data ?? [], [servicesQuery.data]);
  const selectedService: PublicService | null = useMemo(() => {
    if (explicitServiceId) {
      const matched = activeServices.find((item) => item.id === explicitServiceId) ?? null;
      if (matched) {
        return matched;
      }
    }
    return activeServices.length === 1 ? activeServices[0] : null;
  }, [activeServices, explicitServiceId]);

  const selectedServiceId = selectedService?.id ?? null;

  const directoryQuery = useQuery({
    queryKey: ['booking', tenantSlug, 'service-points', selectedServiceId],
    queryFn: () => fetchServicePointDirectory(tenantSlug, selectedServiceId ?? ''),
    enabled: Boolean(selectedServiceId),
  });

  const directory = directoryQuery.data ?? null;
  const effectiveSelectedDate =
    selectedDate && directory?.windowDates.includes(selectedDate) ? selectedDate : null;

  const slotsQuery = useQuery({
    queryKey: ['booking', tenantSlug, 'slots', selectedServiceId, effectiveSelectedDate],
    queryFn: () =>
      fetchAvailableSlots(tenantSlug, selectedServiceId ?? '', effectiveSelectedDate ?? ''),
    enabled: Boolean(selectedServiceId && effectiveSelectedDate),
    retry: false,
  });

  const selfSession =
    selfSessionOverride ??
    (sessionQuery.data?.status === 'authenticated' ? sessionQuery.data.session : null);

  const firstWindowMonth = directory?.windowDates[0]?.slice(0, 7) ?? null;
  const activeVisibleMonth = useMemo(() => {
    if (!directory || directory.windowDates.length === 0) {
      return null;
    }
    if (
      visibleMonthOverride &&
      directory.windowDates.some((dateIso) => dateIso.startsWith(`${visibleMonthOverride}-`))
    ) {
      return visibleMonthOverride;
    }
    return firstWindowMonth;
  }, [directory, visibleMonthOverride, firstWindowMonth]);

  const availabilityQuery = useQuery({
    queryKey: ['booking', tenantSlug, 'slot-availability', selectedServiceId, activeVisibleMonth],
    queryFn: () =>
      fetchMonthSlotAvailability(tenantSlug, selectedServiceId ?? '', activeVisibleMonth ?? ''),
    enabled: Boolean(selectedServiceId && activeVisibleMonth),
    retry: false,
  });

  const selectedServicePoint = useMemo(() => {
    if (!directory || !selectedServicePointId) {
      return null;
    }
    return directory.servicePoints.find((item) => item.id === selectedServicePointId) ?? null;
  }, [directory, selectedServicePointId]);

  const selectedServicePointName = selectedServicePoint?.fullName ?? POOLED_SERVICE_POINT_LABEL;

  const enabledDates = useMemo<ReadonlySet<string> | null>(() => {
    const monthAvailable = availabilityQuery.data
      ? new Set(availabilityQuery.data.availableDates)
      : null;

    if (!selectedServicePoint) {
      return monthAvailable;
    }

    const servicePointDates = new Set(selectedServicePoint.availableDates);
    if (!monthAvailable) {
      return servicePointDates;
    }

    const intersection = new Set<string>();
    for (const dateIso of servicePointDates) {
      if (monthAvailable.has(dateIso)) {
        intersection.add(dateIso);
      }
    }
    return intersection;
  }, [selectedServicePoint, availabilityQuery.data]);

  function handleDelegatedToggle(next: boolean): void {
    if (onDelegatedBookingChange) {
      onDelegatedBookingChange(next);
    } else {
      setInternalDelegatedEnabled(next);
    }
  }

  async function releaseCurrentHoldIfAny(clearState = true): Promise<void> {
    if (!activeHold) {
      return;
    }
    const { slot, holding } = activeHold;
    if (clearState) {
      holdLifecycleVersionRef.current += 1;
      setActiveHold(null);
    }
    try {
      await releaseBookingSlot(tenantSlug, slot.id, holding.holdingToken);
    } catch {
      // Best-effort release when switching selection; backend lease also expires automatically.
    }
  }

  function handleSelectService(serviceId: string): void {
    void releaseCurrentHoldIfAny(true);
    setExplicitServiceId(serviceId);
    setSelectedServicePointId(null);
    setSelectedDate(null);
    setVisibleMonthOverride(null);
    setConflictState(null);
    setStep2AlertMessage(null);
    setAppt017Message(null);
    setCurrentStep(1);
  }

  function handleSelectServicePoint(servicePointId: string | null): void {
    void releaseCurrentHoldIfAny(true);
    setSelectedServicePointId(servicePointId);
    setSelectedDate(null);
    setConflictState(null);
    setStep2AlertMessage(null);
    setAppt017Message(null);
    setCurrentStep(1);
  }

  function handleSelectDate(dateIso: string): void {
    void releaseCurrentHoldIfAny(true);
    setSelectedDate(dateIso);
    setConflictState(null);
    setStep2AlertMessage(null);
    setAppt017Message(null);
    setCurrentStep(2);
  }

  const refreshSlotsForConflict = useCallback(
    async (failedSlot: TimeSlot, conflictMessage: string) => {
      const refetchResult = await slotsQuery.refetch();
      const freshSlots = refetchResult.data ?? [];
      const alternatives = findNearestAlternativeSlots(freshSlots, failedSlot, {
        selectedServicePointId,
        minLeadTimeHours: directory?.minLeadTimeHours ?? 0,
        timeZone: directory?.timeZone,
      });

      setConflictState({
        message: conflictMessage,
        alternatives,
      });
    },
    [slotsQuery, selectedServicePointId, directory?.minLeadTimeHours, directory?.timeZone]
  );

  const acquireHoldForSlot = useCallback(
    async (slot: TimeSlot) => {
      setIsHoldingSlot(true);
      setConflictState(null);
      setStep2AlertMessage(null);
      setSubmitErrorMessage(null);
      setSubmitFieldErrors(undefined);
      setAppt017Message(null);

      try {
        const holding = isDelegatedEnabled
          ? await holdBookingSlot(tenantSlug, slot.id, { bookingMode: 'delegated' })
          : await holdBookingSlot(tenantSlug, slot.id);
        holdLifecycleVersionRef.current += 1;
        setActiveHold({ slot, holding });
        setCurrentStep(3);
      } catch (error) {
        if (error instanceof BookingApiError && isSlotConflictError(error)) {
          await refreshSlotsForConflict(slot, error.message);
        } else if (error instanceof BookingApiError) {
          setStep2AlertMessage(error.message);
        } else {
          setStep2AlertMessage('Không thể giữ chỗ khung giờ lúc này. Vui lòng thử lại.');
        }
      } finally {
        setIsHoldingSlot(false);
      }
    },
    [tenantSlug, isDelegatedEnabled, refreshSlotsForConflict]
  );

  function handleSelectSlot(slot: TimeSlot): void {
    if (isHoldingSlot || pendingOtpSlot) {
      return;
    }

    if (isDelegatedEnabled || !selfSession) {
      setPendingOtpSlot(slot);
      return;
    }

    void acquireHoldForSlot(slot);
  }

  async function handleOtpVerified(verifiedSession: CustomerSessionPublic): Promise<void> {
    if (pendingStep3SwitchMode) {
      const switchMode = pendingStep3SwitchMode;
      setPendingStep3SwitchMode(null);
      if (switchMode === 'delegated') {
        setInternalDelegatedSession(verifiedSession);
        handleDelegatedToggle(true);
      } else {
        setSelfSessionOverride(verifiedSession);
        handleDelegatedToggle(false);
        void queryClient.invalidateQueries({
          queryKey: ['booking', tenantSlug, 'customer-session'],
        });
      }
      return;
    }

    const targetSlot = pendingOtpSlot;
    setPendingOtpSlot(null);

    if (isDelegatedEnabled) {
      setInternalDelegatedSession(verifiedSession);
    } else {
      setSelfSessionOverride(verifiedSession);
      void queryClient.invalidateQueries({
        queryKey: ['booking', tenantSlug, 'customer-session'],
      });
    }

    if (targetSlot) {
      await acquireHoldForSlot(targetSlot);
    }
  }

  function handleStep3DelegatedToggle(next: boolean): void {
    if (isSubmitting) {
      return;
    }

    if (next) {
      if (activeDelegatedSession) {
        handleDelegatedToggle(true);
      } else {
        setPendingStep3SwitchMode('delegated');
      }
      return;
    }

    if (selfSession) {
      handleDelegatedToggle(false);
    } else {
      setPendingStep3SwitchMode('session');
    }
  }

  async function handleReleaseActiveHold(): Promise<void> {
    if (!activeHold || isReleasingHold) {
      return;
    }

    setIsReleasingHold(true);
    try {
      await releaseBookingSlot(tenantSlug, activeHold.slot.id, activeHold.holding.holdingToken);
      holdLifecycleVersionRef.current += 1;
      setActiveHold(null);
      setAppt017Message(null);
      setSubmitErrorMessage(null);
      setSubmitFieldErrors(undefined);
      setCurrentStep(2);
      void slotsQuery.refetch();
    } catch (error) {
      if (error instanceof BookingApiError && isMissingOrInvalidHoldError(error)) {
        holdLifecycleVersionRef.current += 1;
        setActiveHold(null);
        setAppt017Message(null);
        setSubmitErrorMessage(null);
        setSubmitFieldErrors(undefined);
        setStep2AlertMessage(error.message);
        setCurrentStep(2);
        void slotsQuery.refetch();
      } else {
        setSubmitErrorMessage(
          error instanceof BookingApiError
            ? error.message
            : 'Không thể hủy giữ chỗ lúc này. Vui lòng thử lại.'
        );
      }
    } finally {
      setIsReleasingHold(false);
    }
  }

  const handleExtendActiveHold = useCallback(async () => {
    const extendVersion = holdLifecycleVersionRef.current;
    if (
      !activeHold ||
      extendingHoldVersionRef.current === extendVersion ||
      isReleasingHold ||
      isSubmitting
    ) {
      return;
    }

    const { slot, holding } = activeHold;
    extendingHoldVersionRef.current = extendVersion;
    setIsExtendingHold(true);
    setSubmitErrorMessage(null);
    try {
      try {
        await releaseBookingSlot(tenantSlug, slot.id, holding.holdingToken);
      } catch (releaseError) {
        if (!(
          releaseError instanceof BookingApiError && isMissingOrInvalidHoldError(releaseError)
        )) {
          if (holdLifecycleVersionRef.current !== extendVersion || !isMountedRef.current) {
            return;
          }
          const message =
            releaseError instanceof BookingApiError
              ? releaseError.message
              : 'Không thể gia hạn giữ chỗ lúc này. Vui lòng thử lại.';
          setSubmitErrorMessage(message);
          announce(message, 'assertive');
          return;
        }
        // Proceed with re-hold if the previous token already expired or was invalidated.
      }

      if (holdLifecycleVersionRef.current !== extendVersion || !isMountedRef.current) {
        return;
      }

      const nextHolding = isDelegatedEnabled
        ? await holdBookingSlot(tenantSlug, slot.id, { bookingMode: 'delegated' })
        : await holdBookingSlot(tenantSlug, slot.id);

      if (holdLifecycleVersionRef.current !== extendVersion || !isMountedRef.current) {
        try {
          await releaseBookingSlot(tenantSlug, slot.id, nextHolding.holdingToken);
        } catch {
          // Best-effort cleanup when a late extend resolves after expiry, release, or unmount.
        }
        return;
      }

      setActiveHold({ slot, holding: nextHolding });
      announce('Đã gia hạn thời gian giữ chỗ thành công.', 'polite');
    } catch (error) {
      if (holdLifecycleVersionRef.current !== extendVersion || !isMountedRef.current) {
        return;
      }
      if (error instanceof BookingApiError && isSlotConflictError(error)) {
        holdLifecycleVersionRef.current += 1;
        setActiveHold(null);
        setAppt017Message(null);
        setSubmitErrorMessage(null);
        setSubmitFieldErrors(undefined);
        setCurrentStep(2);
        await refreshSlotsForConflict(slot, error.message);
        announce(error.message, 'assertive');
      } else {
        const message =
          error instanceof BookingApiError
            ? error.message
            : 'Không thể gia hạn giữ chỗ lúc này. Vui lòng thử lại.';
        holdLifecycleVersionRef.current += 1;
        setActiveHold(null);
        setAppt017Message(null);
        setSubmitErrorMessage(null);
        setSubmitFieldErrors(undefined);
        setStep2AlertMessage(message);
        setCurrentStep(2);
        void slotsQuery.refetch();
        announce(message, 'assertive');
      }
    } finally {
      if (extendingHoldVersionRef.current === extendVersion) {
        extendingHoldVersionRef.current = null;
        if (isMountedRef.current) {
          setIsExtendingHold(false);
        }
      }
    }
  }, [
    activeHold,
    announce,
    isDelegatedEnabled,
    isReleasingHold,
    isSubmitting,
    refreshSlotsForConflict,
    slotsQuery,
    tenantSlug,
  ]);

  const handleHoldExpired = useCallback(() => {
    holdLifecycleVersionRef.current += 1;
    extendingHoldVersionRef.current = null;
    setIsExtendingHold(false);
    setActiveHold(null);
    setAppt017Message(null);
    setSubmitErrorMessage(null);
    setSubmitFieldErrors(undefined);
    const expiredMessage = 'Thời gian giữ chỗ đã hết hạn. Vui lòng chọn lại khung giờ để tiếp tục.';
    setStep2AlertMessage(expiredMessage);
    announce(expiredMessage, 'assertive');
    setCurrentStep(2);
    void slotsQuery.refetch();
  }, [announce, slotsQuery]);

  async function handleStep3Submit(values: ContactDetailsFormValues): Promise<void> {
    if (!activeHold || isSubmitting) {
      return;
    }

    setContactDraft({
      customerName: values.customerName,
      notes: values.notes ?? '',
    });
    setIsSubmitting(true);
    setSubmitErrorMessage(null);
    setSubmitFieldErrors(undefined);
    setAppt017Message(null);

    const effectiveProviderId =
      directory?.servicePointSelectionMode === 'OPTIONAL' && selectedServicePointId
        ? selectedServicePointId
        : undefined;

    try {
      const result = await createBookingAppointment(tenantSlug, {
        slotId: activeHold.slot.id,
        holdingToken: activeHold.holding.holdingToken,
        customerName: values.customerName,
        customerPhone: values.customerPhone,
        customerEmail: values.customerEmail,
        ...(isDelegatedEnabled ? { bookingMode: 'delegated' as const } : {}),
        ...(values.notes ? { notes: values.notes } : {}),
        ...(effectiveProviderId ? { requestedProviderId: effectiveProviderId } : {}),
      });

      const bookedFor: BookedForMode = isDelegatedEnabled ? 'other' : 'self';
      if (!isDelegatedEnabled) {
        setSelfSessionOverride(result.session);
      }

      const targetLedgerScope = isDelegatedEnabled
        ? (activeDelegatedSession?.ledgerScope ?? '')
        : result.session.ledgerScope;

      const ledgerEntry: CustomerLedgerEntry = {
        appointmentCode: result.appointment.appointmentCode,
        tenantCode: result.appointment.tenantCode,
        serviceName: result.appointment.serviceName,
        workDate: result.appointment.workDate,
        slotStart: result.appointment.slotStart,
        slotEnd: result.appointment.slotEnd,
        createdAt: result.appointment.createdAt,
        bookedFor,
      };

      if (
        targetLedgerScope &&
        (!isDelegatedEnabled || targetLedgerScope !== selfSession?.ledgerScope)
      ) {
        recordLedgerEntry(targetLedgerScope, ledgerEntry);
      }

      persistOneTimeConfirmationBanner({
        appointmentCode: result.appointment.appointmentCode,
        serviceName: result.appointment.serviceName,
        workDate: result.appointment.workDate,
        slotStart: result.appointment.slotStart,
        slotEnd: result.appointment.slotEnd,
        requestedProviderName: result.appointment.requestedProviderName ?? null,
        bookedFor,
      });

      holdLifecycleVersionRef.current += 1;
      setActiveHold(null);

      if (onBookingCompleted) {
        onBookingCompleted({
          appointment: result.appointment,
          ledgerEntry,
          ledgerScope: targetLedgerScope,
        });
      } else {
        router.push(
          `/${encodeURIComponent(tenantSlug)}/appointments/${encodeURIComponent(
            result.appointment.appointmentCode
          )}`
        );
      }
    } catch (error) {
      if (!(error instanceof BookingApiError)) {
        setSubmitErrorMessage('Không thể xác nhận đặt hẹn lúc này. Vui lòng thử lại.');
        return;
      }

      if (error.errorCode === 'APPT_017') {
        setAppt017Message(error.message);
        return;
      }

      if (isSlotConflictError(error)) {
        const lostSlot = activeHold.slot;
        holdLifecycleVersionRef.current += 1;
        setActiveHold(null);
        setCurrentStep(2);
        await refreshSlotsForConflict(lostSlot, error.message);
        return;
      }

      if (error.errorCode === 'APPT_010' || error.errorCode === 'CAL_016') {
        holdLifecycleVersionRef.current += 1;
        setActiveHold(null);
        setStep2AlertMessage(error.message);
        setCurrentStep(2);
        void slotsQuery.refetch();
        return;
      }

      if (error.errorCode === 'SYS_002' && error.fieldErrors) {
        setSubmitFieldErrors(error.fieldErrors);
      }
      setSubmitErrorMessage(error.message);
    } finally {
      setIsSubmitting(false);
    }
  }

  const appt017Recovery: Appt017RecoveryState | null = useMemo(() => {
    if (!appt017Message || !activeHold || !directory) {
      return null;
    }

    const slotProviderIds = activeHold.slot.availableServicePointIds;
    const alternativeServicePoints = directory.servicePoints.filter((sp) => {
      if (sp.id === selectedServicePointId) {
        return false;
      }
      if (Array.isArray(slotProviderIds)) {
        return slotProviderIds.includes(sp.id);
      }
      return false;
    });

    return {
      message: appt017Message,
      alternativeServicePoints,
      onChooseReplacement: (servicePointId: string) => {
        setSelectedServicePointId(servicePointId);
        setAppt017Message(null);
        setSubmitErrorMessage(null);
      },
      onChoosePooled: () => {
        setSelectedServicePointId(null);
        setAppt017Message(null);
        setSubmitErrorMessage(null);
      },
    };
  }, [appt017Message, activeHold, directory, selectedServicePointId]);

  const activeBookingContact = isDelegatedEnabled ? activeDelegatedSession : selfSession;

  const { isInsideShell } = useCustomerWebShell();
  const isSlotsAppt009 =
    slotsQuery.error instanceof BookingApiError && slotsQuery.error.errorCode === 'APPT_009';
  const slotsErrorMessage =
    slotsQuery.isError && !isSlotsAppt009
      ? slotsQuery.error instanceof BookingApiError
        ? slotsQuery.error.message
        : 'Không thể tải danh sách khung giờ. Vui lòng thử lại.'
      : null;

  return (
    <CustomerMainSurface
      data-presentation={presentation}
      className={cn(
        'bg-nt-customer-canvas',
        isWidget ? 'px-3 py-4' : 'min-h-screen px-4 py-6 sm:px-6'
      )}
    >
      <div className="mx-auto w-full max-w-[640px] space-y-5">
        <CustomerPageHeader
          tenantName={tenantName}
          title="Đặt lịch hẹn"
          description="Chọn dịch vụ, điểm phục vụ, khung giờ và hoàn tất thông tin đặt hẹn."
          leading={
            isWidget || isInsideShell ? null : (
              <Link
                href={`/${encodeURIComponent(tenantSlug)}`}
                className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-nt-tenant-brand-ink underline-offset-4 hover:underline"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Quay lại danh mục dịch vụ
              </Link>
            )
          }
        />

        <BookingStepper currentStep={currentStep} hasHold={Boolean(activeHold)} />

        {activeHold ? (
          <HoldCountdownBanner
            holdingExpiresAt={activeHold.holding.holdingExpiresAt}
            slotLabel={formatSlotTimeRange(activeHold.slot.slotStart, activeHold.slot.slotEnd)}
            presentation={presentation}
            isReleasing={isReleasingHold}
            isExtending={isExtendingHold}
            onRelease={handleReleaseActiveHold}
            onExtend={handleExtendActiveHold}
            onExpired={handleHoldExpired}
          />
        ) : null}

        {currentStep === 1 ? (
          <div className="space-y-5 rounded-nt-ticket border border-nt-rule bg-nt-customer-card p-3 min-[360px]:p-4 sm:p-5">
            <section className="space-y-2.5" aria-label="Chọn dịch vụ">
              <h2
                ref={step1HeadingRef}
                tabIndex={-1}
                className="text-sm font-semibold text-nt-ink focus:outline-none"
              >
                Dịch vụ
              </h2>
              {servicesQuery.isPending ? (
                <CardListSkeleton
                  count={3}
                  itemHeightClassName="h-12"
                  surface="bare"
                  compact
                  label="Đang tải danh mục dịch vụ..."
                />
              ) : servicesQuery.isError ? (
                <Alert variant="destructive" className="space-y-2">
                  <TriangleExclamationPoint className="h-4 w-4" aria-hidden="true" />
                  <AlertDescription className="space-y-2">
                    <p>{resolveDiscoveryErrorMessage(servicesQuery.error)}</p>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => void servicesQuery.refetch()}
                    >
                      <RefreshCw className="h-4 w-4" aria-hidden="true" />
                      Thử lại
                    </Button>
                  </AlertDescription>
                </Alert>
              ) : activeServices.length === 0 ? (
                <p className="rounded-nt-pane border border-nt-rule bg-nt-well px-3.5 py-3 text-sm text-nt-ink-muted">
                  Cơ sở hiện chưa có dịch vụ nào mở đặt lịch.
                </p>
              ) : selectedService ? (
                <div className="flex items-center justify-between gap-3 rounded-nt-pane border border-nt-rule bg-nt-well/60 px-3.5 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-nt-ink">
                      {selectedService.serviceName}
                    </p>
                    <p className="mt-0.5 font-tabular text-xs text-nt-ink-muted">
                      {selectedService.standardDuration} phút · {formatVnd(selectedService.price)}
                    </p>
                  </div>
                  {activeServices.length > 1 ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setIsServiceSheetOpen(true)}
                      className="min-h-[44px] shrink-0 border-nt-rule-strong bg-nt-customer-card text-nt-tenant-brand-ink hover:bg-nt-tenant-brand-wash"
                    >
                      Đổi dịch vụ
                    </Button>
                  ) : null}
                </div>
              ) : (
                <RadioCardGroup
                  aria-label="Dịch vụ"
                  value={selectedServiceId ?? ''}
                  onValueChange={handleSelectService}
                  className="grid gap-2"
                >
                  {activeServices.map((service) => (
                    <RadioCardItem key={service.id} value={service.id} tone="tenant">
                      <div>
                        <p className="text-sm font-semibold">{service.serviceName}</p>
                        <p className="font-tabular text-xs text-nt-ink-muted">
                          {service.standardDuration} phút
                        </p>
                      </div>
                      <span className="font-tabular text-sm font-bold text-nt-ink">
                        {formatVnd(service.price)}
                      </span>
                    </RadioCardItem>
                  ))}
                </RadioCardGroup>
              )}
            </section>

            {selectedService ? (
              directoryQuery.isPending ? (
                <CardListSkeleton
                  count={3}
                  itemHeightClassName="h-12"
                  surface="bare"
                  compact
                  label="Đang tải lịch phục vụ..."
                />
              ) : directoryQuery.isError ? (
                <Alert variant="destructive" className="space-y-2">
                  <TriangleExclamationPoint className="h-4 w-4" aria-hidden="true" />
                  <AlertTitle>Không thể tải lịch phục vụ</AlertTitle>
                  <AlertDescription className="space-y-2">
                    <p>
                      {directoryQuery.error instanceof BookingApiError
                        ? directoryQuery.error.message
                        : 'Không thể tải danh sách điểm phục vụ. Vui lòng thử lại.'}
                    </p>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => void directoryQuery.refetch()}
                    >
                      <RefreshCw className="h-4 w-4" aria-hidden="true" />
                      Thử lại
                    </Button>
                  </AlertDescription>
                </Alert>
              ) : directory ? (
                <div className="space-y-5 border-t border-nt-rule pt-4">
                  <ServicePointDirectoryPicker
                    servicePointSelectionMode={directory.servicePointSelectionMode}
                    servicePoints={directory.servicePoints}
                    selectedServicePointId={selectedServicePointId}
                    onSelectServicePoint={handleSelectServicePoint}
                  />

                  <BookingDatePicker
                    windowDates={directory.windowDates}
                    enabledDates={enabledDates}
                    selectedDate={effectiveSelectedDate}
                    visibleMonth={activeVisibleMonth}
                    isLoadingAvailability={
                      Boolean(activeVisibleMonth) && availabilityQuery.isPending
                    }
                    emptyMessage={
                      selectedServicePoint
                        ? undefined
                        : 'Chưa có khung giờ trống trong tháng này. Vui lòng chọn tháng khác hoặc thử lại sau.'
                    }
                    onVisibleMonthChange={setVisibleMonthOverride}
                    onSelectDate={handleSelectDate}
                  />
                </div>
              ) : null
            ) : null}
          </div>
        ) : null}

        {currentStep === 2 && selectedService && effectiveSelectedDate ? (
          <div className="space-y-4 rounded-nt-ticket border border-nt-rule bg-nt-customer-card p-4 sm:p-5">
            <h2
              ref={step2HeadingRef}
              tabIndex={-1}
              className="text-sm font-semibold text-nt-ink focus:outline-none"
            >
              Chọn khung giờ
            </h2>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-nt-pane border border-nt-rule bg-nt-well px-3.5 py-2.5">
              <div className="space-y-0.5 text-sm">
                <p className="font-semibold text-nt-ink">{selectedService.serviceName}</p>
                <p className="text-xs text-nt-ink-muted">
                  {selectedServicePointName} · Ngày{' '}
                  <span className="font-tabular font-semibold">{effectiveSelectedDate}</span>
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setCurrentStep(1)}
                className="min-h-[44px]"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Thay đổi
              </Button>
            </div>

            {step2AlertMessage ? (
              <Alert variant="warning">
                <TriangleExclamationPoint className="h-4 w-4" aria-hidden="true" />
                <AlertDescription>{step2AlertMessage}</AlertDescription>
              </Alert>
            ) : null}

            {conflictState ? (
              <SlotConflictRecovery
                message={conflictState.message}
                alternatives={conflictState.alternatives}
                isDisabled={isHoldingSlot}
                onSelectAlternative={handleSelectSlot}
              />
            ) : null}

            {renderDelegatedBookingSlot ? (
              renderDelegatedBookingSlot({
                enabled: isDelegatedEnabled,
                disabled: Boolean(pendingOtpSlot || isHoldingSlot),
                onToggle: handleDelegatedToggle,
              })
            ) : (
              <DelegatedBookingSwitchCard
                labelId="delegated-booking-label"
                enabled={isDelegatedEnabled}
                disabled={Boolean(pendingOtpSlot || isHoldingSlot)}
                description="Người nhận sẽ xác minh email trước khi giữ chỗ khung giờ."
                onToggle={handleDelegatedToggle}
              />
            )}

            <TimeSlotGrid
              slots={slotsQuery.data ?? []}
              selectedServicePointId={selectedServicePointId}
              minLeadTimeHours={directory?.minLeadTimeHours ?? 0}
              timeZone={directory?.timeZone}
              isLoading={slotsQuery.isPending || isHoldingSlot}
              isDisabled={Boolean(pendingOtpSlot || isHoldingSlot)}
              emptyMessage={
                isSlotsAppt009 && slotsQuery.error instanceof BookingApiError
                  ? slotsQuery.error.message
                  : 'Không còn khung giờ trống phù hợp cho lựa chọn hiện tại.'
              }
              errorMessage={slotsErrorMessage}
              onRetry={() => void slotsQuery.refetch()}
              onSelectSlot={handleSelectSlot}
            />
          </div>
        ) : null}

        {currentStep === 3 && activeHold && activeBookingContact ? (
          <div className="space-y-4 rounded-nt-ticket border border-nt-rule bg-nt-customer-card p-4 sm:p-5">
            <h2
              ref={step3HeadingRef}
              tabIndex={-1}
              className="text-sm font-semibold text-nt-ink focus:outline-none"
            >
              Thông tin liên hệ
            </h2>
            {renderDelegatedBookingSlot ? (
              renderDelegatedBookingSlot({
                enabled: isDelegatedEnabled,
                disabled: isSubmitting,
                onToggle: handleStep3DelegatedToggle,
              })
            ) : (
              <DelegatedBookingSwitchCard
                labelId="delegated-booking-step3-label"
                enabled={isDelegatedEnabled}
                disabled={isSubmitting}
                description="Đổi sang đặt lịch bằng email xác minh của người nhận."
                onToggle={handleStep3DelegatedToggle}
              />
            )}
            <ContactDetailsForm
              key={`${isDelegatedEnabled ? 'delegated' : 'self'}:${activeBookingContact.verifiedEmail}:${activeBookingContact.claimedPhone ?? ''}`}
              verifiedEmail={activeBookingContact.verifiedEmail}
              emailLocked={
                isDelegatedEnabled ||
                activeBookingContact.source !== 'widget' ||
                activeBookingContact.verifiedEmail !== ''
              }
              claimedPhone={activeBookingContact.claimedPhone}
              initialCustomerName={
                contactDraft.customerName ||
                (activeBookingContact.source === 'widget'
                  ? (activeBookingContact.assertedFullName ?? '')
                  : '')
              }
              initialNotes={contactDraft.notes}
              selectedServicePointName={selectedServicePointName}
              isSubmitting={isSubmitting}
              submitErrorMessage={submitErrorMessage}
              fieldErrors={submitFieldErrors}
              appt017Recovery={appt017Recovery}
              onDraftChange={setContactDraft}
              onBackToSlots={() => {
                void handleReleaseActiveHold();
              }}
              onSubmit={handleStep3Submit}
            />
          </div>
        ) : null}

        <ServiceSwitcherSheet
          open={isServiceSheetOpen && activeServices.length > 1}
          onOpenChange={setIsServiceSheetOpen}
          services={activeServices}
          selectedServiceId={selectedServiceId}
          presentation={presentation}
          onSelectService={handleSelectService}
        />

        {(() => {
          const isDelegatedOtpOpen =
            pendingStep3SwitchMode === 'delegated' ||
            (pendingStep3SwitchMode === null && Boolean(pendingOtpSlot) && isDelegatedEnabled);
          return (
            <EmailOtpSheet
              open={Boolean(pendingOtpSlot) || Boolean(pendingStep3SwitchMode)}
              tenantCode={tenantSlug}
              purpose={isDelegatedOtpOpen ? 'delegated' : 'session'}
              disallowedEmail={isDelegatedOtpOpen ? selfSession?.verifiedEmail : undefined}
              onSendOtp={
                isDelegatedOtpOpen ? (onSendDelegatedOtp ?? sendDelegatedBookingOtp) : undefined
              }
              onVerifyOtp={
                isDelegatedOtpOpen ? (onVerifyDelegatedOtp ?? verifyDelegatedBookingOtp) : undefined
              }
              onClose={() => {
                setPendingOtpSlot(null);
                setPendingStep3SwitchMode(null);
              }}
              onVerified={handleOtpVerified}
            />
          );
        })()}
      </div>
    </CustomerMainSurface>
  );
}
