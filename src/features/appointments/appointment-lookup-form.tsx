'use client';

import { Search } from 'lucide-react';
import { type FormEvent, useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';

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

      <FormField
        label="Mã lịch hẹn"
        required
        error={fieldErrors.appointmentCode}
        errorClassName="font-semibold"
        hint={
          fieldErrors.appointmentCode
            ? undefined
            : 'Mã lịch hẹn có dạng APT-20261211-0001 và có trong email xác nhận.'
        }
      >
        <Input
          name="appointmentCode"
          type="text"
          autoComplete="off"
          autoCapitalize="characters"
          placeholder="APT-20261211-0001"
          value={appointmentCode}
          disabled={isSubmitting}
          onChange={(event) => {
            setAppointmentCode(event.target.value.toUpperCase());
          }}
          className="min-h-[48px] font-mono"
        />
      </FormField>

      <FormField
        label="Số điện thoại"
        required
        error={fieldErrors.customerPhone}
        errorClassName="font-semibold"
        hint={
          fieldErrors.customerPhone ? undefined : 'Nhập số điện thoại đã dùng khi đặt lịch hẹn.'
        }
      >
        <Input
          name="customerPhone"
          type="tel"
          inputMode="numeric"
          autoComplete="tel"
          maxLength={10}
          placeholder="0912345678"
          value={customerPhone}
          disabled={isSubmitting}
          onChange={(event) => {
            setCustomerPhone(event.target.value.replace(/\D/g, '').slice(0, 10));
          }}
          className="min-h-[48px]"
        />
      </FormField>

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
