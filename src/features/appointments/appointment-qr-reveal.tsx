'use client';

import { QrCode, ShieldCheck } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { EmailOtpSheet, type EmailOtpSheetProps } from '@/features/customer-auth/email-otp-sheet';

import { AppointmentApiError, revealAppointmentQr } from './appointment-api';
import { AppointmentPhoneVerificationForm } from './appointment-phone-verification-form';
import type { AppointmentPresentation } from './appointment.schema';

export interface AppointmentQrRevealProps {
  tenantSlug: string;
  appointmentCode: string;
  hasCustomerEmail: boolean;
  immediateReveal?: boolean;
  presentation?: AppointmentPresentation;
  onSendOtp?: EmailOtpSheetProps['onSendOtp'];
  onVerifyOtp?: EmailOtpSheetProps['onVerifyOtp'];
}

type RevealMode = 'idle' | 'otp' | 'phone';

const EMAIL_FALLBACK_NOTICE =
  'Chưa thể hiện mã bằng email. Vui lòng xác minh bằng số điện thoại đã đặt lịch.';

/**
 * Memory-only QR reveal. The token starts blurred behind `Xác minh để hiện mã`
 * and is kept only in React state after a server-authorized reveal; it is never
 * written to `localStorage`, `sessionStorage`, a cookie, or the URL.
 */
export function AppointmentQrReveal({
  tenantSlug,
  appointmentCode,
  hasCustomerEmail,
  immediateReveal = true,
  presentation = 'web',
  onSendOtp,
  onVerifyOtp,
}: AppointmentQrRevealProps) {
  const [mode, setMode] = useState<RevealMode>('idle');
  const [qrToken, setQrToken] = useState<string | null>(null);
  const [isRevealing, setIsRevealing] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  async function reveal(customerPhone?: string, fromOtp = false): Promise<void> {
    setIsRevealing(true);
    setErrorText(null);
    try {
      const token = await revealAppointmentQr({
        tenantSlug,
        appointmentCode,
        ...(customerPhone ? { customerPhone } : {}),
      });
      setQrToken(token);
      setMode('idle');
    } catch (error) {
      if (error instanceof AppointmentApiError && error.status === 401) {
        if (fromOtp || (!customerPhone && !hasCustomerEmail)) {
          setMode('phone');
          setErrorText(fromOtp ? EMAIL_FALLBACK_NOTICE : null);
          return;
        }
        if (!customerPhone) {
          setMode('otp');
          return;
        }
        setMode('phone');
        return;
      }

      setErrorText(
        error instanceof AppointmentApiError
          ? error.message
          : 'Không thể hiện mã QR lúc này. Vui lòng thử lại sau.'
      );
    } finally {
      setIsRevealing(false);
    }
  }

  function handlePrimaryAction(): void {
    if (isRevealing) {
      return;
    }
    if (immediateReveal) {
      void reveal();
      return;
    }
    setMode(hasCustomerEmail ? 'otp' : 'phone');
  }

  if (qrToken) {
    return (
      <div
        data-presentation={presentation}
        className="space-y-3 rounded-nt-pane border border-nt-rule bg-nt-customer-card p-4"
      >
        <div className="flex items-center gap-2">
          <QrCode
            className="h-5 w-5 text-nt-tenant-brand-ink"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <h2 className="text-sm font-bold text-nt-ink">Mã QR tiếp đón</h2>
        </div>
        <div
          data-testid="appointment-qr-graphic"
          className="flex justify-center rounded-nt-control border border-nt-rule bg-nt-surface p-4"
        >
          <QRCodeSVG
            value={qrToken}
            size={180}
            level="M"
            bgColor="var(--nt-surface)"
            fgColor="var(--nt-ink)"
            title={`Mã QR tiếp đón ${appointmentCode}`}
          />
        </div>
        <p
          data-testid="appointment-qr-token"
          className="break-all rounded-nt-control border border-nt-rule bg-nt-well px-3 py-2 text-center font-mono text-xs font-semibold text-nt-ink"
        >
          {qrToken}
        </p>
        <p className="text-xs text-nt-ink-subtle">
          Mã QR chỉ hiển thị trong phiên này và không được lưu trên thiết bị.
        </p>
      </div>
    );
  }

  return (
    <div
      data-presentation={presentation}
      className="space-y-3 rounded-nt-pane border border-nt-rule bg-nt-customer-card p-4"
    >
      <div className="flex items-center gap-2">
        <QrCode className="h-5 w-5 text-nt-tenant-brand-ink" strokeWidth={1.5} aria-hidden="true" />
        <h2 className="text-sm font-bold text-nt-ink">Mã QR tiếp đón</h2>
      </div>

      <div
        data-testid="appointment-qr-blurred"
        aria-hidden="true"
        className="flex h-[132px] items-center justify-center rounded-nt-control border border-dashed border-nt-rule-strong bg-nt-well"
      >
        <div className="grid grid-cols-9 gap-1 opacity-60 blur-sm">
          {new Array<number>(81).fill(0).map((cell, index) => (
            <span
              key={`${String(cell)}-${String(index)}`}
              className={
                index % 3 === 0 ? 'h-2.5 w-2.5 bg-nt-ink' : 'h-2.5 w-2.5 bg-nt-rule-strong'
              }
            />
          ))}
        </div>
      </div>

      <p className="text-xs text-nt-ink-subtle">Mã QR được ẩn để bảo vệ lịch hẹn của bạn.</p>

      {errorText ? (
        <Alert variant="destructive">
          <AlertDescription>{errorText}</AlertDescription>
        </Alert>
      ) : null}

      {mode === 'idle' ? (
        <div className="space-y-2">
          <Button
            type="button"
            size="lg"
            disabled={isRevealing}
            onClick={handlePrimaryAction}
            className="w-full min-h-[48px] bg-nt-tenant-brand text-nt-tenant-brand-contrast hover:bg-nt-tenant-brand/90"
          >
            <ShieldCheck className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            {isRevealing ? 'Đang xác minh...' : 'Xác minh để hiện mã'}
          </Button>
          {hasCustomerEmail ? (
            <Button
              type="button"
              variant="ghost"
              size="default"
              disabled={isRevealing}
              onClick={() => {
                setMode('phone');
                setErrorText(null);
              }}
              className="w-full min-h-[44px] text-nt-tenant-brand-ink"
            >
              Xác minh bằng mã lịch hẹn và số điện thoại
            </Button>
          ) : null}
        </div>
      ) : null}

      {mode === 'otp' ? (
        <div className="space-y-2">
          <EmailOtpSheet
            open
            tenantCode={tenantSlug}
            purpose="qr_reveal"
            presentation="inline"
            onSendOtp={onSendOtp}
            onVerifyOtp={onVerifyOtp}
            onVerified={() => reveal(undefined, true)}
            onClose={() => {
              setMode('idle');
            }}
          />
          <Button
            type="button"
            variant="ghost"
            size="default"
            onClick={() => {
              setMode('phone');
              setErrorText(null);
            }}
            className="w-full min-h-[44px] text-nt-tenant-brand-ink"
          >
            Xác minh bằng mã lịch hẹn và số điện thoại
          </Button>
        </div>
      ) : null}

      {mode === 'phone' ? (
        <div className="space-y-2">
          <AppointmentPhoneVerificationForm
            appointmentCode={appointmentCode}
            presentation={presentation}
            submitLabel="Xác minh để hiện mã"
            onSubmit={(customerPhone) => reveal(customerPhone)}
          />
          {hasCustomerEmail ? (
            <Button
              type="button"
              variant="ghost"
              size="default"
              onClick={() => {
                setMode('otp');
                setErrorText(null);
              }}
              className="w-full min-h-[44px] text-nt-tenant-brand-ink"
            >
              Xác minh bằng email
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
