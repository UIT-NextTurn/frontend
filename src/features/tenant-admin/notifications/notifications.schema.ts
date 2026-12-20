import { z } from 'zod';

export const NOTIFICATION_TEMPLATE_CODES = [
  'APT_CONFIRMATION',
  'APT_REMINDER_24H',
  'APT_REMINDER_1H',
  'APPROACHING_TURN_ALERT',
  'TICKET_CALLED_ALERT',
  'FEEDBACK_SURVEY',
] as const;

export type NotificationTemplateCode = (typeof NOTIFICATION_TEMPLATE_CODES)[number];

export const APPLIED_NOTIFICATION_TEMPLATE_CODES = [
  'APT_REMINDER_24H',
  'APT_REMINDER_1H',
  'APPROACHING_TURN_ALERT',
  'TICKET_CALLED_ALERT',
  'FEEDBACK_SURVEY',
] as const;

export const SUBJECT_TEMPLATE_CODES = [
  'APT_REMINDER_24H',
  'APT_REMINDER_1H',
  'FEEDBACK_SURVEY',
] as const;

export const NOTIFICATION_CHANNELS = ['EMAIL', 'PUSH', 'SMS'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_DELIVERY_STATUSES = ['SUCCESS', 'FAILED'] as const;
export type NotificationDeliveryStatus = (typeof NOTIFICATION_DELIVERY_STATUSES)[number];

export const notificationChannelSchema = z.enum(NOTIFICATION_CHANNELS);
export const notificationDeliveryStatusSchema = z.enum(NOTIFICATION_DELIVERY_STATUSES);

export const notificationTemplateResponseSchema = z.object({
  id: z
    .string()
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  templateCode: z.string().min(1),
  templateName: z.string().min(1),
  channel: notificationChannelSchema,
  subjectTemplate: z
    .string()
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  bodyTemplate: z.string().min(1),
  isActive: z.boolean().optional().default(true),
  customized: z.boolean().optional().default(false),
  updatedAt: z
    .string()
    .nullable()
    .optional()
    .transform((value) => value ?? null),
});

export type NotificationTemplateItem = z.infer<typeof notificationTemplateResponseSchema>;

export const notificationLogResponseSchema = z.object({
  id: z.string().min(1),
  appointmentId: z
    .string()
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  appointmentCode: z
    .string()
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  ticketId: z
    .string()
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  ticketCode: z
    .string()
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  recipientContact: z.string(),
  channel: notificationChannelSchema,
  templateCode: z.string().min(1),
  messagePayload: z
    .string()
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  status: notificationDeliveryStatusSchema,
  errorMessage: z
    .string()
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  sentAt: z
    .string()
    .nullable()
    .optional()
    .transform((value) => value ?? null),
});

export type NotificationLogItem = z.infer<typeof notificationLogResponseSchema>;

export const reminderDispatchSummaryResponseSchema = z.object({
  reminders24hSent: z.number().int().min(0),
  reminders1hSent: z.number().int().min(0),
  failedCount: z.number().int().min(0),
});

export type ReminderDispatchSummary = z.infer<typeof reminderDispatchSummaryResponseSchema>;

export const upsertNotificationTemplateSchema = z.object({
  templateName: z
    .string({ message: 'Vui lòng nhập tên mẫu thông báo.' })
    .trim()
    .min(1, 'Tên mẫu thông báo không được để trống.')
    .max(150, 'Tên mẫu thông báo không được vượt quá 150 ký tự.'),
  subjectTemplate: z
    .string()
    .trim()
    .max(255, 'Tiêu đề không được vượt quá 255 ký tự.')
    .nullable()
    .optional(),
  bodyTemplate: z
    .string({ message: 'Vui lòng nhập nội dung thông báo.' })
    .trim()
    .min(1, 'Nội dung không được để trống.'),
});

export type UpsertNotificationTemplatePayload = z.infer<typeof upsertNotificationTemplateSchema>;

/**
 * Vietnamese recovery copy for active tenant notification domain errors. Raw
 * backend codes are logged only and never rendered into user-facing messages.
 */
export const NOTIFICATION_DOMAIN_ERROR_MESSAGES: Record<string, (rawMessage?: string) => string> = {
  NOTIF_005: () => 'Không tìm thấy mẫu thông báo cho cơ sở.',
  NOTIF_006: () => 'Thông tin mẫu thông báo không hợp lệ. Vui lòng kiểm tra lại.',
};
