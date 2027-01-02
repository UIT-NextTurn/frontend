import { z } from 'zod';

import { timeSlotSchema, type TimeSlot } from '@/features/booking/booking.schema';
import { DEFAULT_TENANT_TIMEZONE } from '@/lib/bff/server-clock';

import {
  receptionPointSchema,
  receptionQrSchema,
  type CounterReceptionPoint,
  type CounterReceptionQr,
} from './counter-intake.schema';
import { requestCounterJson } from './counter-request';
import type {
  ImmediateIntakeAppointmentRequest,
  ReassignAppointmentProviderRequest,
} from './counter-transition.schema';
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
const DEFAULT_APPOINTMENT_REASSIGNMENT_ERROR =
  'Không thể chuyển Điểm phục vụ cho lịch hẹn. Vui lòng thử lại.';
const DEFAULT_IMMEDIATE_INTAKE_ERROR =
  'Không thể tiếp nhận ngay khách đặt lịch vào phục vụ. Vui lòng thử lại.';
const DEFAULT_SLOTS_ERROR = 'Không thể tải khung giờ trống. Vui lòng thử lại.';

const INVALID_POINTS_ERROR = 'Dữ liệu Điểm tiếp đón trả về không hợp lệ. Vui lòng thử lại.';
const INVALID_QR_ERROR = 'Dữ liệu mã QR trả về không hợp lệ. Vui lòng thử lại.';
const INVALID_TICKET_ERROR =
  'Không thể đọc thông tin phiếu thứ tự sau khi phát hành. Vui lòng thử lại.';
const INVALID_APPOINTMENTS_ERROR = 'Dữ liệu lịch hẹn trả về không hợp lệ. Vui lòng thử lại.';
const INVALID_SLOTS_ERROR = 'Dữ liệu khung giờ trống trả về không hợp lệ. Vui lòng thử lại.';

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
  tenantTimeZone: z.string().trim().min(1).default(DEFAULT_TENANT_TIMEZONE),
});

export interface CounterAppointmentsResult {
  appointments: CounterAppointment[];
  tenantTimeZone: string;
}

const appointmentEnvelopeSchema = z.object({
  success: z.literal(true),
  data: counterAppointmentSchema,
});

const slotsEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.array(timeSlotSchema),
});

/**
 * Fetches the Tenant's Reception Points through `GET /api/counter/reception-points`.
 */
export async function fetchCounterReceptionPoints(
  signal?: AbortSignal
): Promise<CounterReceptionPoint[]> {
  const payload = await requestCounterJson(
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
  const payload = await requestCounterJson(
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
  clientTimestamp?: string;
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
  const clientTimestamp = input.clientTimestamp?.trim();
  if (appointmentId) {
    body.appointmentId = appointmentId;
  }
  if (qrToken) {
    body.qrToken = qrToken;
  }
  if (clientTimestamp) {
    body.clientTimestamp = clientTimestamp;
  }

  const payload = await requestCounterJson(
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

  const payload = await requestCounterJson(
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
 * Fetches all facility Appointments and the Tenant operational `tenantTimeZone`
 * through `GET /api/counter/appointments`.
 */
export async function fetchCounterAppointments(
  signal?: AbortSignal
): Promise<CounterAppointmentsResult> {
  const payload = await requestCounterJson(
    '/api/counter/appointments',
    signal,
    DEFAULT_APPOINTMENTS_ERROR
  );
  const parsed = appointmentsEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(INVALID_APPOINTMENTS_ERROR);
  }
  return {
    appointments: parsed.data.data,
    tenantTimeZone: parsed.data.tenantTimeZone,
  };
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

  const payload = await requestCounterJson(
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

  const payload = await requestCounterJson(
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
  const payload = await requestCounterJson(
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

/**
 * Consensually reassigns a `CONFIRMED` Appointment's Service Point before
 * check-in through `PATCH /api/counter/appointments/{id}/provider`, forwarding
 * the optional operational reason upstream for the audit trail.
 */
export async function reassignAppointmentServicePoint(
  appointmentId: string,
  input: ReassignAppointmentProviderRequest
): Promise<CounterAppointment> {
  const payload = await requestCounterJson(
    `/api/counter/appointments/${encodeURIComponent(appointmentId.trim())}/provider`,
    undefined,
    DEFAULT_APPOINTMENT_REASSIGNMENT_ERROR,
    { method: 'PATCH', body: input }
  );
  const parsed = appointmentEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(INVALID_APPOINTMENTS_ERROR);
  }
  return parsed.data.data;
}

/**
 * Atomically checks in an arriving Booking Customer and admits them straight
 * into `SERVING` through `POST /api/counter/intake/immediate-intake`, keeping
 * the Appointment-to-Queue Ticket linkage.
 */
export async function immediateIntakeAppointment(
  input: ImmediateIntakeAppointmentRequest
): Promise<CounterTicket> {
  const payload = await requestCounterJson(
    '/api/counter/intake/immediate-intake',
    undefined,
    DEFAULT_IMMEDIATE_INTAKE_ERROR,
    { method: 'POST', body: input }
  );
  const parsed = ticketEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(INVALID_TICKET_ERROR);
  }
  return parsed.data.data;
}
