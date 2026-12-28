'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import { FormErrorSummary } from '@/components/ui/form-error-summary';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { useFormValidationAnnouncement } from '@/components/ui/use-form-validation-announcement';
import { notifyPortalSessionExpired } from '@/features/auth/portal-session-guard';
import { QuotaLimitField } from '@/features/platform/quota-limit-field';
import { ENTERPRISE_QUOTA_PRESET, normalizeTenantQuotas } from '@/features/platform/quota-preset';
import { tenantIdentityFieldsSchema } from '@/features/platform/registration.schema';

const provisioningFormSchema = tenantIdentityFieldsSchema.extend({
  maxStaffs: z.coerce.number().int().min(1, 'Hạn ngạch nhân sự phải >= 1.'),
  dailyTicketQuota: z.coerce
    .number()
    .int()
    .refine((v) => v === -1 || v >= 1, 'Phải là số nguyên >= 1 hoặc chọn Không giới hạn.'),
  maxServices: z.coerce
    .number()
    .int()
    .refine((v) => v === -1 || v >= 1, 'Phải là số nguyên >= 1 hoặc chọn Không giới hạn.'),
  maxAppointments: z.coerce
    .number()
    .int()
    .refine((v) => v === -1 || v >= 1, 'Phải là số nguyên >= 1 hoặc chọn Không giới hạn.'),
});

type ProvisioningFormValues = z.input<typeof provisioningFormSchema>;

export interface TenantProvisioningModalProps {
  onClose: () => void;
  onSuccess: (tenantCode: string) => void;
}

interface ProvisionErrorPayload {
  message?: string;
  data?: Record<string, string>;
}

/**
 * Direct Provisioning modal on `/admin/tenants` (`POST /api/admin/tenants`).
 * Pre-populated with `ENTERPRISE_QUOTA_PRESET` and strictly omits
 * `initialPassword` (activation email handles password setup).
 */
export function TenantProvisioningModal({ onClose, onSuccess }: TenantProvisioningModalProps) {
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const {
    control,
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitted },
  } = useForm<ProvisioningFormValues>({
    resolver: zodResolver(provisioningFormSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      tenantName: '',
      tenantCode: '',
      adminEmail: '',
      adminFullName: '',
      phoneNumber: '',
      logoUrl: '',
      maxStaffs: ENTERPRISE_QUOTA_PRESET.maxStaffs,
      dailyTicketQuota: ENTERPRISE_QUOTA_PRESET.dailyTicketQuota,
      maxServices: ENTERPRISE_QUOTA_PRESET.maxServices,
      maxAppointments: ENTERPRISE_QUOTA_PRESET.maxAppointments,
    },
  });

  const handleInvalidSubmit = useFormValidationAnnouncement<ProvisioningFormValues>(() => {
    setFormError(null);
  });

  const onSubmit = async (values: ProvisioningFormValues) => {
    setFormError(null);
    setIsSaving(true);
    const quotas = normalizeTenantQuotas({
      maxStaffs: Number(values.maxStaffs),
      dailyTicketQuota: Number(values.dailyTicketQuota),
      maxServices: Number(values.maxServices),
      maxAppointments: Number(values.maxAppointments),
    });

    try {
      const response = await fetch('/api/admin/tenants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantName: values.tenantName,
          tenantCode: values.tenantCode,
          adminEmail: values.adminEmail,
          adminFullName: values.adminFullName,
          phoneNumber: values.phoneNumber,
          logoUrl: values.logoUrl,
          quotas,
        }),
      });

      if (response.status === 401) {
        notifyPortalSessionExpired();
        return;
      }

      const payload = (await response.json()) as
        { success: true; data?: { tenantCode?: string } } | ProvisionErrorPayload;

      if (!response.ok) {
        const err = payload as ProvisionErrorPayload;
        if (err.data) {
          for (const [field, message] of Object.entries(err.data)) {
            if (field in values) {
              setError(field as keyof ProvisioningFormValues, { message });
            }
          }
        }
        setFormError(err.message ?? 'Không thể tạo cơ sở mới. Vui lòng kiểm tra lại.');
        return;
      }

      const createdCode =
        (payload as { data?: { tenantCode?: string } }).data?.tenantCode ?? values.tenantCode;
      onSuccess(createdCode);
    } catch {
      setFormError('Không thể kết nối đến nền tảng tạo cơ sở. Vui lòng thử lại.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isSaving) {
          onClose();
        }
      }}
    >
      <DialogContent
        preventClose={isSaving}
        showCloseButton={false}
        overlayClassName="bg-nt-platform-rail/60"
        className="max-h-[90vh] max-w-2xl overflow-y-auto bg-nt-platform-surface p-6"
      >
        <div className="flex items-start justify-between gap-3 border-b border-nt-rule pb-4">
          <div className="space-y-1">
            <DialogTitle className="text-lg font-bold text-nt-ink">Tạo cơ sở trực tiếp</DialogTitle>
            <DialogDescription className="text-xs text-nt-ink-muted">
              Cơ sở mới sẽ kích hoạt ngay với hạn ngạch chuẩn. Quản trị viên cơ sở thiết lập mật
              khẩu qua email kích hoạt.
            </DialogDescription>
          </div>
          <DialogCloseButton disabled={isSaving} />
        </div>

        {formError ? (
          <div
            role="alert"
            className="mt-4 rounded-nt-control border border-nt-crimson-border bg-nt-crimson-wash p-3 text-sm text-nt-crimson-ink"
          >
            {formError}
          </div>
        ) : null}

        <FormErrorSummary errors={errors} show={isSubmitted && !formError} className="mt-4" />

        <form
          onSubmit={(e) => void handleSubmit(onSubmit, handleInvalidSubmit)(e)}
          className="mt-4 space-y-5"
          noValidate
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              id="prov-tenant-name"
              label="Tên cơ sở *"
              required
              error={errors.tenantName?.message}
              className="space-y-1 sm:col-span-2"
            >
              <Input
                type="text"
                autoComplete="organization"
                {...register('tenantName')}
                className="min-h-10 px-3 py-0"
              />
            </FormField>

            <FormField
              id="prov-tenant-code"
              label="Mã cơ sở *"
              required
              error={errors.tenantCode?.message}
              className="space-y-1"
            >
              <Input
                type="text"
                {...register('tenantCode')}
                className="font-mono min-h-10 px-3 py-0"
              />
            </FormField>

            <FormField
              id="prov-phone"
              label="Số điện thoại *"
              required
              error={errors.phoneNumber?.message}
              className="space-y-1"
            >
              <Input
                type="tel"
                autoComplete="tel"
                maxLength={10}
                {...register('phoneNumber')}
                className="min-h-10 px-3 py-0"
              />
            </FormField>

            <FormField
              id="prov-email"
              label="Email quản trị *"
              required
              error={errors.adminEmail?.message}
              className="space-y-1"
            >
              <Input
                type="email"
                autoComplete="email"
                {...register('adminEmail')}
                className="min-h-10 px-3 py-0"
              />
            </FormField>

            <FormField
              id="prov-fullname"
              label="Họ tên quản trị viên"
              error={errors.adminFullName?.message}
              className="space-y-1"
            >
              <Input
                type="text"
                autoComplete="name"
                {...register('adminFullName')}
                className="min-h-10 px-3 py-0"
              />
            </FormField>

            <FormField
              id="prov-logo"
              label="Đường dẫn logo (không bắt buộc)"
              error={errors.logoUrl?.message}
              className="space-y-1 sm:col-span-2"
            >
              <Input type="url" {...register('logoUrl')} className="min-h-10 px-3 py-0" />
            </FormField>
          </div>

          {/* Standard Quota Fields */}
          <fieldset className="space-y-3 border-t border-nt-rule pt-4">
            <legend className="text-xs font-semibold text-nt-ink">
              Hạn ngạch chuẩn áp dụng ban đầu
            </legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <Controller
                control={control}
                name="maxStaffs"
                render={({ field }) => (
                  <QuotaLimitField
                    ref={field.ref}
                    id="prov-max-staffs"
                    label="Nhân sự tối đa (>= 1)"
                    value={(field.value ?? '') as number | string}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={errors.maxStaffs?.message}
                    disabled={isSaving}
                  />
                )}
              />

              <Controller
                control={control}
                name="dailyTicketQuota"
                render={({ field }) => (
                  <QuotaLimitField
                    ref={field.ref}
                    id="prov-daily-tickets"
                    label="Vé mỗi ngày"
                    value={(field.value ?? '') as number | string}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    allowUnlimited
                    fallbackFiniteValue={ENTERPRISE_QUOTA_PRESET.dailyTicketQuota}
                    error={errors.dailyTicketQuota?.message}
                    disabled={isSaving}
                  />
                )}
              />

              <Controller
                control={control}
                name="maxServices"
                render={({ field }) => (
                  <QuotaLimitField
                    ref={field.ref}
                    id="prov-max-services"
                    label="Số dịch vụ"
                    value={(field.value ?? '') as number | string}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    allowUnlimited
                    fallbackFiniteValue={ENTERPRISE_QUOTA_PRESET.maxServices}
                    error={errors.maxServices?.message}
                    disabled={isSaving}
                  />
                )}
              />

              <Controller
                control={control}
                name="maxAppointments"
                render={({ field }) => (
                  <QuotaLimitField
                    ref={field.ref}
                    id="prov-max-appts"
                    label="Lịch hẹn tương lai"
                    value={(field.value ?? '') as number | string}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    allowUnlimited
                    fallbackFiniteValue={ENTERPRISE_QUOTA_PRESET.maxAppointments}
                    error={errors.maxAppointments?.message}
                    disabled={isSaving}
                  />
                )}
              />
            </div>
          </fieldset>

          <DialogFooter className="border-t border-nt-rule pt-4">
            <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
              Hủy
            </Button>
            <Button type="submit" variant="platform" disabled={isSaving}>
              {isSaving ? 'Đang tạo...' : 'Tạo cơ sở'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
