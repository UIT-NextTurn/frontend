'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Search } from 'lucide-react';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import type { z } from 'zod';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { useFormValidationAnnouncement } from '@/components/ui/use-form-validation-announcement';

import {
  AppointmentApiError,
  lookupAppointment,
  resolveAppointmentErrorMessage,
} from './appointment-api';
import {
  appointmentLookupRequestSchema,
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

type LookupFormInput = z.input<typeof appointmentLookupRequestSchema>;
type LookupFormOutput = z.output<typeof appointmentLookupRequestSchema>;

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
  const [errorText, setErrorText] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<LookupFormInput, unknown, LookupFormOutput>({
    resolver: zodResolver(appointmentLookupRequestSchema),
    defaultValues: {
      appointmentCode: initialCode,
      customerPhone: '',
    },
  });

  const handleInvalidSubmit = useFormValidationAnnouncement<LookupFormInput>(() => {
    setErrorText(null);
  });

  const onValidSubmit = async (values: LookupFormOutput): Promise<void> => {
    setErrorText(null);
    try {
      const data = await lookupAppointment({
        tenantSlug,
        appointmentCode: values.appointmentCode,
        customerPhone: values.customerPhone,
      });
      onResolved(data);
    } catch (error) {
      if (error instanceof AppointmentApiError) {
        if (error.fieldErrors?.appointmentCode) {
          setError('appointmentCode', {
            type: 'server',
            message: error.fieldErrors.appointmentCode,
          });
        }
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
      className="space-y-4"
    >
      {errorText ? (
        <Alert variant="destructive">
          <AlertDescription>{errorText}</AlertDescription>
        </Alert>
      ) : null}

      <Controller
        control={control}
        name="appointmentCode"
        render={({ field }) => (
          <FormField
            label="Mã lịch hẹn"
            required
            error={errors.appointmentCode?.message}
            errorClassName="font-semibold"
            hint={
              errors.appointmentCode
                ? undefined
                : 'Mã lịch hẹn có dạng APT-20261211-0001 và có trong email xác nhận.'
            }
          >
            <Input
              ref={field.ref}
              name={field.name}
              type="text"
              autoComplete="off"
              autoCapitalize="characters"
              placeholder="APT-20261211-0001"
              value={field.value}
              disabled={isSubmitting}
              onBlur={field.onBlur}
              onChange={(event) => {
                field.onChange(event.target.value.toUpperCase());
              }}
              className="min-h-[48px] font-mono"
            />
          </FormField>
        )}
      />

      <Controller
        control={control}
        name="customerPhone"
        render={({ field }) => (
          <FormField
            label="Số điện thoại"
            required
            error={errors.customerPhone?.message}
            errorClassName="font-semibold"
            hint={errors.customerPhone ? undefined : 'Nhập số điện thoại đã dùng khi đặt lịch hẹn.'}
          >
            <Input
              ref={field.ref}
              name={field.name}
              type="tel"
              inputMode="numeric"
              autoComplete="tel"
              maxLength={10}
              placeholder="0912345678"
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
        <Search className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        {isSubmitting ? 'Đang tra cứu...' : submitLabel}
      </Button>
    </form>
  );
}
