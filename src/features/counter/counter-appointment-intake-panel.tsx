'use client';

import { CalendarCheck, Clock, Footprints, RefreshCw } from 'lucide-react';
import type { FormEvent } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';

import type { CounterReceptionPoint } from './counter-intake.schema';

export type AppointmentPanelState =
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

export interface CounterAppointmentIntakePanelProps {
  selectedPoint: CounterReceptionPoint | null;
  appointmentInput: string;
  onAppointmentInputChange: (value: string) => void;
  isSubmitting: boolean;
  fieldError: string | null;
  panel: AppointmentPanelState | null;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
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
  return (
    <>
      <form onSubmit={onSubmit} className="space-y-3" noValidate>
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
            onChange={(event) => onAppointmentInputChange(event.target.value)}
            disabled={!selectedPoint || isSubmitting}
            placeholder="Ví dụ: APT-20261220-0001"
            className="min-h-11 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink placeholder:text-nt-ink-subtle focus:border-nt-brand focus:outline-none disabled:opacity-60"
          />
          <p className="text-xs text-nt-ink-subtle">
            Nhập mã lịch hẹn hoặc quét mã QR lịch hẹn của khách.
          </p>
          {fieldError ? (
            <p role="alert" className="text-xs font-medium text-nt-crimson-ink">
              {fieldError}
            </p>
          ) : null}
        </div>

        <button
          type="submit"
          disabled={!selectedPoint || isSubmitting}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-nt-control bg-nt-tenant-brand px-4 text-sm font-semibold text-nt-tenant-brand-contrast transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          <CalendarCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{isSubmitting ? 'Đang check-in...' : 'Check-in lịch hẹn'}</span>
        </button>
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
              {panel.slotStart ? (
                <p className="font-tabular font-medium">Giờ hẹn: {panel.slotStart}</p>
              ) : null}
              {panel.earliestCheckInAt ? (
                <p className="font-tabular font-medium">
                  Thời điểm check-in sớm nhất: {panel.earliestCheckInAt}
                </p>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onRetry}
            className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-nt-control border border-nt-amber-border bg-nt-surface px-4 text-sm font-semibold text-nt-ink hover:bg-nt-well disabled:opacity-60"
          >
            <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Thử lại</span>
          </button>
        </div>
      ) : null}

      {panel?.kind === 'late' ? (
        <div
          role="alert"
          data-appointment-recovery="late"
          className="space-y-3 rounded-nt-pane border border-nt-crimson-border bg-nt-crimson-wash p-4 text-sm text-nt-crimson-ink"
        >
          <p className="font-semibold">Đã quá khung giờ check-in</p>
          <p>{panel.message}</p>
          <button
            type="button"
            onClick={() => onSwitchToWalkIn(panel.serviceId)}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-nt-control bg-nt-tenant-brand px-4 text-sm font-semibold text-nt-tenant-brand-contrast transition-opacity hover:opacity-90"
          >
            <Footprints className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Lấy số vãng lai</span>
          </button>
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
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onRetry}
            className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-nt-control border border-nt-amber-border bg-nt-surface px-4 text-sm font-semibold text-nt-ink hover:bg-nt-well disabled:opacity-60"
          >
            <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Thử lại</span>
          </button>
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
          <button
            type="button"
            onClick={onReloadReceptionPoints}
            className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-nt-control border border-nt-crimson-border bg-nt-surface px-4 text-sm font-semibold text-nt-ink hover:bg-nt-well"
          >
            <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Tải lại Điểm tiếp đón</span>
          </button>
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
