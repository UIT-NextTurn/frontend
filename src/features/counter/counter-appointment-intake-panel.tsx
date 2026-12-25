'use client';

import { AlertCircle, CalendarCheck, Clock, Footprints, RefreshCw } from 'lucide-react';
import type { FormEvent } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';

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
  | {
      kind: 'rule_error';
      message: string;
      slotStart?: string | null;
      earliestCheckInAt?: string | null;
    }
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
        <FormField
          id="intake-appointment-input"
          label="Mã lịch hẹn hoặc mã QR lịch hẹn"
          hint="Nhập mã lịch hẹn hoặc quét mã QR lịch hẹn của khách."
          error={fieldError}
          errorRole="alert"
          labelClassName="text-sm font-medium"
        >
          <Input
            name="appointmentId"
            type="text"
            value={appointmentInput}
            onChange={(event) => onAppointmentInputChange(event.target.value)}
            disabled={!selectedPoint || isSubmitting}
            placeholder="Ví dụ: APT-20261220-0001"
            className="min-h-11 px-3 py-2"
          />
        </FormField>

        <Button type="submit" disabled={!selectedPoint || isSubmitting} className="w-full">
          <CalendarCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{isSubmitting ? 'Đang check-in...' : 'Check-in lịch hẹn'}</span>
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
          <Button
            type="button"
            variant="outline"
            disabled={isSubmitting}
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
          <p className="font-semibold">Đã quá khung giờ check-in</p>
          <p>{panel.message}</p>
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
            disabled={isSubmitting}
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
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">Không thể check-in lịch hẹn</p>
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
