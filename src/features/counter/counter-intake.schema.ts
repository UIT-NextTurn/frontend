import { z } from 'zod';

import { MISSING_RECEPTION_POINT_MESSAGE } from './counter-intake-copy';

export const DESK_MISSING_RECEPTION_POINT_MESSAGE = MISSING_RECEPTION_POINT_MESSAGE;

export const COUNTER_WALK_IN_PHONE_PATTERN = /^[0-9]{10}$/;
export const COUNTER_WALK_IN_PLACEHOLDER_PHONE = '0000000000';

export const COUNTER_APPOINTMENT_STATUSES = [
  'PENDING',
  'CONFIRMED',
  'CHECKED_IN',
  'COMPLETED',
  'CANCELLED',
  'NO_SHOW',
] as const;

export type CounterAppointmentStatusFilter = (typeof COUNTER_APPOINTMENT_STATUSES)[number] | 'ALL';

export const COUNTER_APPOINTMENT_STATUS_LABELS: Record<
  (typeof COUNTER_APPOINTMENT_STATUSES)[number],
  string
> = {
  PENDING: 'Chờ xác nhận',
  CONFIRMED: 'Đã xác nhận',
  CHECKED_IN: 'Đã check-in',
  COMPLETED: 'Hoàn thành',
  CANCELLED: 'Đã hủy',
  NO_SHOW: 'Vắng mặt',
};

const nullableString = z
  .string()
  .nullish()
  .transform((value) => value ?? null);

const nullableInt = z
  .number()
  .int()
  .nullish()
  .transform((value) => value ?? null);

export const receptionPointQrModeSchema = z.enum(['DYNAMIC', 'STATIC']);
export const receptionPointStatusSchema = z.enum(['ACTIVE', 'INACTIVE']);

export const receptionPointSchema = z.object({
  id: z.string().min(1),
  pointCode: z.string().min(1),
  pointName: z.string().min(1),
  locationLabel: nullableString,
  serviceId: nullableString,
  serviceCode: nullableString,
  serviceName: nullableString,
  qrMode: receptionPointQrModeSchema,
  rotationSeconds: nullableInt,
  status: receptionPointStatusSchema,
  createdAt: nullableString,
  updatedAt: nullableString,
});

export type CounterReceptionPoint = z.infer<typeof receptionPointSchema>;

export const receptionQrSchema = z.object({
  receptionPointId: z.string().min(1),
  pointCode: z.string().min(1),
  pointName: z.string().min(1),
  locationLabel: nullableString,
  tenantCode: nullableString,
  serviceId: nullableString,
  serviceCode: nullableString,
  serviceName: nullableString,
  qrMode: receptionPointQrModeSchema,
  qrToken: z.string().min(1),
  checkInUrl: z.string().min(1),
  rotationSeconds: nullableInt,
  issuedAt: nullableString,
  expiresAt: nullableString,
  remainingSeconds: nullableInt,
});

export type CounterReceptionQr = z.infer<typeof receptionQrSchema>;

export const counterIntakeAppointmentRequestSchema = z
  .object({
    receptionPointId: z.string().trim().min(1),
    appointmentId: z
      .string()
      .trim()
      .max(120, 'Mã lịch hẹn không vượt quá 120 ký tự.')
      .optional()
      .transform((value) => (value && value.length > 0 ? value : undefined)),
    qrToken: z
      .string()
      .trim()
      .max(4096, 'Mã QR lịch hẹn không hợp lệ.')
      .optional()
      .transform((value) => (value && value.length > 0 ? value : undefined)),
  })
  .superRefine((values, context) => {
    if (!values.appointmentId && !values.qrToken) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['appointmentId'],
        message: 'Vui lòng nhập mã lịch hẹn hoặc mã QR lịch hẹn.',
      });
    }
  });

export type CounterIntakeAppointmentRequest = z.infer<typeof counterIntakeAppointmentRequestSchema>;

export const counterWalkInFormSchema = z.object({
  serviceId: z.string().trim().min(1, 'Vui lòng chọn dịch vụ.'),
  customerPhone: z
    .string()
    .trim()
    .regex(COUNTER_WALK_IN_PHONE_PATTERN, 'Vui lòng nhập số điện thoại gồm đúng 10 chữ số.')
    .refine(
      (value) => value !== COUNTER_WALK_IN_PLACEHOLDER_PHONE,
      'Vui lòng nhập số điện thoại thật gồm 10 chữ số (không dùng số giữ chỗ).'
    ),
  customerName: z.string().max(150, 'Họ tên không vượt quá 150 ký tự.').optional(),
});

export type CounterWalkInFormInput = z.input<typeof counterWalkInFormSchema>;
export type CounterWalkInFormOutput = z.output<typeof counterWalkInFormSchema>;

export const counterAppointmentFormSchema = z.object({
  appointmentInput: z.string().trim().min(1, 'Vui lòng nhập mã lịch hẹn hoặc mã QR lịch hẹn.'),
});

export type CounterAppointmentFormInput = z.input<typeof counterAppointmentFormSchema>;
export type CounterAppointmentFormOutput = z.output<typeof counterAppointmentFormSchema>;

export const counterIntakeWalkInRequestSchema = z.object({
  receptionPointId: z.string().trim().min(1),
  serviceId: z
    .string()
    .trim()
    .min(1, 'Vui lòng chọn dịch vụ.')
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
  customerPhone: z
    .string()
    .trim()
    .regex(COUNTER_WALK_IN_PHONE_PATTERN, 'Vui lòng nhập số điện thoại gồm đúng 10 chữ số.')
    .refine(
      (value) => value !== COUNTER_WALK_IN_PLACEHOLDER_PHONE,
      'Vui lòng nhập số điện thoại thật gồm 10 chữ số (không dùng số giữ chỗ).'
    ),
  customerName: z
    .string()
    .trim()
    .max(150, 'Họ tên không vượt quá 150 ký tự.')
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
});

export type CounterIntakeWalkInRequest = z.infer<typeof counterIntakeWalkInRequestSchema>;

export const counterAppointmentCancelRequestSchema = z.object({
  cancellationReason: z
    .string()
    .trim()
    .max(500, 'Lý do hủy không vượt quá 500 ký tự.')
    .optional()
    .default(''),
  customerPhone: z
    .string()
    .trim()
    .max(20, 'Số điện thoại không hợp lệ.')
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
});

export type CounterAppointmentCancelRequest = z.infer<typeof counterAppointmentCancelRequestSchema>;

export const counterAppointmentRescheduleRequestSchema = z.object({
  newSlotId: z.string().trim().min(1, 'Vui lòng chọn khung giờ mới.').max(120),
  holdingToken: z
    .string()
    .trim()
    .max(500)
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
  customerPhone: z
    .string()
    .trim()
    .max(20, 'Số điện thoại không hợp lệ.')
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
});

export type CounterAppointmentRescheduleRequest = z.infer<
  typeof counterAppointmentRescheduleRequestSchema
>;
