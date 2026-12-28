import { z } from 'zod';

export const SHIFT_STATUSES = ['SCHEDULED', 'COMPLETED', 'CANCELLED'] as const;
export type ShiftStatus = (typeof SHIFT_STATUSES)[number];

export const DAYS_OF_WEEK = [
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY',
] as const;
export type DayOfWeek = (typeof DAYS_OF_WEEK)[number];

export const DAY_OF_WEEK_LABELS: Record<DayOfWeek, string> = {
  MONDAY: 'T2',
  TUESDAY: 'T3',
  WEDNESDAY: 'T4',
  THURSDAY: 'T5',
  FRIDAY: 'T6',
  SATURDAY: 'T7',
  SUNDAY: 'CN',
};

export const SERVICE_POINT_SELECTION_MODES = ['NONE', 'OPTIONAL'] as const;
export type ServicePointSelectionMode = (typeof SERVICE_POINT_SELECTION_MODES)[number];

export const shiftResponseSchema = z.object({
  id: z.string().min(1),
  staffId: z.string().min(1),
  staffCode: z.string().nullable().optional(),
  staffFullName: z.string().nullable().optional(),
  serviceId: z.string().min(1),
  serviceName: z.string().nullable().optional(),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  shiftStart: z.string().min(4),
  shiftEnd: z.string().min(4),
  status: z.enum(SHIFT_STATUSES),
  createdAt: z.string().nullable().optional(),
});

export type ShiftItem = z.infer<typeof shiftResponseSchema>;

export const timeSlotResponseSchema = z.object({
  id: z.string().min(1),
  serviceId: z.string().min(1),
  serviceName: z.string().nullable().optional(),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  slotStart: z.string().min(4),
  slotEnd: z.string().min(4),
  capacityPerSlot: z.number().int().min(0),
  bookedCount: z.number().int().min(0),
  availableCount: z.number().int().min(0),
  status: z.enum(['AVAILABLE', 'HOLDING', 'BOOKED']),
});

export type TimeSlotItem = z.infer<typeof timeSlotResponseSchema>;

export const calendarSettingsResponseSchema = z.object({
  id: z.string().optional(),
  minLeadTimeHours: z.number().int().min(0),
  maxAdvanceBookingDays: z.number().int().min(1),
  cancellationDeadlineHours: z.number().int().min(0),
  servicePointSelectionMode: z.enum(SERVICE_POINT_SELECTION_MODES),
  updatedAt: z.string().nullable().optional(),
});

export type CalendarSettings = z.infer<typeof calendarSettingsResponseSchema>;

export const backendCalendarSettingsResponseSchema = z
  .object({
    id: z.string().optional(),
    minLeadTimeHours: z.number().int().min(0),
    maxAdvanceBookingDays: z.number().int().min(1),
    cancellationDeadlineHours: z.number().int().min(0),
    specialistSelectionMode: z.enum(SERVICE_POINT_SELECTION_MODES),
    updatedAt: z.string().nullable().optional(),
  })
  .transform(({ specialistSelectionMode, ...rest }): CalendarSettings => ({
    ...rest,
    servicePointSelectionMode: specialistSelectionMode,
  }));

export const updateCalendarSettingsSchema = z.object({
  minLeadTimeHours: z
    .number({ message: 'Vui lòng nhập số giờ hợp lệ.' })
    .int('Phải là số nguyên.')
    .min(0, 'Thời gian đặt trước tối thiểu không được âm.'),
  maxAdvanceBookingDays: z
    .number({ message: 'Vui lòng nhập số ngày hợp lệ.' })
    .int('Phải là số nguyên.')
    .min(1, 'Số ngày đặt trước tối đa phải từ 1 ngày trở lên.'),
  cancellationDeadlineHours: z
    .number({ message: 'Vui lòng nhập số giờ hợp lệ.' })
    .int('Phải là số nguyên.')
    .min(0, 'Thời hạn hủy lịch không được âm.'),
  servicePointSelectionMode: z.enum(SERVICE_POINT_SELECTION_MODES),
});

export type UpdateCalendarSettingsPayload = z.infer<typeof updateCalendarSettingsSchema>;

export function toBackendCalendarSettingsPayload(payload: UpdateCalendarSettingsPayload) {
  const { servicePointSelectionMode, ...rest } = payload;
  return {
    ...rest,
    specialistSelectionMode: servicePointSelectionMode,
  };
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function parseTimeToMinutes(value: string): number {
  const parts = value.split(':');
  const hours = Number(parts[0] ?? 0);
  const minutes = Number(parts[1] ?? 0);
  return hours * 60 + minutes;
}

export function formatShortTime(value: string): string {
  return value.slice(0, 5);
}

export const createShiftSchema = z
  .object({
    staffId: z.string().trim().min(1, 'Vui lòng chọn Điểm phục vụ.'),
    serviceId: z.string().trim().min(1, 'Vui lòng chọn dịch vụ.'),
    workDate: z.string().regex(ISO_DATE_PATTERN, 'Vui lòng chọn ngày làm việc hợp lệ.'),
    shiftStart: z.string().regex(TIME_PATTERN, 'Giờ bắt đầu không hợp lệ.'),
    shiftEnd: z.string().regex(TIME_PATTERN, 'Giờ kết thúc không hợp lệ.'),
    repeatUntil: z.string().trim().optional().default(''),
    repeatDays: z.array(z.enum(DAYS_OF_WEEK)).optional().default([]),
  })
  .superRefine((values, ctx) => {
    if (parseTimeToMinutes(values.shiftEnd) <= parseTimeToMinutes(values.shiftStart)) {
      ctx.addIssue({
        code: 'custom',
        path: ['shiftEnd'],
        message: 'Giờ bắt đầu phải trước giờ kết thúc.',
      });
    }

    if (values.repeatUntil) {
      if (!ISO_DATE_PATTERN.test(values.repeatUntil)) {
        ctx.addIssue({
          code: 'custom',
          path: ['repeatUntil'],
          message: 'Ngày kết thúc lặp không hợp lệ.',
        });
        return;
      }

      if (values.repeatUntil < values.workDate) {
        ctx.addIssue({
          code: 'custom',
          path: ['repeatUntil'],
          message: 'Ngày kết thúc lặp không được trước ngày bắt đầu.',
        });
        return;
      }

      const diffDays = diffIsoDays(values.workDate, values.repeatUntil);
      if (diffDays > 89) {
        ctx.addIssue({
          code: 'custom',
          path: ['repeatUntil'],
          message: 'Chuỗi lặp tối đa 90 ngày (tính cả ngày bắt đầu).',
        });
        return;
      }

      const resolvedDates = resolveRecurrenceDates({
        workDate: values.workDate,
        repeatUntil: values.repeatUntil,
        repeatDays: values.repeatDays,
      });
      if (resolvedDates.length > 90) {
        ctx.addIssue({
          code: 'custom',
          path: ['repeatUntil'],
          message: 'Mỗi lần tạo tối đa 90 ca làm việc.',
        });
      }
    }
  });

export type CreateShiftPayload = z.infer<typeof createShiftSchema>;

export const updateShiftSchema = z
  .object({
    shiftStart: z.string().regex(TIME_PATTERN, 'Giờ bắt đầu không hợp lệ.'),
    shiftEnd: z.string().regex(TIME_PATTERN, 'Giờ kết thúc không hợp lệ.'),
  })
  .superRefine((values, ctx) => {
    if (parseTimeToMinutes(values.shiftEnd) <= parseTimeToMinutes(values.shiftStart)) {
      ctx.addIssue({
        code: 'custom',
        path: ['shiftEnd'],
        message: 'Giờ bắt đầu phải trước giờ kết thúc.',
      });
    }
  });

export type UpdateShiftPayload = z.infer<typeof updateShiftSchema>;

function parseIsoUtcDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatUtcDateIso(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const DEFAULT_TENANT_TIMEZONE = 'Asia/Ho_Chi_Minh';

/**
 * Returns today's ISO date (`YYYY-MM-DD`) in the Tenant's operational timezone
 * so SSR (UTC) and browser (Vietnam) render the exact same initial day.
 */
export function getTenantTodayIso(
  timeZone: string = DEFAULT_TENANT_TIMEZONE,
  now: Date = new Date()
): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const year = parts.find((part) => part.type === 'year')?.value;
    const month = parts.find((part) => part.type === 'month')?.value;
    const day = parts.find((part) => part.type === 'day')?.value;
    if (year && month && day) {
      return `${year}-${month}-${day}`;
    }
  } catch {
    // Fall back to local wall-clock date when Intl timeZone data is unavailable.
  }
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayIso(now: Date = new Date()): string {
  return getTenantTodayIso(DEFAULT_TENANT_TIMEZONE, now);
}

/**
 * Returns the Monday ISO date (YYYY-MM-DD) for the week containing `isoDate`.
 */
export function getMondayIso(isoDate: string): string {
  const parsed = ISO_DATE_PATTERN.test(isoDate)
    ? parseIsoUtcDate(isoDate)
    : parseIsoUtcDate(getTodayIso());
  const day = parsed.getUTCDay(); // 0=Sun, 1=Mon...6=Sat
  const offsetToMonday = day === 0 ? -6 : 1 - day;
  parsed.setUTCDate(parsed.getUTCDate() + offsetToMonday);
  return formatUtcDateIso(parsed);
}

export function addIsoDays(isoDate: string, deltaDays: number): string {
  const date = parseIsoUtcDate(isoDate);
  date.setUTCDate(date.getUTCDate() + deltaDays);
  return formatUtcDateIso(date);
}

export function diffIsoDays(startIso: string, endIso: string): number {
  const start = parseIsoUtcDate(startIso).getTime();
  const end = parseIsoUtcDate(endIso).getTime();
  return Math.round((end - start) / 86_400_000);
}

export function getWeekDates(mondayIso: string): string[] {
  return Array.from({ length: 7 }, (item, index) => {
    void item;
    return addIsoDays(mondayIso, index);
  });
}

function getDayOfWeekEnum(isoDate: string): DayOfWeek {
  const day = parseIsoUtcDate(isoDate).getUTCDay();
  const map: Record<number, DayOfWeek> = {
    1: 'MONDAY',
    2: 'TUESDAY',
    3: 'WEDNESDAY',
    4: 'THURSDAY',
    5: 'FRIDAY',
    6: 'SATURDAY',
    0: 'SUNDAY',
  };
  return map[day];
}

/**
 * Resolves all shift dates produced by a single or recurring shift submission.
 * Empty `repeatDays` with `repeatUntil` means every day, matching the backend.
 */
export function resolveRecurrenceDates(input: {
  workDate: string;
  repeatUntil?: string;
  repeatDays?: DayOfWeek[];
}): string[] {
  if (!ISO_DATE_PATTERN.test(input.workDate)) {
    return [];
  }

  if (!input.repeatUntil || !ISO_DATE_PATTERN.test(input.repeatUntil)) {
    return [input.workDate];
  }

  if (input.repeatUntil < input.workDate) {
    return [];
  }

  const totalSpan = diffIsoDays(input.workDate, input.repeatUntil);
  if (totalSpan > 89) {
    return [];
  }

  const filterDays =
    input.repeatDays && input.repeatDays.length > 0 ? new Set(input.repeatDays) : null;
  const dates: string[] = [];

  for (let offset = 0; offset <= totalSpan; offset += 1) {
    const candidate = addIsoDays(input.workDate, offset);
    if (!filterDays || filterDays.has(getDayOfWeekEnum(candidate))) {
      dates.push(candidate);
    }
  }

  return dates;
}

/**
 * Checks whether any loaded Time Slot in the shift window has `bookedCount > 0`.
 */
export function hasBookedSlotInShiftWindow(shift: ShiftItem, slots: TimeSlotItem[]): boolean {
  const shiftStartMin = parseTimeToMinutes(shift.shiftStart);
  const shiftEndMin = parseTimeToMinutes(shift.shiftEnd);

  return slots.some((slot) => {
    if (slot.serviceId !== shift.serviceId || slot.workDate !== shift.workDate) {
      return false;
    }
    if (slot.bookedCount <= 0) {
      return false;
    }
    const slotStartMin = parseTimeToMinutes(slot.slotStart);
    const slotEndMin = parseTimeToMinutes(slot.slotEnd);
    return slotStartMin < shiftEndMin && slotEndMin > shiftStartMin;
  });
}

export const SHIFT_CANCEL_SYS_005_MESSAGE =
  'Không thể hủy ca vì ca đã có lịch sử lịch hẹn. Vui lòng chỉnh sửa giờ hoặc liên hệ hỗ trợ kỹ thuật.';

export const SHIFT_CANCEL_BOOKED_TOOLTIP = 'Ca đã có lịch hẹn nên tạm thời không thể hủy.';

export const CALENDAR_DOMAIN_ERROR_MESSAGES: Record<string, (rawMessage?: string) => string> = {
  CAL_001: () => 'Không tìm thấy Điểm phục vụ được chọn hoặc Điểm phục vụ đã bị xóa.',
  CAL_002: () => 'Điểm phục vụ được chọn hiện đang ngừng hoạt động.',
  CAL_003: () =>
    'Điểm phục vụ chưa được phân công dịch vụ nào. Vui lòng phân công dịch vụ trước khi xếp ca.',
  CAL_004: () => 'Dịch vụ được chọn không tồn tại hoặc đã ngừng hoạt động.',
  CAL_005: () => 'Điểm phục vụ chưa được phân công phụ trách dịch vụ này.',
  CAL_006: () =>
    'Điểm phục vụ phụ trách nhiều dịch vụ. Vui lòng chọn cụ thể dịch vụ cho ca làm việc.',
  CAL_007: () => 'Ngày làm việc không thể ở trong quá khứ. Vui lòng chọn từ hôm nay trở đi.',
  CAL_008: () => 'Giờ bắt đầu phải trước giờ kết thúc.',
  CAL_009: (rawMessage) => {
    const mins = rawMessage ? /\b(\d+)\b/.exec(rawMessage)?.[1] : undefined;
    return mins
      ? `Thời lượng ca làm việc phải đạt tối thiểu ${mins} phút theo thời lượng chuẩn của dịch vụ.`
      : 'Thời lượng ca làm việc phải lớn hơn hoặc bằng thời lượng chuẩn tối thiểu của dịch vụ.';
  },
  CAL_010: () =>
    'Ca làm việc bị trùng khung giờ với một ca khác đã tồn tại. Không có ca nào được tạo trong lô này.',
  CAL_011: () => 'Không tìm thấy ca làm việc yêu cầu. Vui lòng làm mới lịch.',
  CAL_012: () => 'Trạng thái ca làm việc đã thay đổi trước đó. Vui lòng làm mới lịch.',
  CAL_017: (rawMessage) => {
    const count = rawMessage ? /\b(\d+)\b/.exec(rawMessage)?.[1] : undefined;
    return count
      ? `Không thể hủy ca vì vẫn còn ${count} lịch hẹn đã xác nhận. Vui lòng hủy lịch hẹn hoặc điều chuyển Điểm phục vụ thay thế trước khi hủy ca.`
      : 'Không thể hủy ca vì vẫn còn lịch hẹn đã xác nhận. Vui lòng hủy lịch hẹn hoặc điều chuyển Điểm phục vụ thay thế trước khi hủy ca.';
  },
  CAL_018: (rawMessage) => {
    const count = rawMessage ? /\b(\d+)\b/.exec(rawMessage)?.[1] : undefined;
    return count
      ? `Không thể rút ngắn ca vì vẫn còn ${count} lịch hẹn đã đặt trong khung giờ bị cắt giảm.`
      : 'Không thể rút ngắn ca vì vẫn còn lịch hẹn đã đặt trong khung giờ bị cắt giảm.';
  },
  CAL_020: () => 'Chỉ các Điểm phục vụ đang hoạt động mới có thể được xếp ca làm việc.',
};
