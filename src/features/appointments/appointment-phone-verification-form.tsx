'use client';

import { ShieldCheck } from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

import { AppointmentApiError, resolveAppointmentErrorMessage } from './appointment-api';
import { customerPhoneSchema, type AppointmentPresentation } from './appointment.schema';

export interface AppointmentPhoneVerificationFormProps {
  appointmentCode: string;
  onSubmit: (customerPhone: string) => Promise<void>;
  submitLabel?: string;
  presentation?: AppointmentPresentation;
}

/**
 * Inline `Mã lịch hẹn` plus `Số điện thoại` verification. It keeps the legacy
 * and email-less path alive and is shared by the confirmation card and the QR
 * reveal so neither flow dead-ends when no email exists.
 */
export function AppointmentPhoneVerificationForm({
  appointmentCode,
  onSubmit,
  submitLabel = 'Xác minh',
  presentation = 'web',
}: AppointmentPhoneVerificationFormProps) {
  const phoneInputId = useId();
  const [customerPhone, setCustomerPhone] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    const parsedPhone = customerPhoneSchema.safeParse(customerPhone);
    if (!parsedPhone.success) {
      setFieldError(parsedPhone.error.issues[0]?.message ?? 'Số điện thoại không hợp lệ.');
      setErrorText(null);
      return;
    }

    setFieldError(null);
    setErrorText(null);
    setIsSubmitting(true);
    try {
      await onSubmit(parsedPhone.data);
    } catch (error) {
      if (error instanceof AppointmentApiError) {
        setFieldError(error.fieldErrors?.customerPhone ?? null);
        setErrorText(error.message);
      } else {
        setErrorText(resolveAppointmentErrorMessage(error));
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={(event) => {
        void handleSubmit(event);
      }}
      noValidate
      data-presentation={presentation}
      className="space-y-3"
    >
      <div className="rounded-nt-control border border-nt-rule bg-nt-well px-3 py-2">
        <p className="text-xs text-nt-ink-subtle">Mã lịch hẹn</p>
        <p className="font-mono text-sm font-semibold text-nt-ink">{appointmentCode}</p>
      </div>

      {errorText ? (
        <Alert variant="destructive">
          <AlertDescription>{errorText}</AlertDescription>
        </Alert>
      ) : null}

      <div className="space-y-1.5">
        <Label htmlFor={phoneInputId}>Số điện thoại</Label>
        <Input
          id={phoneInputId}
          type="tel"
          inputMode="numeric"
          autoComplete="tel"
          maxLength={10}
          placeholder="0912345678"
          value={customerPhone}
          disabled={isSubmitting}
          aria-invalid={fieldError ? true : undefined}
          onChange={(event) => {
            setCustomerPhone(event.target.value.replace(/\D/g, '').slice(0, 10));
          }}
          className="min-h-[48px]"
        />
        {fieldError ? (
          <p className="text-xs font-semibold text-nt-crimson-ink">{fieldError}</p>
        ) : null}
        <p className="text-xs text-nt-ink-subtle">
          Nhập số điện thoại đã dùng khi đặt lịch hẹn này.
        </p>
      </div>

      <Button
        type="submit"
        size="lg"
        disabled={isSubmitting}
        className="w-full min-h-[48px] bg-nt-tenant-brand text-nt-tenant-brand-contrast hover:bg-nt-tenant-brand/90 focus-visible:ring-nt-tenant-brand/25"
      >
        <ShieldCheck className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        {isSubmitting ? 'Đang xác minh...' : submitLabel}
      </Button>
    </form>
  );
}
