'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { CalendarCheck, Clock, Footprints, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';

import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import {
  appointmentCheckInFormSchema,
  type AppointmentCheckInFormInput,
  type AppointmentCheckInFormOutput,
} from '@/features/check-in/check-in.schema';
import type { ProjectedPublicTicket } from '@/lib/bff/public-projections';
import { formatBackendTimestamp } from '@/lib/bff/timestamp';

export interface AppointmentCheckInTabProps {
  tenantSlug: string;
  receptionQrToken: string;
  supportsWalkIn: boolean;
  appointmentInput: string;
  onAppointmentInputChange: (value: string) => void;
  onIssuedTicket: (ticket: ProjectedPublicTicket) => void;
  onDynamicQrExpired: () => void;
  onSwitchToWalkIn: (serviceId?: string | null) => void;
}

interface AppointmentErrorPayload {
  errorCode?: string;
  message?: string;
  data?: Record<string, string>;
  meta?: {
    slotStart?: string | null;
    earliestCheckInAt?: string | null;
    serviceId?: string | null;
  };
}

interface EarlyCheckInState {
  message: string;
  slotStartLabel: string | null;
  earliestLabel: string | null;
}

interface LateCheckInState {
  message: string;
  serviceId: string | null;
}

function formatTimeOnly(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  return (
    formatBackendTimestamp(raw, {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }) ?? raw
  );
}

function isLikelyAppointmentQrToken(value: string): boolean {
  // Appointment codes look like APT-YYYYMMDD-0001 or UUIDs; signed QR tokens are longer/contain dots.
  return value.includes('.') || value.length > 48;
}

/**
 * `Tôi đã đặt lịch hẹn` tab on `/<tenantSlug>/check-in` (Ticket 05, ISS-010 §C4).
 * Handles `TICKET_012` (early check-in, manual `Thử lại`, no walk-in switch, no
 * background timer), `TICKET_013` (late no-show, switch to `Lấy số vãng lai`
 * with preselected `serviceId`), and `CHECKIN_005` (routes to fresh-scan screen
 * with draft preserved).
 */
export function AppointmentCheckInTab({
  tenantSlug,
  receptionQrToken,
  supportsWalkIn,
  appointmentInput,
  onAppointmentInputChange,
  onIssuedTicket,
  onDynamicQrExpired,
  onSwitchToWalkIn,
}: AppointmentCheckInTabProps) {
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [earlyState, setEarlyState] = useState<EarlyCheckInState | null>(null);
  const [lateState, setLateState] = useState<LateCheckInState | null>(null);

  const {
    control,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<AppointmentCheckInFormInput, unknown, AppointmentCheckInFormOutput>({
    resolver: zodResolver(appointmentCheckInFormSchema),
    defaultValues: {
      appointmentInput,
    },
  });

  useEffect(() => {
    setValue('appointmentInput', appointmentInput, { shouldValidate: false });
  }, [appointmentInput, setValue]);

  const onValidSubmit = async (values: AppointmentCheckInFormOutput) => {
    const trimmed = values.appointmentInput;
    setGeneralError(null);
    setEarlyState(null);
    setLateState(null);

    try {
      const payloadBody = isLikelyAppointmentQrToken(trimmed)
        ? { qrToken: trimmed, receptionQrToken }
        : { appointmentId: trimmed, receptionQrToken };

      const response = await fetch(
        `/api/public/${encodeURIComponent(tenantSlug)}/check-in/appointment`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payloadBody),
        }
      );

      const json = (await response.json()) as
        { success: true; data: ProjectedPublicTicket } | AppointmentErrorPayload;

      if (!response.ok) {
        const err = json as AppointmentErrorPayload;

        if (err.errorCode === 'CHECKIN_005') {
          onDynamicQrExpired();
          return;
        }

        if (err.errorCode === 'TICKET_012') {
          setEarlyState({
            message:
              err.message ??
              'Chưa đến thời điểm tiếp đón cho lịch hẹn này. Bạn có thể làm thủ tục tiếp đón trước giờ hẹn tối đa 15 phút.',
            slotStartLabel: formatTimeOnly(err.meta?.slotStart),
            earliestLabel: formatTimeOnly(err.meta?.earliestCheckInAt),
          });
          return;
        }

        if (err.errorCode === 'TICKET_013') {
          setLateState({
            message: err.message ?? 'Lịch hẹn đã quá khung giờ tiếp đón và được ghi nhận vắng mặt.',
            serviceId: err.meta?.serviceId ?? null,
          });
          return;
        }

        const fieldMessage = err.data?.appointmentId ?? err.data?.qrToken;
        if (fieldMessage) {
          setError('appointmentInput', { type: 'server', message: fieldMessage });
          return;
        }

        setGeneralError(
          err.message ??
            'Không thể xác nhận tiếp đón lịch hẹn lúc này. Vui lòng kiểm tra lại mã lịch hẹn.'
        );
        return;
      }

      const issued = (json as { success: true; data: ProjectedPublicTicket }).data;
      onIssuedTicket(issued);
    } catch {
      setGeneralError('Không thể kết nối đến nền tảng tiếp đón. Vui lòng thử lại.');
    }
  };

  const handleInvalidSubmit = () => {
    setGeneralError(null);
    setEarlyState(null);
    setLateState(null);
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleSubmit(onValidSubmit, handleInvalidSubmit)}
        className="space-y-4"
        noValidate
      >
        <Controller
          control={control}
          name="appointmentInput"
          render={({ field }) => (
            <FormField
              id="checkin-appointment-input"
              label="Mã lịch hẹn hoặc mã QR lịch hẹn"
              required
              hint="Bạn có thể làm thủ tục tiếp đón từ 15 phút trước đến 10 phút sau giờ hẹn."
              error={errors.appointmentInput?.message}
              errorRole="alert"
              labelClassName="text-sm font-medium"
            >
              <Input
                ref={field.ref}
                name="appointmentId"
                type="text"
                value={field.value}
                onBlur={field.onBlur}
                onChange={(e) => {
                  field.onChange(e.target.value);
                  onAppointmentInputChange(e.target.value);
                }}
                placeholder="Ví dụ: APT-20261217-0001"
                className="min-h-12 text-base"
              />
            </FormField>
          )}
        />

        <Button
          type="submit"
          size="lg"
          disabled={isSubmitting}
          className="w-full bg-nt-tenant-brand text-nt-tenant-brand-contrast hover:bg-nt-tenant-brand/90"
        >
          <CalendarCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{isSubmitting ? 'Đang xác nhận...' : 'Xác nhận tiếp đón lịch hẹn'}</span>
        </Button>
      </form>

      {/* TICKET_012: Early check-in — manual retry only, no walk-in switch, no background timer */}
      {earlyState ? (
        <div
          role="alert"
          data-appointment-recovery="early"
          className="space-y-3 rounded-nt-pane border border-nt-amber-border bg-nt-amber-wash p-4 text-sm text-nt-amber-ink"
        >
          <div className="flex items-start gap-2.5">
            <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">Chưa đến giờ tiếp đón</p>
              <p>{earlyState.message}</p>
              {earlyState.slotStartLabel ? (
                <p className="font-tabular font-medium">Giờ hẹn: {earlyState.slotStartLabel}</p>
              ) : null}
              {earlyState.earliestLabel ? (
                <p className="font-tabular font-medium">
                  Thời điểm tiếp đón sớm nhất: {earlyState.earliestLabel}
                </p>
              ) : null}
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={isSubmitting}
            onClick={() => void handleSubmit(onValidSubmit, handleInvalidSubmit)()}
            className="w-full border-nt-amber-ink bg-nt-surface text-nt-ink hover:bg-nt-well"
          >
            <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Thử lại</span>
          </Button>
        </div>
      ) : null}

      {/* TICKET_013: Late no-show — offer walk-in with preselected serviceId + staff help */}
      {lateState ? (
        <div
          role="alert"
          data-appointment-recovery="late"
          className="space-y-3 rounded-nt-pane border border-nt-crimson-border bg-nt-crimson-wash p-4 text-sm text-nt-crimson-ink"
        >
          <p className="font-semibold">Đã quá khung giờ tiếp đón</p>
          <p>{lateState.message}</p>
          {supportsWalkIn ? (
            <Button
              type="button"
              size="lg"
              onClick={() => onSwitchToWalkIn(lateState.serviceId)}
              className="w-full bg-nt-tenant-brand text-nt-tenant-brand-contrast hover:bg-nt-tenant-brand/90"
            >
              <Footprints className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Lấy số vãng lai</span>
            </Button>
          ) : null}
          <p className="text-xs font-medium text-nt-ink-muted">
            Nếu cần hỗ trợ thêm, vui lòng gặp nhân viên quầy tại điểm tiếp đón.
          </p>
        </div>
      ) : null}

      {generalError ? (
        <div
          role="alert"
          className="rounded-nt-control border border-nt-crimson-border bg-nt-crimson-wash p-3 text-sm text-nt-crimson-ink"
        >
          {generalError}
        </div>
      ) : null}
    </div>
  );
}
