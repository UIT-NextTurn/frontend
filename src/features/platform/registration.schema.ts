import { z } from 'zod';

import { isSafeHttpUrl } from '@/lib/bff/safe-url';

export const TENANT_NAME_REGEX = /^[^<>"'%;()&+\\]+$/;
export const TENANT_CODE_REGEX = /^[a-z0-9-]+$/;
export const STRICT_ADMIN_EMAIL_REGEX =
  /^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*@[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*(?:\.[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*)*\.[a-zA-Z]{2,}$/;
export const TENANT_PHONE_REGEX = /^[0-9]{10}$/;

const optionalLogoUrlSchema = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value && value.length > 0 ? value : undefined))
  .refine((value) => value === undefined || isSafeHttpUrl(value), {
    message: 'Đường dẫn logo phải bắt đầu bằng http:// hoặc https://.',
  });

export const tenantIdentityFieldsSchema = z.object({
  tenantName: z
    .string()
    .trim()
    .min(3, 'Tên cơ sở phải từ 3 đến 150 ký tự.')
    .max(150, 'Tên cơ sở phải từ 3 đến 150 ký tự.')
    .regex(TENANT_NAME_REGEX, 'Tên cơ sở chứa ký tự không được phép.'),
  tenantCode: z
    .string()
    .trim()
    .min(3, 'Mã cơ sở phải từ 3 đến 30 ký tự.')
    .max(30, 'Mã cơ sở phải từ 3 đến 30 ký tự.')
    .regex(TENANT_CODE_REGEX, 'Mã cơ sở chỉ gồm chữ thường, chữ số và dấu gạch ngang (-).'),
  adminEmail: z
    .string()
    .trim()
    .max(255, 'Email quản trị không vượt quá 255 ký tự.')
    .refine((value) => !value.includes('+'), {
      message: 'Email quản trị không được chứa ký tự "+".',
    })
    .regex(STRICT_ADMIN_EMAIL_REGEX, 'Email quản trị không đúng định dạng.'),
  adminFullName: z
    .string()
    .trim()
    .max(150, 'Họ tên quản trị viên không vượt quá 150 ký tự.')
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
  phoneNumber: z
    .string()
    .trim()
    .regex(TENANT_PHONE_REGEX, 'Số điện thoại liên hệ phải gồm đúng 10 chữ số.'),
  logoUrl: optionalLogoUrlSchema,
});

export const tenantRegistrationSchema = tenantIdentityFieldsSchema.extend({
  initialPassword: z
    .string()
    .optional()
    .transform((value) => (value && value.trim().length > 0 ? value : undefined))
    .refine((value) => value === undefined || value.length >= 8, {
      message: 'Mật khẩu khởi tạo cần ít nhất 8 ký tự hoặc để trống để đặt qua email.',
    }),
});

export type TenantRegistrationInput = z.input<typeof tenantRegistrationSchema>;
export type TenantRegistrationPayload = z.output<typeof tenantRegistrationSchema>;

export const TENANT_DUPLICATE_ERROR_MESSAGE = 'Mã cơ sở hoặc email quản trị đã được đăng ký.';
