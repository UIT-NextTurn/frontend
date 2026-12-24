'use client';

import { CalendarCheck, Clock, Footprints, RefreshCw } from 'lucide-react';
import { useState, type FormEvent } from 'react';

import { Button } from '@/components/ui/button';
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
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [earlyState, setEarlyState] = useState<EarlyCheckInState | null>(null);
  const [lateState, setLateState] = useState<LateCheckInState | null>(null);

  const submitCheckIn = async () => {
    const trimmed = appointmentInput.trim();
    setFieldError(null);
    setGeneralError(null);
    setEarlyState(null);
    setLateState(null);

    if (!trimmed) {
      setFieldError('Vui lòng nhập mã lịch hẹn hoặc mã QR lịch hẹn của bạn.');
      return;
    }

    setIsSubmitting(true);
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

        if (err.data?.appointmentId || err.data?.qrToken) {
          setFieldError(err.data.appointmentId ?? err.data.qrToken ?? null);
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
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitCheckIn();
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <label
            htmlFor="checkin-appointment-input"
            className="block text-sm font-medium text-nt-ink"
          >
            Mã lịch hẹn hoặc mã QR lịch hẹn
          </label>
          <input
            id="checkin-appointment-input"
            name="appointmentId"
            type="text"
            value={appointmentInput}
            onChange={(e) => onAppointmentInputChange(e.target.value)}
            placeholder="Ví dụ: APT-20261217-0001"
            className="min-h-12 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3.5 text-base text-nt-ink placeholder:text-nt-ink-subtle focus:border-nt-brand focus:outline-none"
          />
          <p className="text-xs text-nt-ink-subtle">
            Bạn có thể làm thủ tục tiếp đón từ 15 phút trước đến 10 phút sau giờ hẹn.
          </p>
          {fieldError ? (
            <p role="alert" className="text-xs font-medium text-nt-crimson-ink">
              {fieldError}
            </p>
          ) : null}
        </div>

        <Button
          type="submit"
          size="lg"
          disabled={isSubmitting}
          className="w-full bg-nt-tenant-brand text-nt-tenant-brand-contrast hover:bg-nt-tenant-brand/90 focus-visible:ring-nt-tenant-brand/25"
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
            onClick={() => void submitCheckIn()}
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
              className="w-full bg-nt-tenant-brand text-nt-tenant-brand-contrast hover:bg-nt-tenant-brand/90 focus-visible:ring-nt-tenant-brand/25"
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
