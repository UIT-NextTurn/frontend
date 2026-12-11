import { z } from 'zod';

export const appointmentStatusSchema = z.enum([
  'PENDING',
  'CONFIRMED',
  'CHECKED_IN',
  'COMPLETED',
  'CANCELLED',
  'NO_SHOW',
]);

export type AppointmentStatus = z.infer<typeof appointmentStatusSchema>;

export type AppointmentPresentation = 'web' | 'widget';

export const appointmentCodeSchema = z
  .string()
  .trim()
  .transform((value) => value.toUpperCase())
  .pipe(z.string().regex(/^APT-\d{8}-\d{4}$/, 'Mã lịch hẹn không đúng định dạng.'));

export const customerPhoneSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/[\s().-]+/g, ''))
  .pipe(z.string().regex(/^\d{10}$/, 'Số điện thoại phải gồm đúng 10 chữ số.'));

export const appointmentLookupRequestSchema = z
  .object({
    appointmentCode: appointmentCodeSchema,
    customerPhone: customerPhoneSchema,
  })
  .strict();

export type AppointmentLookupRequest = z.infer<typeof appointmentLookupRequestSchema>;

export const appointmentQrRevealRequestSchema = z
  .object({
    customerPhone: customerPhoneSchema.optional(),
  })
  .strict();

export type AppointmentQrRevealRequest = z.infer<typeof appointmentQrRevealRequestSchema>;

export const appointmentCancelRequestSchema = z
  .object({
    cancellationReason: z.string().max(500, 'Lý do hủy tối đa 500 ký tự.').optional(),
    reason: z.string().max(500, 'Lý do hủy tối đa 500 ký tự.').optional(),
    customerPhone: customerPhoneSchema.optional(),
  })
  .strict();

export type AppointmentCancelRequest = z.infer<typeof appointmentCancelRequestSchema>;

export const appointmentRescheduleRequestSchema = z
  .object({
    newSlotId: z.string().trim().min(1, 'Vui lòng chọn khung giờ mới.'),
    requestedProviderId: z
      .string()
      .trim()
      .min(1, 'Mã điểm phục vụ không hợp lệ.')
      .max(36, 'Mã điểm phục vụ không hợp lệ.')
      .nullable()
      .optional(),
    clearRequestedProvider: z.boolean().optional(),
    customerPhone: customerPhoneSchema.optional(),
  })
  .strict()
  .superRefine((values, ctx) => {
    if (values.clearRequestedProvider === true && typeof values.requestedProviderId === 'string') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['requestedProviderId'],
        message: 'Không thể vừa chọn điểm phục vụ mới vừa chọn để cơ sở sắp xếp.',
      });
    }
  });

export type AppointmentRescheduleRequest = z.infer<typeof appointmentRescheduleRequestSchema>;

export type RescheduleProviderChange =
  { kind: 'preserve' } | { kind: 'replace'; requestedProviderId: string } | { kind: 'clear' };

/**
 * Resolves whether a Reschedule request preserves the existing appointed
 * Service Point, explicitly replaces it, or explicitly clears it for pooled
 * assignment (`Để cơ sở sắp xếp`).
 */
export function resolveRescheduleProviderChange(
  input: Pick<AppointmentRescheduleRequest, 'requestedProviderId' | 'clearRequestedProvider'>
): RescheduleProviderChange {
  if (input.clearRequestedProvider === true || input.requestedProviderId === null) {
    return { kind: 'clear' };
  }
  if (typeof input.requestedProviderId === 'string') {
    return { kind: 'replace', requestedProviderId: input.requestedProviderId };
  }
  return { kind: 'preserve' };
}

export const appointmentCheckInWindowSchema = z.object({
  opensAt: z.string().min(1),
  closesAt: z.string().min(1),
});

export const appointmentPublicSchema = z.object({
  appointmentCode: z.string().min(1),
  status: appointmentStatusSchema,
  tenantName: z.string().min(1),
  serviceId: z.string().min(1),
  serviceName: z.string().min(1),
  workDate: z.string().min(1),
  slotStart: z.string().min(1),
  slotEnd: z.string().min(1),
  requestedProviderId: z.string().min(1).optional(),
  requestedProviderName: z.string().min(1).optional(),
  customerName: z.string().min(1).optional(),
  customerPhoneMasked: z.string().min(1),
  hasCustomerEmail: z.boolean(),
  canModify: z.boolean(),
  checkInWindow: appointmentCheckInWindowSchema,
});

export type AppointmentPublic = z.infer<typeof appointmentPublicSchema>;

export const appointmentQrRevealStateSchema = z.object({
  immediate: z.boolean(),
});

export type AppointmentQrRevealState = z.infer<typeof appointmentQrRevealStateSchema>;

export const appointmentConfirmationDataSchema = z.object({
  appointment: appointmentPublicSchema,
  qrReveal: appointmentQrRevealStateSchema,
});

export type AppointmentConfirmationData = z.infer<typeof appointmentConfirmationDataSchema>;

export const appointmentConfirmationEnvelopeSchema = z.object({
  success: z.literal(true),
  data: appointmentConfirmationDataSchema,
});

export const appointmentQrEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.object({
    qrToken: z.string().min(1),
  }),
});

export const appointmentMutationEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.object({
    appointment: appointmentPublicSchema,
  }),
});

export const appointmentStatusLabels: Record<AppointmentStatus, string> = {
  PENDING: 'Đang chờ xác nhận',
  CONFIRMED: 'Đã xác nhận',
  CHECKED_IN: 'Đã check-in',
  COMPLETED: 'Đã hoàn tất',
  CANCELLED: 'Đã hủy',
  NO_SHOW: 'Vắng mặt',
};

const WEEKDAY_LABELS = [
  'Chủ nhật',
  'Thứ hai',
  'Thứ ba',
  'Thứ tư',
  'Thứ năm',
  'Thứ sáu',
  'Thứ bảy',
] as const;

const MINUTES_PER_DAY = 24 * 60;
const CHECK_IN_LEAD_MINUTES = 15;
const CHECK_IN_LAG_MINUTES = 10;

function parseClockMinutes(value: string): { hours: number; minutes: number } | null {
  const match = /^(\d{1,2}):(\d{2})/.exec(value.trim());
  if (!match?.[1] || !match[2]) {
    return null;
  }

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    return null;
  }

  return { hours, minutes };
}

function formatClockMinutes(totalMinutes: number): string {
  const normalized = ((totalMinutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const hours = Math.floor(normalized / 60);
  const minutes = normalized % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/**
 * Trims backend slot times (`08:00:00`) to the `HH:mm` wall-clock form used by
 * Customer surfaces. Invalid values are returned unchanged so the schema fails
 * upstream instead of rendering a misleading time.
 */
export function normalizeSlotTime(value: string): string {
  const parsed = parseClockMinutes(value);
  if (!parsed) {
    return value.trim();
  }
  return formatClockMinutes(parsed.hours * 60 + parsed.minutes);
}

/**
 * Computes the check-in window as 15 minutes before to 10 minutes after the
 * Appointment's slot start, without applying the browser timezone.
 */
export function computeCheckInWindow(slotStart: string): { opensAt: string; closesAt: string } {
  const parsed = parseClockMinutes(slotStart);
  if (!parsed) {
    return { opensAt: '', closesAt: '' };
  }

  const startMinutes = parsed.hours * 60 + parsed.minutes;
  return {
    opensAt: formatClockMinutes(startMinutes - CHECK_IN_LEAD_MINUTES),
    closesAt: formatClockMinutes(startMinutes + CHECK_IN_LAG_MINUTES),
  };
}

/**
 * Masks a contact phone down to the last four digits for Customer surfaces.
 */
export function maskCustomerPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  const lastFour = digits.slice(-4);
  return lastFour ? `**** ${lastFour}` : '****';
}

/**
 * Formats a `YYYY-MM-DD` work date as a Vietnamese weekday label read in UTC so
 * the calendar day never shifts with the viewer's timezone.
 */
export function formatAppointmentDate(workDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(workDate.trim());
  if (!match?.[1] || !match[2] || !match[3]) {
    return workDate.trim();
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  const weekday = WEEKDAY_LABELS[date.getUTCDay()] ?? '';

  return `${weekday}, ${match[3]}/${match[2]}/${match[1]}`;
}

/**
 * Formats a slot start and end as a compact wall-clock range.
 */
export function formatSlotRange(slotStart: string, slotEnd: string): string {
  return `${normalizeSlotTime(slotStart)} - ${normalizeSlotTime(slotEnd)}`;
}
