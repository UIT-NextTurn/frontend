import { z } from 'zod';

import { timeSlotSchema, type TimeSlot } from '@/features/booking/booking.schema';

import { CounterApiError } from './counter-api';
import {
  receptionPointSchema,
  receptionQrSchema,
  type CounterReceptionPoint,
  type CounterReceptionQr,
} from './counter-intake.schema';
import {
  counterAppointmentSchema,
  counterTicketSchema,
  type CounterAppointment,
  type CounterTicket,
} from './counter-snapshot.schema';

const DEFAULT_POINTS_ERROR = 'Không thể tải danh sách Điểm tiếp đón. Vui lòng thử lại.';
const DEFAULT_QR_ERROR = 'Không thể tải mã QR của Điểm tiếp đón. Vui lòng thử lại.';
const DEFAULT_APPOINTMENT_CHECKIN_ERROR =
  'Không thể thực hiện check-in lịch hẹn. Vui lòng thử lại.';
const DEFAULT_WALKIN_ERROR = 'Không thể phát hành phiếu vãng lai. Vui lòng thử lại.';
const DEFAULT_APPOINTMENTS_ERROR = 'Không thể tải danh sách lịch hẹn. Vui lòng thử lại.';
const DEFAULT_CANCEL_ERROR = 'Không thể hủy lịch hẹn. Vui lòng thử lại.';
const DEFAULT_RESCHEDULE_ERROR = 'Không thể đổi khung giờ lịch hẹn. Vui lòng thử lại.';
const DEFAULT_SLOTS_ERROR = 'Không thể tải khung giờ trống. Vui lòng thử lại.';
const NETWORK_ERROR = 'Không thể kết nối đến máy chủ. Vui lòng thử lại.';

const INVALID_POINTS_ERROR = 'Dữ liệu Điểm tiếp đón trả về không hợp lệ. Vui lòng thử lại.';
const INVALID_QR_ERROR = 'Dữ liệu mã QR trả về không hợp lệ. Vui lòng thử lại.';
const INVALID_TICKET_ERROR =
  'Không thể đọc thông tin phiếu thứ tự sau khi phát hành. Vui lòng thử lại.';
const INVALID_APPOINTMENTS_ERROR = 'Dữ liệu lịch hẹn trả về không hợp lệ. Vui lòng thử lại.';
const INVALID_SLOTS_ERROR = 'Dữ liệu khung giờ trống trả về không hợp lệ. Vui lòng thử lại.';

const errorEnvelopeSchema = z.object({
  errorCode: z.string().optional(),
  message: z.string().optional(),
  data: z.unknown().optional(),
  meta: z.unknown().optional(),
});

const fieldErrorMapSchema = z.record(z.string(), z.string());

const pointsEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.array(receptionPointSchema),
});

const qrEnvelopeSchema = z.object({
  success: z.literal(true),
  data: receptionQrSchema,
});

const ticketEnvelopeSchema = z.object({
  success: z.literal(true),
  data: counterTicketSchema,
});

const appointmentsEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.array(counterAppointmentSchema),
});

const appointmentEnvelopeSchema = z.object({
  success: z.literal(true),
  data: counterAppointmentSchema,
});

const slotsEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.array(timeSlotSchema),
});

interface RequestJsonOptions {
  method?: 'GET' | 'POST' | 'PUT';
  body?: unknown;
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function requestCounterIntakeJson(
  url: string,
  signal: AbortSignal | undefined,
  fallbackMessage: string,
  options: RequestJsonOptions = {}
): Promise<unknown> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  const init: RequestInit = {
    method,
    cache: 'no-store',
    credentials: 'same-origin',
    headers,
    signal,
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    throw new Error(NETWORK_ERROR);
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const parsedError = errorEnvelopeSchema.safeParse(payload);
    const message =
      parsedError.success && parsedError.data.message?.trim()
        ? parsedError.data.message
        : fallbackMessage;
    const parsedFieldErrors =
      parsedError.success && parsedError.data.data !== undefined
        ? fieldErrorMapSchema.safeParse(parsedError.data.data)
        : null;
    const parsedMeta =
      parsedError.success && isRecord(parsedError.data.meta) ? parsedError.data.meta : undefined;

    throw new CounterApiError(message, response.status, {
      errorCode: parsedError.success ? parsedError.data.errorCode : undefined,
      fieldErrors: parsedFieldErrors?.success ? parsedFieldErrors.data : undefined,
      ...(parsedMeta ? { meta: parsedMeta } : {}),
    });
  }

  return payload;
}

/**
 * Fetches the Tenant's Reception Points through `GET /api/counter/reception-points`.
 */
export async function fetchCounterReceptionPoints(
  signal?: AbortSignal
): Promise<CounterReceptionPoint[]> {
  const payload = await requestCounterIntakeJson(
    '/api/counter/reception-points',
    signal,
    DEFAULT_POINTS_ERROR
  );
  const parsed = pointsEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(INVALID_POINTS_ERROR);
  }
  return parsed.data.data;
}

/**
 * Fetches the current rotating QR payload for one Reception Point through
 * `GET /api/counter/reception-points/{id}/qr`. Reusable by Wave 6 `/<tenantSlug>/counter/qr`.
 */
export async function fetchCounterReceptionQr(
  receptionPointId: string,
  signal?: AbortSignal
): Promise<CounterReceptionQr> {
  const payload = await requestCounterIntakeJson(
    `/api/counter/reception-points/${encodeURIComponent(receptionPointId.trim())}/qr`,
    signal,
    DEFAULT_QR_ERROR
  );
  const parsed = qrEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(INVALID_QR_ERROR);
  }
  return parsed.data.data;
}

export interface DeskAppointmentCheckInInput {
  receptionPointId: string;
  appointmentId?: string;
  qrToken?: string;
}

/**
 * Submits desk Appointment check-in under the selected Reception Point through
 * `POST /api/counter/intake/appointment`.
 */
export async function checkInDeskAppointment(
  input: DeskAppointmentCheckInInput
): Promise<CounterTicket> {
  const body: Record<string, string> = {
    receptionPointId: input.receptionPointId.trim(),
  };
  const appointmentId = input.appointmentId?.trim();
  const qrToken = input.qrToken?.trim();
  if (appointmentId) {
    body.appointmentId = appointmentId;
  }
  if (qrToken) {
    body.qrToken = qrToken;
  }

  const payload = await requestCounterIntakeJson(
    '/api/counter/intake/appointment',
    undefined,
    DEFAULT_APPOINTMENT_CHECKIN_ERROR,
    { method: 'POST', body }
  );
  const parsed = ticketEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(INVALID_TICKET_ERROR);
  }
  return parsed.data.data;
}

export interface DeskWalkInIssueInput {
  receptionPointId: string;
  serviceId?: string;
  customerPhone: string;
  customerName?: string;
}

/**
 * Submits desk Walk-in Queue Ticket issuance under the selected Reception Point
 * through `POST /api/counter/intake/walk-in`.
 */
export async function issueDeskWalkIn(input: DeskWalkInIssueInput): Promise<CounterTicket> {
  const body: Record<string, string> = {
    receptionPointId: input.receptionPointId.trim(),
    customerPhone: input.customerPhone.trim(),
  };
  const serviceId = input.serviceId?.trim();
  const customerName = input.customerName?.trim();
  if (serviceId) {
    body.serviceId = serviceId;
  }
  if (customerName) {
    body.customerName = customerName;
  }

  const payload = await requestCounterIntakeJson(
    '/api/counter/intake/walk-in',
    undefined,
    DEFAULT_WALKIN_ERROR,
    { method: 'POST', body }
  );
  const parsed = ticketEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(INVALID_TICKET_ERROR);
  }
  return parsed.data.data;
}

/**
 * Fetches all facility Appointments through `GET /api/counter/appointments`.
 */
export async function fetchCounterAppointments(
  signal?: AbortSignal
): Promise<CounterAppointment[]> {
  const payload = await requestCounterIntakeJson(
    '/api/counter/appointments',
    signal,
    DEFAULT_APPOINTMENTS_ERROR
  );
  const parsed = appointmentsEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(INVALID_APPOINTMENTS_ERROR);
  }
  return parsed.data.data;
}

export interface CounterAppointmentCancelInput {
  cancellationReason?: string;
  customerPhone?: string;
}

/**
 * Cancels an Appointment with staff privileges through
 * `POST /api/counter/appointments/{id}/cancel`.
 */
export async function cancelCounterAppointment(
  appointmentId: string,
  input: CounterAppointmentCancelInput
): Promise<CounterAppointment> {
  const body: Record<string, string> = {};
  const reason = input.cancellationReason?.trim();
  const phone = input.customerPhone?.trim();
  if (reason) {
    body.cancellationReason = reason;
  }
  if (phone) {
    body.customerPhone = phone;
  }

  const payload = await requestCounterIntakeJson(
    `/api/counter/appointments/${encodeURIComponent(appointmentId.trim())}/cancel`,
    undefined,
    DEFAULT_CANCEL_ERROR,
    { method: 'POST', body }
  );
  const parsed = appointmentEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(INVALID_APPOINTMENTS_ERROR);
  }
  return parsed.data.data;
}

export interface CounterAppointmentRescheduleInput {
  newSlotId: string;
  holdingToken?: string;
  customerPhone?: string;
}

/**
 * Reschedules an Appointment with staff privileges through
 * `PUT /api/counter/appointments/{id}/reschedule`.
 */
export async function rescheduleCounterAppointment(
  appointmentId: string,
  input: CounterAppointmentRescheduleInput
): Promise<CounterAppointment> {
  const body: Record<string, string> = {
    newSlotId: input.newSlotId.trim(),
  };
  const holdingToken = input.holdingToken?.trim();
  const phone = input.customerPhone?.trim();
  if (holdingToken) {
    body.holdingToken = holdingToken;
  }
  if (phone) {
    body.customerPhone = phone;
  }

  const payload = await requestCounterIntakeJson(
    `/api/counter/appointments/${encodeURIComponent(appointmentId.trim())}/reschedule`,
    undefined,
    DEFAULT_RESCHEDULE_ERROR,
    { method: 'PUT', body }
  );
  const parsed = appointmentEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(INVALID_APPOINTMENTS_ERROR);
  }
  return parsed.data.data;
}

/**
 * Fetches available Time Slots for rescheduling an Appointment through the
 * public slot availability BFF (no customer auth required).
 */
export async function fetchCounterRescheduleSlots(
  tenantSlug: string,
  serviceId: string,
  workDate: string,
  signal?: AbortSignal
): Promise<TimeSlot[]> {
  const search = new URLSearchParams({
    serviceId: serviceId.trim(),
    appointmentDate: workDate.trim(),
  });
  const payload = await requestCounterIntakeJson(
    `/api/public/${encodeURIComponent(tenantSlug)}/slots?${search.toString()}`,
    signal,
    DEFAULT_SLOTS_ERROR
  );
  const parsed = slotsEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(INVALID_SLOTS_ERROR);
  }
  return parsed.data.data;
}
