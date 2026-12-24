'use client';

import { AlertTriangle, CalendarX2 } from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  sendDelegatedBookingOtp,
  verifyDelegatedBookingOtp,
} from '@/features/booking/booking-client';
import { EmailOtpSheet, type EmailOtpSheetProps } from '@/features/customer-auth/email-otp-sheet';
import { fetchBookingPolicy } from '@/features/discovery/discovery-api';
import { cn } from '@/lib/utils';

import {
  AppointmentApiError,
  cancelAppointment,
  formatDeadlineExceededMessage,
  resolveAppointmentErrorMessage,
} from './appointment-api';
import { AppointmentPhoneVerificationForm } from './appointment-phone-verification-form';
import {
  type AppointmentPresentation,
  type AppointmentPublic,
  formatAppointmentDate,
  formatSlotRange,
} from './appointment.schema';

export interface CancelAppointmentSheetProps {
  open: boolean;
  tenantSlug: string;
  appointment: AppointmentPublic;
  presentation?: AppointmentPresentation;
  cancellationDeadlineHours?: number;
  onClose: () => void;
  onCancelled: (updated: AppointmentPublic) => void;
  onSendDelegatedOtp?: EmailOtpSheetProps['onSendOtp'];
  onVerifyDelegatedOtp?: EmailOtpSheetProps['onVerifyOtp'];
}

const MAX_CANCEL_REASON_LENGTH = 500;

type VerificationStep = 'idle' | 'delegated_otp' | 'phone';

/**
 * Widget-ready Cancel Appointment sheet. Renders only when `open && canModify === true`,
 * offers an optional `Lý do hủy (không bắt buộc)` field without exposing backend
 * forced-reason behavior, handles dynamic `APPT_007` deadlines, and enforces
 * `delegated_manage` Email OTP for delegated Appointments.
 */
export function CancelAppointmentSheet({
  open,
  tenantSlug,
  appointment,
  presentation = 'web',
  cancellationDeadlineHours,
  onClose,
  onCancelled,
  onSendDelegatedOtp,
  onVerifyDelegatedOtp,
}: CancelAppointmentSheetProps) {
  const reasonInputId = useId();

  const [reason, setReason] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [verificationStep, setVerificationStep] = useState<VerificationStep>('idle');

  const isVisible = open && appointment.canModify;
  const preventClose = isSubmitting || verificationStep !== 'idle';

  async function submitCancel(customerPhone?: string): Promise<void> {
    if (isSubmitting || !appointment.canModify) {
      return;
    }

    const trimmedReason = reason.trim();
    setIsSubmitting(true);
    setErrorText(null);

    try {
      const updated = await cancelAppointment({
        tenantSlug,
        appointmentCode: appointment.appointmentCode,
        cancellationReason: trimmedReason.length > 0 ? trimmedReason : undefined,
        ...(customerPhone ? { customerPhone } : {}),
      });
      setVerificationStep('idle');
      onCancelled(updated);
    } catch (error) {
      if (error instanceof AppointmentApiError) {
        if (error.status === 401 && error.requiresVerification) {
          setVerificationStep(
            error.verificationPurpose === 'delegated_manage' ? 'delegated_otp' : 'phone'
          );
          return;
        }

        if (error.errorCode === 'APPT_007') {
          let deadlineHours = error.cancellationDeadlineHours ?? cancellationDeadlineHours;
          if (deadlineHours === undefined) {
            try {
              const policy = await fetchBookingPolicy(tenantSlug);
              deadlineHours = policy.cancellationDeadlineHours;
            } catch {
              deadlineHours = undefined;
            }
          }
          setErrorText(formatDeadlineExceededMessage(deadlineHours));
          return;
        }

        setErrorText(error.message);
        return;
      }

      setErrorText(resolveAppointmentErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void submitCancel();
  }

  return (
    <>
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
          className="rounded-nt-ticket bg-nt-customer-card p-5"
        >
          <div className="mb-4 flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <CalendarX2
                  className="h-5 w-5 shrink-0 text-nt-crimson-ink"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <DialogTitle className="text-base font-bold leading-snug text-nt-ink">
                  Hủy lịch hẹn
                </DialogTitle>
              </div>
              <DialogDescription className="text-sm text-nt-ink-muted">
                {appointment.serviceName} · {formatAppointmentDate(appointment.workDate)},{' '}
                {formatSlotRange(appointment.slotStart, appointment.slotEnd)}
              </DialogDescription>
              <p className="font-mono text-xs font-semibold text-nt-ink-subtle">
                {appointment.appointmentCode}
              </p>
            </div>
            <DialogCloseButton disabled={isSubmitting} />
          </div>

          {errorText ? (
            <Alert variant="destructive" className="mb-4">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              <AlertDescription>{errorText}</AlertDescription>
            </Alert>
          ) : null}

          {verificationStep === 'phone' ? (
            <div className="space-y-3">
              <p className="text-sm text-nt-ink-muted">
                Vui lòng nhập số điện thoại đã đặt lịch để hoàn tất hủy lịch hẹn.
              </p>
              <AppointmentPhoneVerificationForm
                appointmentCode={appointment.appointmentCode}
                presentation={presentation}
                submitLabel="Xác minh và hủy lịch"
                onSubmit={(phone) => submitCancel(phone)}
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
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor={reasonInputId}>Lý do hủy (không bắt buộc)</Label>
                  <span className="font-tabular text-xs text-nt-ink-subtle">
                    {reason.length}/{MAX_CANCEL_REASON_LENGTH}
                  </span>
                </div>
                <textarea
                  id={reasonInputId}
                  rows={3}
                  maxLength={MAX_CANCEL_REASON_LENGTH}
                  disabled={isSubmitting}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Chia sẻ lý do nếu bạn muốn cơ sở nắm thông tin..."
                  className={cn(
                    'w-full rounded-nt-control border border-nt-rule-strong bg-nt-customer-card px-3 py-2 text-sm text-nt-ink placeholder:text-nt-ink-subtle focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-nt-tenant-brand/20 disabled:cursor-not-allowed disabled:opacity-60'
                  )}
                />
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <Button
                  type="button"
                  variant="secondary"
                  size="lg"
                  disabled={isSubmitting}
                  onClick={onClose}
                  className="min-h-[48px] flex-1"
                >
                  Giữ lại lịch hẹn
                </Button>
                <Button
                  type="submit"
                  variant="destructive"
                  size="lg"
                  disabled={isSubmitting}
                  className="min-h-[48px] flex-1"
                >
                  {isSubmitting ? 'Đang hủy lịch...' : 'Xác nhận hủy lịch'}
                </Button>
              </div>
            </form>
          )}
          <EmailOtpSheet
            open={isVisible && verificationStep === 'delegated_otp'}
            tenantCode={tenantSlug}
            purpose="delegated_manage"
            onSendOtp={onSendDelegatedOtp ?? sendDelegatedBookingOtp}
            onVerifyOtp={onVerifyDelegatedOtp ?? verifyDelegatedBookingOtp}
            onClose={() => setVerificationStep('idle')}
            onVerified={async () => {
              setVerificationStep('idle');
              await submitCancel();
            }}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
