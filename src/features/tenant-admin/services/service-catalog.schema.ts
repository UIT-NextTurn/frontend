import { z } from 'zod';

export const SERVICE_NAME_PATTERN = /^[^<>"'%;&]+$/;

export const serviceStatusSchema = z.enum(['ACTIVE', 'INACTIVE']);
export type ServiceStatus = z.infer<typeof serviceStatusSchema>;

export const serviceResponseSchema = z.object({
  id: z.string().min(1),
  serviceCode: z.string().min(1),
  serviceName: z.string().min(1),
  standardDuration: z.number().int().min(1),
  price: z.number().min(0),
  status: serviceStatusSchema,
  createdAt: z.string().nullable().optional(),
  updatedAt: z.string().nullable().optional(),
});

export type ServiceItem = z.infer<typeof serviceResponseSchema>;

export const createServiceSchema = z.object({
  serviceName: z
    .string()
    .trim()
    .min(3, 'Tên dịch vụ phải có ít nhất 3 ký tự.')
    .max(150, 'Tên dịch vụ không được vượt quá 150 ký tự.')
    .regex(SERVICE_NAME_PATTERN, 'Tên dịch vụ không được chứa ký tự đặc biệt (< > " \' % ; &).'),
  standardDuration: z
    .number({ message: 'Vui lòng nhập thời lượng chuẩn hợp lệ.' })
    .int('Thời lượng chuẩn phải là số nguyên dương.')
    .min(1, 'Thời lượng chuẩn phải từ 1 phút trở lên.'),
  price: z.number({ message: 'Vui lòng nhập đơn giá hợp lệ.' }).min(0, 'Đơn giá không được âm.'),
});

export type CreateServicePayload = z.infer<typeof createServiceSchema>;

export const updateServiceSchema = createServiceSchema.extend({
  status: serviceStatusSchema,
});

export type UpdateServicePayload = z.infer<typeof updateServiceSchema>;

/**
 * Translates a backend 409 SVC_004 message into plain Vietnamese copy naming
 * the active Appointment or Queue Ticket count when present, without exposing raw codes.
 */
export function formatServiceDeleteConflictMessage(rawMessage: string | undefined): string {
  if (rawMessage) {
    const countMatch = /\b(\d+)\b/.exec(rawMessage);
    if (countMatch) {
      return `Không thể ngừng hoạt động dịch vụ vì vẫn còn ${countMatch[1]} lịch hẹn hoặc phiếu chờ đang hoạt động.`;
    }
  }

  return 'Không thể ngừng hoạt động dịch vụ vì vẫn còn lịch hẹn hoặc phiếu chờ đang hoạt động.';
}

export const SERVICE_DOMAIN_ERROR_MESSAGES: Record<string, (rawMessage?: string) => string> = {
  SVC_001: () => 'Tên dịch vụ đã tồn tại trong cơ sở này. Vui lòng chọn tên khác.',
  SVC_002: () => 'Không tìm thấy dịch vụ yêu cầu.',
  SVC_004: (rawMessage) => formatServiceDeleteConflictMessage(rawMessage),
};
