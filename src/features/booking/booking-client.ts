import { z } from 'zod';

import {
  type CustomerSessionPublic,
  customerSessionPublicSchema,
} from '@/features/customer-auth/customer-otp.schema';

import {
  bookingErrorEnvelopeSchema,
  type CreateAppointmentRequestPayload,
  type CreatedAppointmentSummary,
  createdAppointmentSummarySchema,
  type SlotHolding,
  slotHoldingSchema,
  type SpecialistDirectoryData,
  specialistDirectoryResponseSchema,
  type TimeSlot,
  timeSlotSchema,
} from './booking.schema';

export interface BookingApiErrorOptions {
  status: number;
  errorCode: string;
  message: string;
  fieldErrors?: Record<string, string>;
  retryAfterSeconds?: number;
}

/**
 * Typed browser error raised by Customer booking BFF client calls.
 */
export class BookingApiError extends Error {
  readonly status: number;
  readonly errorCode: string;
  readonly fieldErrors?: Record<string, string>;
  readonly retryAfterSeconds?: number;

  constructor(options: BookingApiErrorOptions) {
    super(options.message);
    this.name = 'BookingApiError';
    this.status = options.status;
    this.errorCode = options.errorCode;
    this.fieldErrors = options.fieldErrors;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

const directorySuccessSchema = z.object({
  success: z.literal(true),
  data: specialistDirectoryResponseSchema,
});

const slotsSuccessSchema = z.object({
  success: z.literal(true),
  data: z.array(timeSlotSchema),
});

const holdSuccessSchema = z.object({
  success: z.literal(true),
  data: slotHoldingSchema,
});

const releaseSuccessSchema = z.object({
  success: z.literal(true),
  data: z.object({ released: z.boolean() }),
});

const createAppointmentSuccessSchema = z.object({
  success: z.literal(true),
  data: z.object({
    appointment: createdAppointmentSummarySchema,
    session: customerSessionPublicSchema,
  }),
});

function parseRetryAfterHeader(header: string | null): number | undefined {
  if (!header) {
    return undefined;
  }
  const trimmed = header.trim();
  return /^\d+$/.test(trimmed) ? Number(trimmed) : undefined;
}

async function parseJsonOrThrow(response: Response, fallbackMessage: string): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new BookingApiError({
      status: response.status >= 400 ? response.status : 502,
      errorCode: 'SYS_001',
      message: fallbackMessage,
    });
  }
}

function buildErrorFromPayload(
  response: Response,
  payload: unknown,
  fallbackMessage: string
): BookingApiError {
  const parsed = bookingErrorEnvelopeSchema.safeParse(payload);
  const headerRetryAfter = parseRetryAfterHeader(response.headers.get('Retry-After'));

  if (!parsed.success) {
    return new BookingApiError({
      status: response.status,
      errorCode: 'SYS_001',
      message: fallbackMessage,
      retryAfterSeconds: headerRetryAfter,
    });
  }

  return new BookingApiError({
    status: response.status,
    errorCode: parsed.data.errorCode ?? 'SYS_001',
    message: parsed.data.message ?? fallbackMessage,
    fieldErrors: parsed.data.data,
    retryAfterSeconds: parsed.data.retryAfterSeconds ?? headerRetryAfter,
  });
}

export interface FetchSpecialistDirectoryOptions {
  fromDate?: string;
}

/**
 * Loads the Service Point directory and Tenant calendar policy for one Service.
 */
export async function fetchSpecialistDirectory(
  tenantSlug: string,
  serviceId: string,
  options: FetchSpecialistDirectoryOptions = {}
): Promise<SpecialistDirectoryData> {
  const params = new URLSearchParams({ serviceId });
  if (options.fromDate) {
    params.set('fromDate', options.fromDate);
  }

  let response: Response;
  try {
    response = await fetch(
      `/api/public/${encodeURIComponent(tenantSlug)}/specialists?${params.toString()}`,
      {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      }
    );
  } catch {
    throw new BookingApiError({
      status: 503,
      errorCode: 'SYS_001',
      message: 'Không thể kết nối đến danh sách điểm phục vụ. Vui lòng thử lại.',
    });
  }

  const body = await parseJsonOrThrow(
    response,
    'Không thể tải danh sách điểm phục vụ. Vui lòng thử lại sau.'
  );

  if (!response.ok) {
    throw buildErrorFromPayload(
      response,
      body,
      'Không thể tải danh sách điểm phục vụ. Vui lòng thử lại sau.'
    );
  }

  const parsed = directorySuccessSchema.safeParse(body);
  if (!parsed.success) {
    throw new BookingApiError({
      status: 502,
      errorCode: 'SYS_001',
      message: 'Dữ liệu điểm phục vụ không hợp lệ. Vui lòng thử lại sau.',
    });
  }

  return parsed.data.data;
}

/**
 * Loads available Time Slots for a Service and `YYYY-MM-DD` date.
 */
export async function fetchAvailableSlots(
  tenantSlug: string,
  serviceId: string,
  appointmentDate: string
): Promise<TimeSlot[]> {
  const params = new URLSearchParams({ serviceId, appointmentDate });
  let response: Response;
  try {
    response = await fetch(
      `/api/public/${encodeURIComponent(tenantSlug)}/slots?${params.toString()}`,
      {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      }
    );
  } catch {
    throw new BookingApiError({
      status: 503,
      errorCode: 'SYS_001',
      message: 'Không thể kết nối để tải khung giờ. Vui lòng thử lại sau.',
    });
  }

  const body = await parseJsonOrThrow(
    response,
    'Không thể tải danh sách khung giờ. Vui lòng thử lại sau.'
  );

  if (!response.ok) {
    throw buildErrorFromPayload(
      response,
      body,
      'Không thể tải danh sách khung giờ. Vui lòng thử lại sau.'
    );
  }

  const parsed = slotsSuccessSchema.safeParse(body);
  if (!parsed.success) {
    throw new BookingApiError({
      status: 502,
      errorCode: 'SYS_001',
      message: 'Dữ liệu khung giờ không hợp lệ. Vui lòng thử lại sau.',
    });
  }

  return parsed.data.data;
}

/**
 * Acquires a 10-minute pooled `Slot Holding` for the active authenticated contact.
 */
export async function holdBookingSlot(tenantSlug: string, slotId: string): Promise<SlotHolding> {
  let response: Response;
  try {
    response = await fetch(
      `/api/public/${encodeURIComponent(tenantSlug)}/slots/${encodeURIComponent(slotId)}/hold`,
      {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({}),
      }
    );
  } catch {
    throw new BookingApiError({
      status: 503,
      errorCode: 'SYS_001',
      message: 'Không thể kết nối để giữ chỗ khung giờ. Vui lòng thử lại.',
    });
  }

  const body = await parseJsonOrThrow(response, 'Không thể giữ chỗ khung giờ. Vui lòng thử lại.');
  if (!response.ok) {
    throw buildErrorFromPayload(response, body, 'Không thể giữ chỗ khung giờ. Vui lòng thử lại.');
  }

  const parsed = holdSuccessSchema.safeParse(body);
  if (!parsed.success) {
    throw new BookingApiError({
      status: 502,
      errorCode: 'SYS_001',
      message: 'Phản hồi giữ chỗ không hợp lệ. Vui lòng thử lại.',
    });
  }

  return parsed.data.data;
}

/**
 * Releases an active `Slot Holding` back to available capacity.
 */
export async function releaseBookingSlot(
  tenantSlug: string,
  slotId: string,
  holdingToken: string
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(
      `/api/public/${encodeURIComponent(tenantSlug)}/slots/${encodeURIComponent(slotId)}/release`,
      {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ holdingToken }),
      }
    );
  } catch {
    throw new BookingApiError({
      status: 503,
      errorCode: 'SYS_001',
      message: 'Không thể hủy giữ chỗ lúc này. Vui lòng thử lại.',
    });
  }

  const body = await parseJsonOrThrow(response, 'Không thể hủy giữ chỗ lúc này.');
  if (!response.ok) {
    throw buildErrorFromPayload(response, body, 'Không thể hủy giữ chỗ lúc này.');
  }

  const parsed = releaseSuccessSchema.safeParse(body);
  if (!parsed.success) {
    throw new BookingApiError({
      status: 502,
      errorCode: 'SYS_001',
      message: 'Phản hồi hủy giữ chỗ không hợp lệ.',
    });
  }
}

export interface CreateBookingAppointmentResult {
  appointment: CreatedAppointmentSummary;
  session: CustomerSessionPublic;
}

/**
 * Submits Step 3 contact details and confirms the held Appointment.
 */
export async function createBookingAppointment(
  tenantSlug: string,
  payload: CreateAppointmentRequestPayload
): Promise<CreateBookingAppointmentResult> {
  let response: Response;
  try {
    response = await fetch(`/api/public/${encodeURIComponent(tenantSlug)}/appointments`, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new BookingApiError({
      status: 503,
      errorCode: 'SYS_001',
      message: 'Không thể kết nối để xác nhận đặt hẹn. Vui lòng thử lại.',
    });
  }

  const body = await parseJsonOrThrow(
    response,
    'Không thể xác nhận đặt hẹn lúc này. Vui lòng thử lại.'
  );
  if (!response.ok) {
    throw buildErrorFromPayload(
      response,
      body,
      'Không thể xác nhận đặt hẹn lúc này. Vui lòng thử lại.'
    );
  }

  const parsed = createAppointmentSuccessSchema.safeParse(body);
  if (!parsed.success) {
    throw new BookingApiError({
      status: 502,
      errorCode: 'SYS_001',
      message: 'Phản hồi tạo lịch hẹn không hợp lệ. Vui lòng thử lại.',
    });
  }

  return parsed.data.data;
}
