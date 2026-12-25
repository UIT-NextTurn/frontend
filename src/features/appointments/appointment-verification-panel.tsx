'use client';

import { Mail, ShieldCheck } from 'lucide-react';
import { useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { EmailOtpSheet, type EmailOtpSheetProps } from '@/features/customer-auth/email-otp-sheet';

import {
  AppointmentApiError,
  fetchAppointmentConfirmation,
  lookupAppointment,
  resolveAppointmentErrorMessage,
} from './appointment-api';
import { AppointmentPhoneVerificationForm } from './appointment-phone-verification-form';
import type { AppointmentConfirmationData, AppointmentPresentation } from './appointment.schema';

export interface AppointmentVerificationPanelProps {
  tenantSlug: string;
  appointmentCode: string;
  presentation?: AppointmentPresentation;
  initialMode?: 'email' | 'phone';
  onResolved: (data: AppointmentConfirmationData) => void;
  onSendOtp?: EmailOtpSheetProps['onSendOtp'];
  onVerifyOtp?: EmailOtpSheetProps['onVerifyOtp'];
}

type VerificationMode = 'email' | 'phone';

const EMAIL_FALLBACK_NOTICE =
  'Chưa thể xác minh lịch hẹn bằng email. Vui lòng xác minh bằng số điện thoại đã đặt lịch.';

/**
 * Verification gate for a direct confirmation link. It offers Email OTP first
 * and always exposes the inline code-and-phone path, so an expired session, a
 * lost cookie, or an email-less legacy Appointment never dead-ends.
 */
export function AppointmentVerificationPanel({
  tenantSlug,
  appointmentCode,
  presentation = 'web',
  initialMode = 'email',
  onResolved,
  onSendOtp,
  onVerifyOtp,
}: AppointmentVerificationPanelProps) {
  const [mode, setMode] = useState<VerificationMode>(initialMode);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleEmailVerified(): Promise<void> {
    setNotice(null);
    try {
      const data = await fetchAppointmentConfirmation({ tenantSlug, appointmentCode });
      onResolved(data);
    } catch (error) {
      if (error instanceof AppointmentApiError && error.status === 401) {
        setMode('phone');
        setNotice(EMAIL_FALLBACK_NOTICE);
        return;
      }
      setNotice(resolveAppointmentErrorMessage(error));
    }
  }

  return (
    <div data-presentation={presentation} className="space-y-3">
      {notice ? (
        <Alert>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}

      {mode === 'email' ? (
        <>
          <EmailOtpSheet
            open
            tenantCode={tenantSlug}
            purpose="qr_reveal"
            presentation="inline"
            onSendOtp={onSendOtp}
            onVerifyOtp={onVerifyOtp}
            onVerified={handleEmailVerified}
          />
          <Button
            type="button"
            variant="ghost"
            size="default"
            onClick={() => {
              setMode('phone');
              setNotice(null);
            }}
            className="w-full min-h-[44px] text-nt-tenant-brand-ink"
          >
            Xác minh bằng mã lịch hẹn và số điện thoại
          </Button>
        </>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <ShieldCheck
              className="h-4 w-4 text-nt-tenant-brand-ink"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <h2 className="text-sm font-bold text-nt-ink">Xác minh lịch hẹn</h2>
          </div>
          <AppointmentPhoneVerificationForm
            appointmentCode={appointmentCode}
            presentation={presentation}
            submitLabel="Xem lịch hẹn"
            onSubmit={async (customerPhone) => {
              const data = await lookupAppointment({
                tenantSlug,
                appointmentCode,
                customerPhone,
              });
              onResolved(data);
            }}
          />
          <Button
            type="button"
            variant="ghost"
            size="default"
            onClick={() => {
              setMode('email');
              setNotice(null);
            }}
            className="w-full min-h-[44px] text-nt-tenant-brand-ink"
          >
            <Mail className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            Xác minh bằng email
          </Button>
        </>
      )}
    </div>
  );
}
