import { z } from 'zod';

import { normalizeWidgetOrigin } from '@/lib/widget/widget-origin';

export const WIDGET_ORIGIN_VALIDATION_MESSAGE =
  'Địa chỉ gốc (origin) không hợp lệ. Chỉ chấp nhận định dạng https://domain[:port] hoặc http://localhost[:port], không chứa đường dẫn hay ký tự đại diện.';

export const addWidgetAllowedDomainSchema = z.object({
  domainName: z
    .string()
    .trim()
    .min(1, 'Vui lòng nhập địa chỉ gốc (origin) của trang web.')
    .max(255, 'Địa chỉ gốc không được vượt quá 255 ký tự.')
    .refine((value) => normalizeWidgetOrigin(value, { allowLocalhostHttp: true }) !== null, {
      error: WIDGET_ORIGIN_VALIDATION_MESSAGE,
    })
    .transform((value) => normalizeWidgetOrigin(value, { allowLocalhostHttp: true }) ?? value),
});

export type AddWidgetAllowedDomainPayload = z.infer<typeof addWidgetAllowedDomainSchema>;

export const widgetAllowedDomainSchema = z.object({
  id: z.string().min(1),
  domainName: z.string().min(1),
  normalizedOrigin: z.string().nullable().optional(),
  createdAt: z.string().nullable().optional(),
});

export type WidgetAllowedDomain = z.infer<typeof widgetAllowedDomainSchema>;

export const tenantWidgetConfigSchema = z.object({
  tenantId: z.string().min(1),
  tenantCode: z.string().min(1),
  tenantName: z.string().optional(),
  configured: z.boolean(),
  widgetApiKey: z.string().nullable().optional(),
  hasSecret: z.boolean(),
  allowedOrigins: z.array(z.string()).default([]),
  domains: z.array(widgetAllowedDomainSchema).default([]),
});

export type TenantWidgetConfig = z.infer<typeof tenantWidgetConfigSchema>;

export const widgetApiKeySchema = z.string().min(1).nullable().optional();

export interface RotatedWidgetSecret {
  tenantId: string;
  tenantCode: string;
  widgetApiKey: string;
  secretKey: string;
}

export const rotateWidgetSecretResponseSchema = z.object({
  tenantId: z.string().min(1),
  tenantCode: z.string().min(1),
  widgetApiKey: z.string().min(1),
  widgetSecretKey: z.string().min(1),
});

export function parseRotateWidgetSecretPayload(payload: unknown): RotatedWidgetSecret | null {
  const parsed = rotateWidgetSecretResponseSchema.safeParse(payload);
  if (!parsed.success) {
    return null;
  }

  return {
    tenantId: parsed.data.tenantId,
    tenantCode: parsed.data.tenantCode,
    widgetApiKey: parsed.data.widgetApiKey,
    secretKey: parsed.data.widgetSecretKey,
  };
}

export type RotateWidgetSecretResponse = z.infer<typeof rotateWidgetSecretResponseSchema>;
