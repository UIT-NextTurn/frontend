'use client';

import { Search } from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

import {
  AppointmentApiError,
  lookupAppointment,
  resolveAppointmentErrorMessage,
} from './appointment-api';
import {
  appointmentCodeSchema,
  customerPhoneSchema,
  type AppointmentConfirmationData,
  type AppointmentPresentation,
} from './appointment.schema';

export interface AppointmentLookupFormProps {
  tenantSlug: string;
  initialCode?: string;
  presentation?: AppointmentPresentation;
  submitLabel?: string;
  onResolved: (data: AppointmentConfirmationData) => void;
}

interface LookupFieldErrors {
  appointmentCode?: string;
  customerPhone?: string;
}

/**
 * Standalone `Mã lịch hẹn` plus `Số điện thoại` recovery form. It is reused by
 * `/<tenantSlug>/appointments/lookup` and the `/account` lookup panel, and it
 * never sends the phone in a URL or displays a raw backend error code.
 */
export function AppointmentLookupForm({
  tenantSlug,
  initialCode = '',
  presentation = 'web',
  submitLabel = 'Tra cứu lịch hẹn',
  onResolved,
}: AppointmentLookupFormProps) {
  const codeInputId = useId();
  const phoneInputId = useId();
  const [appointmentCode, setAppointmentCode] = useState(initialCode);
  const [customerPhone, setCustomerPhone] = useState('');
  const [fieldErrors, setFieldErrors] = useState<LookupFieldErrors>({});
  const [errorText, setErrorText] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    const nextFieldErrors: LookupFieldErrors = {};
    const parsedCode = appointmentCodeSchema.safeParse(appointmentCode);
    if (!parsedCode.success) {
      nextFieldErrors.appointmentCode =
        parsedCode.error.issues[0]?.message ?? 'Mã lịch hẹn không đúng định dạng.';
    }
    const parsedPhone = customerPhoneSchema.safeParse(customerPhone);
    if (!parsedPhone.success) {
      nextFieldErrors.customerPhone =
        parsedPhone.error.issues[0]?.message ?? 'Số điện thoại không hợp lệ.';
    }

    if (!parsedCode.success || !parsedPhone.success) {
      setFieldErrors(nextFieldErrors);
      setErrorText(null);
      return;
    }

    setFieldErrors({});
    setErrorText(null);
    setIsSubmitting(true);
    try {
      const data = await lookupAppointment({
        tenantSlug,
        appointmentCode: parsedCode.data,
        customerPhone: parsedPhone.data,
      });
      onResolved(data);
    } catch (error) {
      if (error instanceof AppointmentApiError) {
        setFieldErrors({
          ...(error.fieldErrors?.appointmentCode
            ? { appointmentCode: error.fieldErrors.appointmentCode }
            : {}),
          ...(error.fieldErrors?.customerPhone
            ? { customerPhone: error.fieldErrors.customerPhone }
            : {}),
        });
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
      className="space-y-4"
    >
      {errorText ? (
        <Alert variant="destructive">
          <AlertDescription>{errorText}</AlertDescription>
        </Alert>
      ) : null}

      <div className="space-y-1.5">
        <Label htmlFor={codeInputId}>Mã lịch hẹn</Label>
        <Input
          id={codeInputId}
          name="appointmentCode"
          type="text"
          autoComplete="off"
          autoCapitalize="characters"
          placeholder="APT-20261211-0001"
          value={appointmentCode}
          disabled={isSubmitting}
          aria-invalid={fieldErrors.appointmentCode ? true : undefined}
          onChange={(event) => {
            setAppointmentCode(event.target.value.toUpperCase());
          }}
          className="min-h-[48px] font-mono"
        />
        {fieldErrors.appointmentCode ? (
          <p className="text-xs font-semibold text-nt-crimson-ink">{fieldErrors.appointmentCode}</p>
        ) : (
          <p className="text-xs text-nt-ink-subtle">
            Mã lịch hẹn có dạng APT-20261211-0001 và có trong email xác nhận.
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor={phoneInputId}>Số điện thoại</Label>
        <Input
          id={phoneInputId}
          name="customerPhone"
          type="tel"
          inputMode="numeric"
          autoComplete="tel"
          maxLength={10}
          placeholder="0912345678"
          value={customerPhone}
          disabled={isSubmitting}
          aria-invalid={fieldErrors.customerPhone ? true : undefined}
          onChange={(event) => {
            setCustomerPhone(event.target.value.replace(/\D/g, '').slice(0, 10));
          }}
          className="min-h-[48px]"
        />
        {fieldErrors.customerPhone ? (
          <p className="text-xs font-semibold text-nt-crimson-ink">{fieldErrors.customerPhone}</p>
        ) : (
          <p className="text-xs text-nt-ink-subtle">Nhập số điện thoại đã dùng khi đặt lịch hẹn.</p>
        )}
      </div>

      <Button
        type="submit"
        size="lg"
        disabled={isSubmitting}
        className="w-full min-h-[48px] bg-nt-tenant-brand text-nt-tenant-brand-contrast hover:bg-nt-tenant-brand/90 focus-visible:ring-nt-tenant-brand/25"
      >
        <Search className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        {isSubmitting ? 'Đang tra cứu...' : submitLabel}
      </Button>
    </form>
  );
}
