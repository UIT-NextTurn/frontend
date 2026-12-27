'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { ShieldCheck } from 'lucide-react';
import { useId, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { useFormValidationAnnouncement } from '@/components/ui/use-form-validation-announcement';

import { AppointmentApiError, resolveAppointmentErrorMessage } from './appointment-api';
import { customerPhoneSchema, type AppointmentPresentation } from './appointment.schema';

const phoneVerificationFormSchema = z.object({
  customerPhone: customerPhoneSchema,
});

type PhoneVerificationFormInput = z.input<typeof phoneVerificationFormSchema>;
type PhoneVerificationFormOutput = z.output<typeof phoneVerificationFormSchema>;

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
  const [errorText, setErrorText] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<PhoneVerificationFormInput, unknown, PhoneVerificationFormOutput>({
    resolver: zodResolver(phoneVerificationFormSchema),
    defaultValues: {
      customerPhone: '',
    },
  });

  const handleInvalidSubmit = useFormValidationAnnouncement<PhoneVerificationFormInput>(() => {
    setErrorText(null);
  });

  const onValidSubmit = async (values: PhoneVerificationFormOutput): Promise<void> => {
    setErrorText(null);
    try {
      await onSubmit(values.customerPhone);
    } catch (error) {
      if (error instanceof AppointmentApiError) {
        if (error.fieldErrors?.customerPhone) {
          setError('customerPhone', {
            type: 'server',
            message: error.fieldErrors.customerPhone,
          });
        }
        setErrorText(error.message);
      } else {
        setErrorText(resolveAppointmentErrorMessage(error));
      }
    }
  };

  return (
    <form
      onSubmit={handleSubmit(onValidSubmit, handleInvalidSubmit)}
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

      <Controller
        control={control}
        name="customerPhone"
        render={({ field }) => (
          <FormField
            id={phoneInputId}
            label="Số điện thoại"
            required
            hint="Nhập số điện thoại đã dùng khi đặt lịch hẹn này."
            error={errors.customerPhone?.message}
            errorClassName="font-semibold"
          >
            <Input
              ref={field.ref}
              name={field.name}
              type="tel"
              inputMode="numeric"
              autoComplete="tel"
              maxLength={10}
              placeholder="0912345678"
              required
              value={field.value}
              disabled={isSubmitting}
              onBlur={field.onBlur}
              onChange={(event) => {
                field.onChange(event.target.value.replace(/\D/g, '').slice(0, 10));
              }}
              className="min-h-[48px]"
            />
          </FormField>
        )}
      />

      <Button
        type="submit"
        size="lg"
        disabled={isSubmitting}
        className="w-full min-h-[48px] bg-nt-tenant-brand text-nt-tenant-brand-contrast hover:bg-nt-tenant-brand/90"
      >
        <ShieldCheck className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        {isSubmitting ? 'Đang xác minh...' : submitLabel}
      </Button>
    </form>
  );
}
