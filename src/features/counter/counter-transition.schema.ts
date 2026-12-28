import { z } from 'zod';

const versionSchema = z
  .number({ error: 'Phiên bản phiếu phải là số nguyên.' })
  .int('Phiên bản phiếu phải là số nguyên.')
  .min(0, 'Phiên bản phiếu không hợp lệ.');

const counterLabelSchema = z
  .string({ error: 'Quầy phục vụ không hợp lệ.' })
  .trim()
  .max(50, 'Quầy phục vụ không được vượt quá 50 ký tự.');

const optionalIdentifierSchema = z
  .string({ error: 'Giá trị không hợp lệ.' })
  .trim()
  .min(1, 'Giá trị không hợp lệ.')
  .max(100, 'Giá trị quá dài.');

export const callNextRequestSchema = z.object({
  serviceId: z
    .string({ error: 'Vui lòng chọn dịch vụ.' })
    .trim()
    .min(1, 'Vui lòng chọn dịch vụ.')
    .max(100, 'Mã dịch vụ không hợp lệ.'),
  counterStaffId: optionalIdentifierSchema.optional(),
  counterLabel: counterLabelSchema.optional(),
});

export type CallNextRequest = z.infer<typeof callNextRequestSchema>;

export const ticketTransitionRequestSchema = z.object({
  expectedVersion: versionSchema.optional(),
  counterLabel: counterLabelSchema.optional(),
});

export type TicketTransitionRequest = z.infer<typeof ticketTransitionRequestSchema>;

export const serveTicketRequestSchema = z.object({
  providerId: optionalIdentifierSchema.optional(),
  expectedVersion: versionSchema.optional(),
});

export type ServeTicketRequest = z.infer<typeof serveTicketRequestSchema>;
