'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { CircleExclamationPoint, CalendarCheck, Clock, Footprints, RefreshCw } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Controller, useForm } from 'react-hook-form';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { formatBackendTimestamp } from '@/lib/bff/timestamp';

import {
  counterAppointmentFormSchema,
  type CounterAppointmentFormInput,
  type CounterAppointmentFormOutput,
  type CounterReceptionPoint,
} from './counter-intake.schema';

function formatCheckInWindowTimestamp(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  return formatBackendTimestamp(value) ?? value;
}

export interface CheckInWindowMetadata {
  currentDateTime?: string | null;
  slotStart?: string | null;
  slotStartAt?: string | null;
  earliestCheckInAt?: string | null;
  latestCheckInAt?: string | null;
}

function CheckInWindowDetails({
  currentDateTime,
  slotStart,
  slotStartAt,
  earliestCheckInAt,
  latestCheckInAt,
}: CheckInWindowMetadata) {
  const formattedCurrent = formatCheckInWindowTimestamp(currentDateTime);
  const formattedSlotStart = formatCheckInWindowTimestamp(slotStartAt ?? slotStart);
  const formattedEarliest = formatCheckInWindowTimestamp(earliestCheckInAt);
  const formattedLatest = formatCheckInWindowTimestamp(latestCheckInAt);

  if (!formattedCurrent && !formattedSlotStart && !formattedEarliest && !formattedLatest) {
    return null;
  }

  return (
    <div className="space-y-1">
      {formattedCurrent ? (
        <p className="font-tabular font-medium" data-testid="checkin-current-datetime">
          Thời gian hiện tại: {formattedCurrent}
        </p>
      ) : null}
      {formattedSlotStart ? (
        <p className="font-tabular font-medium" data-testid="checkin-slot-start">
          Giờ hẹn: {formattedSlotStart}
        </p>
      ) : null}
      {formattedEarliest ? (
        <p className="font-tabular font-medium" data-testid="checkin-earliest-at">
          Thời điểm check-in sớm nhất: {formattedEarliest}
        </p>
      ) : null}
      {formattedLatest ? (
        <p className="font-tabular font-medium" data-testid="checkin-latest-at">
          Thời điểm check-in muộn nhất: {formattedLatest}
        </p>
      ) : null}
    </div>
  );
}

export type AppointmentPanelState =
  | { kind: 'checkin003'; message: string }
  | { kind: 'expired'; message: string }
  | ({
      kind: 'early';
      message: string;
      slotStart: string | null;
      earliestCheckInAt: string | null;
    } & CheckInWindowMetadata)
  | ({
      kind: 'late';
      message: string;
      serviceId: string | null;
    } & CheckInWindowMetadata)
  | ({
      kind: 'rule_error';
      message: string;
    } & CheckInWindowMetadata)
  | { kind: 'general'; message: string };

export interface CounterAppointmentIntakePanelProps {
  selectedPoint: CounterReceptionPoint | null;
  appointmentInput: string;
  onAppointmentInputChange: (value: string) => void;
  isSubmitting: boolean;
  fieldError: string | null;
  panel: AppointmentPanelState | null;
  onSubmit: (appointmentInput: string) => void | Promise<void>;
  onRetry: () => void;
  onSwitchToWalkIn: (preselectedServiceId?: string | null) => void;
  onReloadReceptionPoints: () => void;
}

/**
 * Appointment check-in form with early, late, expired, inactive, field, and
 * general recovery panels for Counter Staff desk intake.
 */
export function CounterAppointmentIntakePanel({
  selectedPoint,
  appointmentInput,
  onAppointmentInputChange,
  isSubmitting,
  fieldError,
  panel,
  onSubmit,
  onRetry,
  onSwitchToWalkIn,
  onReloadReceptionPoints,
}: CounterAppointmentIntakePanelProps) {
  const {
    control,
    handleSubmit,
    reset,
    setError,
    clearErrors,
    setValue,
    formState: { errors, isSubmitting: isFormSubmitting },
  } = useForm<CounterAppointmentFormInput, unknown, CounterAppointmentFormOutput>({
    resolver: zodResolver(counterAppointmentFormSchema),
    defaultValues: {
      appointmentInput,
    },
  });

  useEffect(() => {
    setValue('appointmentInput', appointmentInput, { shouldValidate: false });
  }, [appointmentInput, setValue]);

  useEffect(() => {
    if (fieldError) {
      setError('appointmentInput', { type: 'server', message: fieldError });
    } else {
      clearErrors('appointmentInput');
    }
  }, [fieldError, setError, clearErrors]);

  const selectedPointId = selectedPoint?.id ?? null;
  const previousPointIdRef = useRef(selectedPointId);
  useEffect(() => {
    if (previousPointIdRef.current === selectedPointId) {
      return;
    }
    previousPointIdRef.current = selectedPointId;
    reset({ appointmentInput });
  }, [selectedPointId, appointmentInput, reset]);

  const busy = isSubmitting || isFormSubmitting;

  return (
    <>
      <form
        onSubmit={handleSubmit(
          async (values) => {
            await onSubmit(values.appointmentInput);
          },
          async () => {
            if (!selectedPoint) {
              clearErrors('appointmentInput');
              await onSubmit('');
            }
          }
        )}
        className="space-y-3"
        noValidate
      >
        <Controller
          control={control}
          name="appointmentInput"
          render={({ field }) => (
            <FormField
              id="intake-appointment-input"
              label="Mã lịch hẹn hoặc mã QR lịch hẹn"
              required
              hint="Nhập mã lịch hẹn hoặc quét mã QR lịch hẹn của khách."
              error={errors.appointmentInput?.message}
              errorRole="alert"
              labelClassName="text-sm font-medium"
            >
              <Input
                ref={field.ref}
                name="appointmentId"
                type="text"
                required
                value={field.value}
                onBlur={field.onBlur}
                onChange={(event) => {
                  field.onChange(event.target.value);
                  onAppointmentInputChange(event.target.value);
                }}
                disabled={!selectedPoint || busy}
                placeholder="Ví dụ: APT-20261220-0001"
                className="min-h-11 px-3 py-2"
              />
            </FormField>
          )}
        />

        <Button type="submit" disabled={!selectedPoint || busy} className="w-full">
          <CalendarCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{busy ? 'Đang check-in...' : 'Check-in lịch hẹn'}</span>
        </Button>
      </form>

      {panel?.kind === 'early' ? (
        <div
          role="alert"
          data-appointment-recovery="early"
          className="space-y-3 rounded-nt-pane border border-nt-amber-border bg-nt-amber-wash p-4 text-sm text-nt-amber-ink"
        >
          <div className="flex items-start gap-2.5">
            <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">Chưa đến giờ check-in</p>
              <p>{panel.message}</p>
              <CheckInWindowDetails
                currentDateTime={panel.currentDateTime}
                slotStart={panel.slotStart}
                slotStartAt={panel.slotStartAt}
                earliestCheckInAt={panel.earliestCheckInAt}
                latestCheckInAt={panel.latestCheckInAt}
              />
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={onRetry}
            className="w-full border-nt-amber-ink bg-nt-surface"
          >
            <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Thử lại</span>
          </Button>
        </div>
      ) : null}

      {panel?.kind === 'late' ? (
        <div
          role="alert"
          data-appointment-recovery="late"
          className="space-y-3 rounded-nt-pane border border-nt-crimson-border bg-nt-crimson-wash p-4 text-sm text-nt-crimson-ink"
        >
          <div className="space-y-1">
            <p className="font-semibold">Đã quá khung giờ check-in</p>
            <p>{panel.message}</p>
            <CheckInWindowDetails
              currentDateTime={panel.currentDateTime}
              slotStart={panel.slotStart}
              slotStartAt={panel.slotStartAt}
              earliestCheckInAt={panel.earliestCheckInAt}
              latestCheckInAt={panel.latestCheckInAt}
            />
          </div>
          <Button
            type="button"
            onClick={() => onSwitchToWalkIn(panel.serviceId)}
            className="w-full"
          >
            <Footprints className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Lấy số vãng lai</span>
          </Button>
        </div>
      ) : null}

      {panel?.kind === 'expired' ? (
        <div
          role="alert"
          data-appointment-recovery="expired"
          className="space-y-3 rounded-nt-pane border border-nt-amber-border bg-nt-amber-wash p-4 text-sm text-nt-amber-ink"
        >
          <p className="font-semibold">Mã QR Điểm tiếp đón đã hết hạn</p>
          <p>{panel.message}</p>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={onRetry}
            className="w-full border-nt-amber-ink bg-nt-surface"
          >
            <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Thử lại</span>
          </Button>
        </div>
      ) : null}

      {panel?.kind === 'checkin003' ? (
        <div
          role="alert"
          data-appointment-recovery="inactive"
          className="space-y-3 rounded-nt-pane border border-nt-crimson-border bg-nt-crimson-wash p-4 text-sm text-nt-crimson-ink"
        >
          <p className="font-semibold">Điểm tiếp đón đang tạm ngưng</p>
          <p>{panel.message}</p>
          <Button
            type="button"
            variant="outline"
            onClick={onReloadReceptionPoints}
            className="w-full border-nt-crimson-ink bg-nt-surface"
          >
            <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Tải lại Điểm tiếp đón</span>
          </Button>
        </div>
      ) : null}

      {panel?.kind === 'rule_error' ? (
        <div
          role="alert"
          data-appointment-recovery="rule_error"
          data-testid="appointment-rule-error"
          className="space-y-2 rounded-nt-pane border border-nt-crimson-border bg-nt-crimson-wash p-4 text-sm text-nt-crimson-ink"
        >
          <div className="flex items-start gap-2">
            <CircleExclamationPoint className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">Không thể check-in lịch hẹn</p>
              <p>{panel.message}</p>
              <CheckInWindowDetails
                currentDateTime={panel.currentDateTime}
                slotStart={panel.slotStart}
                slotStartAt={panel.slotStartAt}
                earliestCheckInAt={panel.earliestCheckInAt}
                latestCheckInAt={panel.latestCheckInAt}
              />
            </div>
          </div>
        </div>
      ) : null}

      {panel?.kind === 'general' ? (
        <Alert
          variant="destructive"
          data-appointment-recovery="general"
          data-testid="appointment-general-error"
        >
          <AlertDescription>{panel.message}</AlertDescription>
        </Alert>
      ) : null}
    </>
  );
}
