import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';

export const CUSTOMER_OTP_DEFAULT_EXPIRY_SECONDS = 300;
export const CUSTOMER_OTP_DEFAULT_COOLDOWN_SECONDS = 60;
export const CUSTOMER_OTP_MAX_ATTEMPTS = 3;
export const CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE =
  'Không thể xác minh đăng nhập lúc này. Vui lòng thử lại sau.';

export const customerEmailSchema = z
  .string()
  .trim()
  .min(1, 'Vui lòng nhập email.')
  .pipe(z.email({ error: 'Email không đúng định dạng.' }))
  .transform((value) => value.toLowerCase());

export const customerOtpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Mã xác minh phải gồm đúng 6 chữ số.');

export const customerOtpSendRequestSchema = z
  .object({
    tenantCode: tenantCodeSchema,
    email: customerEmailSchema,
  })
  .strict();

export type CustomerOtpSendRequest = z.infer<typeof customerOtpSendRequestSchema>;

export const customerOtpVerifyRequestSchema = z
  .object({
    tenantCode: tenantCodeSchema,
    email: customerEmailSchema,
    otp: customerOtpCodeSchema,
  })
  .strict();

export type CustomerOtpVerifyRequest = z.infer<typeof customerOtpVerifyRequestSchema>;

export const customerLogoutRequestSchema = z
  .object({
    tenantCode: tenantCodeSchema.optional(),
    clearAll: z.boolean().optional(),
  })
  .strict();

export type CustomerLogoutRequest = z.infer<typeof customerLogoutRequestSchema>;

export const backendCustomerOtpSendDataSchema = z.object({
  email: z.string().optional(),
  contact: z.string().optional(),
  expiresInSeconds: z.number().int().positive().optional(),
  resendCooldownSeconds: z.number().int().positive().optional(),
  message: z.string().optional(),
  existingUser: z.boolean().optional(),
});

const otpCustomerSessionPublicSchema = z.object({
  tenantCode: tenantCodeSchema,
  ledgerScope: z.string().min(1),
  verifiedEmail: customerEmailSchema,
  claimedPhone: z
    .string()
    .regex(/^\d{10}$/)
    .optional(),
  source: z.literal('otp'),
  issuedAt: z.string().min(1),
  expiresAt: z.string().min(1),
});

const widgetCustomerSessionPublicSchema = z.object({
  tenantCode: tenantCodeSchema,
  ledgerScope: z.string().min(1),
  verifiedEmail: z.union([customerEmailSchema, z.literal('')]),
  claimedPhone: z
    .string()
    .regex(/^\d{10}$/)
    .optional(),
  assertedFullName: z.string().trim().min(1).optional(),
  source: z.literal('widget'),
  issuedAt: z.string().min(1),
  expiresAt: z.string().min(1),
});

export const customerSessionPublicSchema = z
  .discriminatedUnion('source', [otpCustomerSessionPublicSchema, widgetCustomerSessionPublicSchema])
  .superRefine((value, ctx) => {
    if (value.source === 'widget' && value.verifiedEmail === '' && !value.claimedPhone) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['verifiedEmail'],
        message: 'Phiên tiện ích đặt lịch phải có email hoặc số điện thoại hợp lệ.',
      });
    }
  });

export type CustomerSessionPublic = z.infer<typeof customerSessionPublicSchema>;

export const customerSessionInspectResponseSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('authenticated'),
    tenantCode: tenantCodeSchema,
    session: customerSessionPublicSchema,
  }),
  z.object({
    status: z.literal('expired'),
    tenantCode: tenantCodeSchema,
    session: z.null(),
  }),
  z.object({
    status: z.literal('unauthenticated'),
    tenantCode: tenantCodeSchema,
    session: z.null(),
  }),
]);

export type CustomerSessionInspectData = z.infer<typeof customerSessionInspectResponseSchema>;
