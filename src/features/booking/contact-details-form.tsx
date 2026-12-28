'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { TriangleExclamationPoint, Lock } from 'lucide-react';
import { useEffect, useId } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FormErrorSummary } from '@/components/ui/form-error-summary';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useFormValidationAnnouncement } from '@/components/ui/use-form-validation-announcement';
import { customerEmailSchema } from '@/features/customer-auth/customer-otp.schema';
import { cn } from '@/lib/utils';

import { customerPhoneSchema, type ServicePointDirectoryItem } from './booking.schema';
import { POOLED_SERVICE_POINT_LABEL } from './service-point-picker';

export interface ContactDetailsFormValues {
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  notes?: string;
}

export interface Appt017RecoveryState {
  message: string;
  alternativeServicePoints: readonly ServicePointDirectoryItem[];
  onChooseReplacement: (servicePointId: string) => void;
  onChoosePooled: () => void;
}

export interface ContactDetailsFormProps {
  verifiedEmail: string;
  emailLocked?: boolean;
  claimedPhone?: string;
  initialCustomerName?: string;
  initialNotes?: string;
  selectedServicePointName: string;
  isSubmitting: boolean;
  submitErrorMessage?: string | null;
  fieldErrors?: Readonly<Record<string, string>>;
  appt017Recovery?: Appt017RecoveryState | null;
  onDraftChange?: (draft: { customerName: string; notes: string }) => void;
  onBackToSlots?: () => void;
  onSubmit: (values: ContactDetailsFormValues) => void | Promise<void>;
}

function buildContactFormSchema(requiresFirstPhoneAttestation: boolean) {
  return z
    .object({
      customerName: z
        .string()
        .trim()
        .min(2, 'Họ và tên phải có từ 2 đến 100 ký tự.')
        .max(100, 'Họ và tên phải có từ 2 đến 100 ký tự.'),
      customerPhone: customerPhoneSchema,
      customerPhoneConfirm: z.string().trim().optional(),
      phoneAttested: z.boolean().optional(),
      customerEmail: customerEmailSchema,
      notes: z.string().max(255, 'Ghi chú tối đa 255 ký tự.').optional(),
    })
    .superRefine((values, ctx) => {
      if (!requiresFirstPhoneAttestation) {
        return;
      }

      if ((values.customerPhoneConfirm ?? '') !== values.customerPhone) {
        ctx.addIssue({
          code: 'custom',
          path: ['customerPhoneConfirm'],
          message: 'Số điện thoại nhập lại chưa khớp.',
        });
      }

      if (!values.phoneAttested) {
        ctx.addIssue({
          code: 'custom',
          path: ['phoneAttested'],
          message: 'Vui lòng xác nhận số điện thoại liên hệ và tra cứu.',
        });
      }
    });
}

/**
 * Step 3 Customer contact details form. Locks `customerEmail` to the verified
 * contact, requires double-entry + explicit attestation on first Appointment
 * without describing the phone as verified, maps `SYS_002` field errors, and
 * surfaces explicit `APPT_017` Service Point recovery without auto-substitution.
 */
export function ContactDetailsForm({
  verifiedEmail,
  emailLocked = true,
  claimedPhone,
  initialCustomerName = '',
  initialNotes = '',
  selectedServicePointName,
  isSubmitting,
  submitErrorMessage = null,
  fieldErrors,
  appt017Recovery = null,
  onDraftChange,
  onBackToSlots,
  onSubmit,
}: ContactDetailsFormProps) {
  const requiresFirstAttestation = !claimedPhone;
  const attestId = useId();
  const attestErrorId = `${attestId}-error`;

  const {
    control,
    register,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitted },
  } = useForm<{
    customerName: string;
    customerPhone: string;
    customerPhoneConfirm?: string;
    phoneAttested?: boolean;
    customerEmail: string;
    notes?: string;
  }>({
    resolver: zodResolver(buildContactFormSchema(requiresFirstAttestation)),
    defaultValues: {
      customerName: initialCustomerName,
      customerPhone: claimedPhone ?? '',
      customerPhoneConfirm: claimedPhone ?? '',
      phoneAttested: Boolean(claimedPhone),
      customerEmail: verifiedEmail,
      notes: initialNotes,
    },
  });

  useEffect(() => {
    if (emailLocked || verifiedEmail) {
      setValue('customerEmail', verifiedEmail, { shouldValidate: false });
    }
  }, [emailLocked, verifiedEmail, setValue]);

  useEffect(() => {
    if (claimedPhone) {
      setValue('customerPhone', claimedPhone, { shouldValidate: false });
      setValue('customerPhoneConfirm', claimedPhone, { shouldValidate: false });
      setValue('phoneAttested', true, { shouldValidate: false });
    }
  }, [claimedPhone, setValue]);

  useEffect(() => {
    if (!fieldErrors) {
      return;
    }

    for (const [field, message] of Object.entries(fieldErrors)) {
      if (
        field === 'customerName' ||
        field === 'customerPhone' ||
        field === 'customerEmail' ||
        field === 'notes'
      ) {
        setError(field, { type: 'server', message });
      }
    }
  }, [fieldErrors, setError]);

  const notesValue = useWatch({ control, name: 'notes' }) ?? '';
  const customerNameValue = useWatch({ control, name: 'customerName' }) ?? '';

  useEffect(() => {
    onDraftChange?.({
      customerName: customerNameValue,
      notes: notesValue,
    });
  }, [customerNameValue, notesValue, onDraftChange]);

  const handleInvalidSubmit = useFormValidationAnnouncement();

  return (
    <form
      onSubmit={handleSubmit(async (data) => {
        const trimmedNotes = data.notes?.trim();
        await onSubmit({
          customerName: data.customerName.trim(),
          customerPhone: data.customerPhone.trim(),
          customerEmail: data.customerEmail.trim().toLowerCase(),
          notes: trimmedNotes ? trimmedNotes : undefined,
        });
      }, handleInvalidSubmit)}
      noValidate
      className="space-y-4"
    >
      <div className="rounded-nt-pane border border-nt-rule bg-nt-well px-3.5 py-2.5 text-sm">
        <span className="text-nt-ink-muted">Điểm phục vụ đã chọn: </span>
        <span className="font-semibold text-nt-ink">{selectedServicePointName}</span>
      </div>

      {appt017Recovery ? (
        <Alert variant="warning" className="space-y-3">
          <TriangleExclamationPoint className="h-4 w-4" aria-hidden="true" />
          <AlertTitle>Cần chọn lại điểm phục vụ</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>{appt017Recovery.message}</p>
            <div className="flex flex-wrap gap-2">
              {appt017Recovery.alternativeServicePoints.map((servicePoint) => (
                <Button
                  key={servicePoint.id}
                  type="button"
                  variant="secondary"
                  size="default"
                  disabled={isSubmitting}
                  onClick={() => appt017Recovery.onChooseReplacement(servicePoint.id)}
                  className="min-h-[44px] border-nt-amber-ink bg-nt-customer-card text-nt-ink"
                >
                  {servicePoint.fullName}
                </Button>
              ))}
              <Button
                type="button"
                variant="default"
                size="default"
                disabled={isSubmitting}
                onClick={appt017Recovery.onChoosePooled}
                className="min-h-[44px] bg-nt-tenant-brand text-nt-tenant-brand-contrast hover:bg-nt-tenant-brand/90"
              >
                {POOLED_SERVICE_POINT_LABEL}
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      ) : null}

      {submitErrorMessage && !appt017Recovery ? (
        <Alert variant="destructive">
          <TriangleExclamationPoint className="h-4 w-4" aria-hidden="true" />
          <AlertDescription>{submitErrorMessage}</AlertDescription>
        </Alert>
      ) : null}

      <FormErrorSummary
        errors={errors}
        show={isSubmitted && !submitErrorMessage && !appt017Recovery}
      />

      <FormField label="Họ và tên" required error={errors.customerName?.message}>
        <Input
          type="text"
          autoComplete="name"
          placeholder="Nguyễn Văn An"
          disabled={isSubmitting}
          className="min-h-[48px]"
          {...register('customerName')}
        />
      </FormField>

      <FormField
        label="Số điện thoại liên hệ"
        required
        hint="Dùng để cơ sở liên hệ và tra cứu lịch hẹn bằng mã lịch hẹn cùng số điện thoại."
        error={errors.customerPhone?.message}
      >
        <Input
          type="tel"
          inputMode="numeric"
          autoComplete="tel"
          maxLength={10}
          placeholder="0901234567"
          readOnly={Boolean(claimedPhone)}
          disabled={isSubmitting}
          className={cn(
            'min-h-[48px] font-tabular',
            claimedPhone && 'bg-nt-well text-nt-ink-muted'
          )}
          {...register('customerPhone')}
        />
      </FormField>

      {requiresFirstAttestation ? (
        <div className="space-y-3 rounded-nt-pane border border-nt-rule bg-nt-well/60 p-3.5">
          <FormField
            label="Nhập lại số điện thoại"
            required
            error={errors.customerPhoneConfirm?.message}
          >
            <Input
              type="tel"
              inputMode="numeric"
              autoComplete="tel"
              maxLength={10}
              placeholder="0901234567"
              disabled={isSubmitting}
              className="min-h-[48px] font-tabular"
              {...register('customerPhoneConfirm')}
            />
          </FormField>

          <div className="space-y-1">
            <label
              htmlFor={attestId}
              className="flex min-h-[44px] cursor-pointer items-start gap-2.5"
            >
              <input
                id={attestId}
                type="checkbox"
                disabled={isSubmitting}
                aria-required="true"
                aria-invalid={errors.phoneAttested ? true : undefined}
                aria-describedby={errors.phoneAttested ? attestErrorId : undefined}
                className="mt-1 h-4 w-4 shrink-0 rounded border-nt-rule-strong accent-nt-tenant-brand-ink"
                {...register('phoneAttested')}
              />
              <span className="text-xs leading-relaxed text-nt-ink">
                Tôi xác nhận số điện thoại này dùng để liên hệ và tra cứu lịch hẹn.
              </span>
            </label>
            {errors.phoneAttested?.message ? (
              <p id={attestErrorId} className="text-xs font-medium text-nt-crimson-ink">
                {errors.phoneAttested.message}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      <FormField
        label="Email xác nhận"
        labelAction={
          emailLocked ? (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-nt-brand-ink">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              Đã khóa theo email đã xác minh
            </span>
          ) : undefined
        }
        required
        hint={
          !emailLocked
            ? 'Vui lòng nhập email để nhận thông tin xác nhận và quản lý lịch hẹn.'
            : undefined
        }
        error={errors.customerEmail?.message}
      >
        <Input
          type="email"
          autoComplete="email"
          placeholder="khach@example.vn"
          readOnly={emailLocked}
          disabled={isSubmitting}
          className={cn('min-h-[48px]', emailLocked && 'bg-nt-well text-nt-ink-muted')}
          {...register('customerEmail')}
        />
      </FormField>

      <FormField
        label="Ghi chú (không bắt buộc)"
        labelAction={
          <span className="font-tabular text-xs text-nt-ink-subtle">{notesValue.length}/255</span>
        }
        error={errors.notes?.message}
      >
        <Textarea
          rows={3}
          maxLength={255}
          disabled={isSubmitting}
          placeholder="Nhu cầu hoặc lưu ý thêm cho cơ sở..."
          className="min-h-0 bg-nt-customer-card px-3 py-2"
          {...register('notes')}
        />
      </FormField>

      <div className="flex flex-col gap-2 sm:flex-row">
        {onBackToSlots ? (
          <Button
            type="button"
            variant="secondary"
            size="lg"
            disabled={isSubmitting}
            onClick={onBackToSlots}
            className="min-h-[48px] sm:w-auto"
          >
            Chọn lại khung giờ
          </Button>
        ) : null}
        <Button
          type="submit"
          size="lg"
          disabled={isSubmitting || Boolean(appt017Recovery)}
          className="min-h-[48px] flex-1 bg-nt-tenant-brand text-nt-tenant-brand-contrast hover:bg-nt-tenant-brand/90"
        >
          {isSubmitting ? 'Đang xác nhận...' : 'Xác nhận đặt hẹn'}
        </Button>
      </div>
    </form>
  );
}
