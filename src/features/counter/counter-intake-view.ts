import { isRecord } from '@/lib/sse/projection';

import type { CounterAppointment, CounterAppointmentStatus } from './counter-snapshot.schema';
import {
  COUNTER_APPOINTMENT_STATUSES,
  COUNTER_WALK_IN_PHONE_PATTERN,
  COUNTER_WALK_IN_PLACEHOLDER_PHONE,
  type CounterAppointmentStatusFilter,
  type CounterReceptionPoint,
} from './counter-intake.schema';

export interface CounterIntakeErrorInfo {
  status?: number;
  errorCode?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
  meta?: Record<string, unknown>;
}

function readStringMap(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const result: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'string') {
      result[key] = entry;
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

/**
 * Reads structured Counter intake / Appointment lookup error fields from a
 * thrown error object without depending on a specific error class instance.
 */
export function readCounterIntakeError(error: unknown): CounterIntakeErrorInfo | null {
  if (!isRecord(error)) {
    return null;
  }
  const status = typeof error.status === 'number' ? error.status : undefined;
  const errorCode = typeof error.errorCode === 'string' ? error.errorCode : undefined;
  const message = typeof error.message === 'string' ? error.message : undefined;
  const fieldErrors = readStringMap(error.fieldErrors);
  const meta = isRecord(error.meta) ? error.meta : undefined;
  if (!status && !errorCode && !message) {
    return null;
  }
  return {
    ...(status !== undefined ? { status } : {}),
    ...(errorCode !== undefined ? { errorCode } : {}),
    ...(message !== undefined ? { message } : {}),
    ...(fieldErrors ? { fieldErrors } : {}),
    ...(meta ? { meta } : {}),
  };
}

/**
 * Reads a trimmed string field from an error `meta` record, returning null when
 * absent or non-string.
 */
export function readIntakeErrorMetaString(
  meta: Record<string, unknown> | undefined,
  key: string
): string | null {
  if (!meta) {
    return null;
  }
  const value = meta[key];
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Returns only ACTIVE Reception Points for Counter Staff intake selection.
 */
export function selectActiveReceptionPoints(
  points: CounterReceptionPoint[]
): CounterReceptionPoint[] {
  return points.filter((point) => point.status === 'ACTIVE');
}

/**
 * Resolves a remembered Reception Point id against the refreshed list; returns
 * null when the point no longer exists or is INACTIVE.
 */
export function resolveActiveReceptionPoint(
  rememberedId: string | null,
  points: CounterReceptionPoint[]
): CounterReceptionPoint | null {
  if (!rememberedId) {
    return null;
  }
  return points.find((point) => point.id === rememberedId && point.status === 'ACTIVE') ?? null;
}

/**
 * Returns the strict 10-digit phone validation message, or null when valid.
 * Blocks phone-less intake and the `0000000000` placeholder (ISS-010 §C7).
 */
export function validateCounterWalkInPhone(rawPhone: string): string | null {
  const cleaned = rawPhone.trim();
  if (!COUNTER_WALK_IN_PHONE_PATTERN.test(cleaned)) {
    return 'Vui lòng nhập số điện thoại gồm đúng 10 chữ số.';
  }
  if (cleaned === COUNTER_WALK_IN_PLACEHOLDER_PHONE) {
    return 'Vui lòng nhập số điện thoại thật gồm 10 chữ số (không dùng số giữ chỗ).';
  }
  return null;
}

/**
 * Determines whether a scanned Appointment input looks like a signed QR token
 * rather than an Appointment code/UUID.
 */
export function isLikelyAppointmentQrToken(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.includes('.') || trimmed.length > 48;
}

export interface DeskAppointmentAttemptReference {
  appointmentId?: string;
  qrToken?: string;
}

/**
 * Resolves the Walk-in handoff Service for a late `TICKET_013` check-in:
 * prefer the backend error `meta.serviceId`, then fall back to the matching
 * loaded Appointment by id or Appointment code.
 */
export function resolveLateCheckInServiceId(
  metaServiceId: string | null,
  attempt: DeskAppointmentAttemptReference | null | undefined,
  appointments: CounterAppointment[]
): string | null {
  const fromMeta = metaServiceId?.trim();
  if (fromMeta) {
    return fromMeta;
  }
  const reference = attempt?.appointmentId?.trim();
  if (!reference) {
    return null;
  }
  const matched = appointments.find(
    (appointment) =>
      appointment.id === reference || appointment.appointmentCode?.trim() === reference
  );
  const serviceId = matched?.serviceId?.trim();
  return serviceId && serviceId.length > 0 ? serviceId : null;
}

export interface DeskAppointmentPayload {
  appointmentId?: string;
  qrToken?: string;
}

/**
 * Builds the desk Appointment check-in payload from the clerk's code or QR
 * input, omitting the other OpenAPI alternative field.
 */
export function buildDeskAppointmentPayload(value: string): DeskAppointmentPayload {
  const trimmed = value.trim();
  return isLikelyAppointmentQrToken(trimmed) ? { qrToken: trimmed } : { appointmentId: trimmed };
}

/**
 * Resolves the effective Walk-in Service id: a Reception Point-scoped Service
 * always wins, otherwise the explicit Service picker selection is used.
 */
export function resolveWalkInServiceId(
  point: CounterReceptionPoint | null,
  selectedServiceId: string | null
): string | null {
  const scoped = point?.serviceId?.trim() ?? '';
  if (scoped.length > 0) {
    return scoped;
  }
  const selected = selectedServiceId?.trim() ?? '';
  return selected.length > 0 ? selected : null;
}

/**
 * Filters today's facility Appointments by `workDate`.
 */
export function filterTodayCounterAppointments(
  appointments: CounterAppointment[],
  workDate: string
): CounterAppointment[] {
  const today = workDate.trim();
  return appointments.filter((appointment) => appointment.workDate?.trim() === today);
}

export interface CounterAppointmentFilterInput {
  query: string | null | undefined;
  status: string | null | undefined;
}

/**
 * Normalizes the URL `status` filter into a known Appointment status or `ALL`.
 */
export function normalizeAppointmentStatusFilter(
  raw: string | null | undefined
): CounterAppointmentStatusFilter {
  const trimmed = raw?.trim() ?? '';
  if (trimmed === 'ALL') {
    return 'ALL';
  }
  return (COUNTER_APPOINTMENT_STATUSES as readonly string[]).includes(trimmed)
    ? (trimmed as CounterAppointmentStatus)
    : 'ALL';
}

/**
 * Filters today's Appointments by free-text query (code, customer name, phone,
 * Service name) and status.
 */
export function filterCounterAppointments(
  appointments: CounterAppointment[],
  input: CounterAppointmentFilterInput
): CounterAppointment[] {
  const query = input.query?.trim().toLowerCase() ?? '';
  const status = normalizeAppointmentStatusFilter(input.status);
  return appointments.filter((appointment) => {
    if (status !== 'ALL' && appointment.status !== status) {
      return false;
    }
    if (!query) {
      return true;
    }
    const haystack = [
      appointment.appointmentCode,
      appointment.customerName ?? '',
      appointment.customerPhone ?? '',
      appointment.serviceName ?? '',
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });
}

/**
 * Explains why a one-click check-in action is unavailable for an Appointment
 * under the selected Reception Point; returns null when eligible.
 */
export function resolveAppointmentCheckInBlockReason(
  appointment: CounterAppointment,
  point: CounterReceptionPoint | null
): string | null {
  if (!point) {
    return 'Chọn Điểm tiếp đón trước khi check-in.';
  }
  if (appointment.status !== 'CONFIRMED') {
    return 'Chỉ lịch hẹn đã xác nhận mới có thể check-in.';
  }
  const scopedServiceId = point.serviceId?.trim();
  if (scopedServiceId && appointment.serviceId?.trim() !== scopedServiceId) {
    return 'Lịch hẹn không thuộc dịch vụ gắn với Điểm tiếp đón.';
  }
  return null;
}

/**
 * Returns whether a one-click check-in action is eligible for an Appointment
 * under the selected Reception Point. A Service-scoped Reception Point only
 * admits Appointments for its scoped Service.
 */
export function isAppointmentEligibleForReceptionPoint(
  appointment: CounterAppointment,
  point: CounterReceptionPoint | null
): boolean {
  return resolveAppointmentCheckInBlockReason(appointment, point) === null;
}

/**
 * Builds the filtered Ticket recovery link for `TICKET_015` duplicates.
 */
export function buildTicketRecoveryHref(
  tenantSlug: string,
  input: { customerPhone?: string | null; serviceId?: string | null }
): string {
  const search = new URLSearchParams();
  const phone = input.customerPhone?.trim();
  const serviceId = input.serviceId?.trim();
  if (phone) {
    search.set('customerPhone', phone);
  }
  if (serviceId) {
    search.set('serviceId', serviceId);
  }
  const query = search.toString();
  const base = `/${encodeURIComponent(tenantSlug)}/tickets/recover`;
  return query ? `${base}?${query}` : base;
}
