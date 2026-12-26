import { z } from 'zod';

export const CHECK_IN_PHONE_REGEX = /^[0-9]{10}$/;
export const CHECK_IN_PLACEHOLDER_PHONE = '0000000000';

export const walkInCheckInFormSchema = z.object({
  serviceId: z.string().trim().min(1, 'Vui lòng chọn dịch vụ bạn cần thực hiện.'),
  customerPhone: z
    .string()
    .trim()
    .regex(CHECK_IN_PHONE_REGEX, 'Vui lòng nhập số điện thoại gồm đúng 10 chữ số.')
    .refine(
      (value) => value !== CHECK_IN_PLACEHOLDER_PHONE,
      'Vui lòng nhập số điện thoại thật gồm 10 chữ số (không dùng số giữ chỗ).'
    ),
  customerName: z.string().max(150).optional(),
});

export type WalkInCheckInFormInput = z.input<typeof walkInCheckInFormSchema>;
export type WalkInCheckInFormOutput = z.output<typeof walkInCheckInFormSchema>;

export const appointmentCheckInFormSchema = z.object({
  appointmentInput: z
    .string()
    .trim()
    .min(1, 'Vui lòng nhập mã lịch hẹn hoặc mã QR lịch hẹn của bạn.'),
});

export type AppointmentCheckInFormInput = z.input<typeof appointmentCheckInFormSchema>;
export type AppointmentCheckInFormOutput = z.output<typeof appointmentCheckInFormSchema>;
