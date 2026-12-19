import { z } from 'zod';

export const QR_MODES = ['DYNAMIC', 'STATIC'] as const;
export type QrMode = (typeof QR_MODES)[number];

export const RECEPTION_POINT_STATUSES = ['ACTIVE', 'INACTIVE'] as const;
export type ReceptionPointStatus = (typeof RECEPTION_POINT_STATUSES)[number];

export const POINT_CODE_PATTERN = /^[A-Za-z0-9_-]+$/;

export const receptionPointResponseSchema = z.object({
  id: z.string().min(1),
  pointCode: z.string().min(1),
  pointName: z.string().min(1),
  locationLabel: z.string().nullable().optional(),
  serviceId: z.string().nullable().optional(),
  serviceCode: z.string().nullable().optional(),
  serviceName: z.string().nullable().optional(),
  qrMode: z.enum(QR_MODES),
  rotationSeconds: z.number().int().nullable().optional(),
  status: z.enum(RECEPTION_POINT_STATUSES),
  createdAt: z.string().nullable().optional(),
  updatedAt: z.string().nullable().optional(),
});

export type ReceptionPointItem = z.infer<typeof receptionPointResponseSchema>;

export const receptionQrResponseSchema = z.object({
  receptionPointId: z.string().min(1),
  pointCode: z.string().min(1),
  pointName: z.string().min(1),
  locationLabel: z.string().nullable().optional(),
  tenantCode: z.string().nullable().optional(),
  serviceId: z.string().nullable().optional(),
  serviceCode: z.string().nullable().optional(),
  serviceName: z.string().nullable().optional(),
  qrMode: z.enum(QR_MODES),
  qrToken: z.string().min(1),
  checkInUrl: z.string().min(1),
  rotationSeconds: z.number().int().nullable().optional(),
  issuedAt: z.string().nullable().optional(),
  expiresAt: z.string().nullable().optional(),
  remainingSeconds: z.number().int().nullable().optional(),
});

export type ReceptionQrPayload = z.infer<typeof receptionQrResponseSchema>;

export const createReceptionPointSchema = z
  .object({
    pointCode: z
      .string()
      .trim()
      .transform((value) => value.toUpperCase())
      .refine((value) => value.length >= 1 && value.length <= 30, {
        message: 'Mã điểm tiếp đón phải từ 1 đến 30 ký tự.',
      })
      .refine((value) => POINT_CODE_PATTERN.test(value), {
        message: 'Mã điểm tiếp đón chỉ được chứa chữ cái, chữ số, dấu gạch ngang hoặc gạch dưới.',
      }),
    pointName: z
      .string()
      .trim()
      .min(1, 'Vui lòng nhập tên điểm tiếp đón.')
      .max(150, 'Tên điểm tiếp đón không được vượt quá 150 ký tự.'),
    locationLabel: z
      .string()
      .trim()
      .max(150, 'Vị trí không được vượt quá 150 ký tự.')
      .optional()
      .default(''),
    serviceId: z.string().trim().optional().default(''),
    qrMode: z.enum(QR_MODES).default('DYNAMIC'),
    rotationSeconds: z.number().int().optional(),
  })
  .superRefine((values, ctx) => {
    if (values.qrMode === 'DYNAMIC') {
      if (
        values.rotationSeconds === undefined ||
        !Number.isFinite(values.rotationSeconds) ||
        values.rotationSeconds < 15
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['rotationSeconds'],
          message: 'Chu kỳ xoay vòng mã QR động phải từ 15 giây trở lên.',
        });
      }
    }
  });

export type CreateReceptionPointPayload = z.infer<typeof createReceptionPointSchema>;

export const updateReceptionPointStatusSchema = z.object({
  status: z.enum(RECEPTION_POINT_STATUSES),
});

/**
 * Rewrites relative (or tenant-prefix-missing) `ReceptionQrResponse.checkInUrl`
 * into an absolute `/<tenantSlug>/check-in?token=...` URL using the request origin
 * and verified session `tenantSlug` (ISS-010 C9).
 */
export function rewriteReceptionCheckInUrl(
  rawUrl: string,
  origin: string,
  tenantSlug: string,
  fallbackToken?: string
): string {
  const safeOrigin = origin.replace(/\/+$/, '');
  const encodedSlug = encodeURIComponent(tenantSlug);

  try {
    const parsed = new URL(rawUrl, safeOrigin);
    const token = parsed.searchParams.get('token') ?? fallbackToken ?? '';
    const target = new URL(`${safeOrigin}/${encodedSlug}/check-in`);
    for (const [key, value] of parsed.searchParams.entries()) {
      target.searchParams.set(key, value);
    }
    if (token && !target.searchParams.has('token')) {
      target.searchParams.set('token', token);
    }
    return target.toString();
  } catch {
    const tokenQuery = fallbackToken ? `?token=${encodeURIComponent(fallbackToken)}` : '';
    return `${safeOrigin}/${encodedSlug}/check-in${tokenQuery}`;
  }
}

export const RECEPTION_POINT_DOMAIN_ERROR_MESSAGES: Record<
  string,
  (rawMessage?: string) => string
> = {
  CHECKIN_002: () => 'Mã điểm tiếp đón đã tồn tại trong cơ sở này. Vui lòng chọn mã khác.',
  CHECKIN_003: () => 'Điểm tiếp đón hiện đang đóng nên không thể tạo mã QR.',
  SVC_002: () => 'Dịch vụ liên kết không tồn tại hoặc đã ngừng hoạt động.',
};
