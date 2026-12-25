import { z } from 'zod';

import { isSafePublicHttpsUrl } from '@/lib/bff/safe-url';

export const IDP_PROVIDER_TYPES = ['GOOGLE', 'MICROSOFT_ENTRA', 'OIDC', 'SAML'] as const;
export type IdpProviderType = (typeof IDP_PROVIDER_TYPES)[number];

export const IDP_PROVIDER_LABELS: Record<IdpProviderType, string> = {
  GOOGLE: 'Google Workspace',
  MICROSOFT_ENTRA: 'Microsoft Entra ID',
  OIDC: 'OpenID Connect (OIDC)',
  SAML: 'SAML 2.0',
};

const EMAIL_DOMAIN_PATTERN =
  /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

export const tenantIdpResponseSchema = z.object({
  alias: z.string().optional(),
  providerId: z.string().min(1),
  displayName: z.string().min(1),
  clientId: z.string().min(1),
  emailDomains: z.array(z.string()).default([]),
  enabled: z.boolean(),
});

export type TenantIdpConfig = z.infer<typeof tenantIdpResponseSchema>;

export const configureIdpSchema = z
  .object({
    providerType: z.enum(IDP_PROVIDER_TYPES),
    displayName: z
      .string()
      .trim()
      .min(2, 'Vui lòng nhập tên hiển thị từ 2 ký tự trở lên.')
      .max(120, 'Tên hiển thị không được vượt quá 120 ký tự.'),
    clientId: z.string().trim().min(1, 'Vui lòng nhập mã ứng dụng (Client ID).'),
    clientSecret: z.string().trim().min(1, 'Vui lòng nhập khóa bí mật (Client Secret).'),
    discoveryUrl: z.string().trim().optional().default(''),
    emailDomain: z
      .string()
      .trim()
      .min(1, 'Vui lòng nhập tên miền email doanh nghiệp.')
      .refine((value) => !value.includes('@'), {
        message: 'Không nhập ký tự @; chỉ nhập tên miền (ví dụ: benhvien.vn).',
      })
      .refine((value) => EMAIL_DOMAIN_PATTERN.test(value), {
        message: 'Tên miền email không đúng định dạng (ví dụ: benhvien.vn).',
      }),
  })
  .superRefine((values, ctx) => {
    const needsDiscovery =
      values.providerType === 'OIDC' || values.providerType === 'MICROSOFT_ENTRA';

    if (needsDiscovery && !values.discoveryUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['discoveryUrl'],
        message: 'Đường dẫn cấu hình (Discovery URL) là bắt buộc với nhà cung cấp đã chọn.',
      });
      return;
    }

    if (values.discoveryUrl && !isSafePublicHttpsUrl(values.discoveryUrl)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['discoveryUrl'],
        message:
          'Đường dẫn cấu hình phải sử dụng https:// với tên miền công khai hợp lệ (không dùng địa chỉ IP hoặc máy chủ nội bộ).',
      });
    }
  });

export type ConfigureIdpPayload = z.infer<typeof configureIdpSchema>;

export const IDP_DOMAIN_ERROR_MESSAGES: Record<string, (rawMessage?: string) => string> = {
  ADMIN_007: () =>
    'Không thể đồng bộ cấu hình nhà cung cấp danh tính lúc này. Vui lòng kiểm tra lại thông tin kết nối và thử lại.',
  ADMIN_008: () => 'Cơ sở hiện chưa cấu hình nhà cung cấp danh tính.',
  ADMIN_009: () =>
    'Đường dẫn cấu hình (Discovery URL) phải sử dụng https:// trên cổng 443 và trỏ tới tên miền công khai hợp lệ.',
  ADMIN_010: () =>
    'Tên miền email không hợp lệ hoặc thuộc nhà cung cấp email công cộng/nền tảng không được phép liên kết.',
  ADMIN_011: () =>
    'Tên miền email chưa hoàn tất xác minh quyền sở hữu qua bản ghi DNS TXT. Vui lòng xác minh tên miền trước khi lưu cấu hình.',
  ADMIN_012: () => 'Tên miền email này đã được một cơ sở khác đăng ký sử dụng.',
};
