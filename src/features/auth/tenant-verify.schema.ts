import { z } from 'zod';

import { isSafeHttpUrl } from '@/lib/bff/safe-url';

export { isSafeHttpUrl };

export const TENANT_CODE_PATTERN = /^[a-z0-9-]+$/;

export const tenantCodeSchema = z
  .string()
  .trim()
  .min(1, 'Vui lòng nhập mã cơ sở.')
  .min(3, 'Mã cơ sở phải có từ 3 đến 30 ký tự.')
  .max(30, 'Mã cơ sở tối đa 30 ký tự.')
  .regex(TENANT_CODE_PATTERN, 'Mã cơ sở chỉ gồm chữ thường không dấu, số và dấu gạch ngang (-).');

export const tenantVerifySchema = z.object({
  tenantCode: tenantCodeSchema,
});

export type TenantVerifyInput = z.infer<typeof tenantVerifySchema>;

export const inactiveTenantStatusSchema = z.enum(['PENDING_APPROVAL', 'SUSPENDED', 'REJECTED']);

export type InactiveTenantStatus = z.infer<typeof inactiveTenantStatusSchema>;

/**
 * Extracts a known non-active Tenant status from backend AUTH_004 message text.
 */
export function extractInactiveTenantStatus(
  message: string | undefined
): InactiveTenantStatus | undefined {
  if (!message) {
    return undefined;
  }

  const match = message.match(/\b(PENDING_APPROVAL|SUSPENDED|REJECTED)\b/);
  if (!match?.[1]) {
    return undefined;
  }

  const parsed = inactiveTenantStatusSchema.safeParse(match[1]);
  return parsed.success ? parsed.data : undefined;
}

export const tenantVerifyResponseDataSchema = z.object({
  tenantId: z.string(),
  tenantCode: z.string(),
  tenantName: z.string(),
  status: z.literal('ACTIVE'),
  organisationId: z.string().nullable().optional(),
  loginUrl: z.string().refine(isSafeHttpUrl, {
    message: 'Đường dẫn đăng nhập không hợp lệ.',
  }),
  logoUrl: z
    .string()
    .nullish()
    .transform((value) => (typeof value === 'string' && isSafeHttpUrl(value) ? value : null))
    .optional(),
  allowedRoles: z.array(z.string()),
});

export type TenantVerifyResponseData = z.infer<typeof tenantVerifyResponseDataSchema>;
