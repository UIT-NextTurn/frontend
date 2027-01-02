import { isRecord } from '@/lib/sse/projection';

import type { CounterReservationEvaluation } from './counter-appointment-reservation';
import { APPOINTED_SP_STATUS_LABELS, IMMEDIATE_INTAKE_COPY } from './counter-intake-copy';
import type {
  CounterAppointment,
  CounterAppointmentStatus,
  CounterServicePointLoad,
} from './counter-snapshot.schema';
import {
  buildServicePointDockItems,
  type ServicePointDockItem,
} from './counter-service-point-dispatch';
import {
  COUNTER_APPOINTMENT_STATUSES,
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

export type AppointedServicePointAvailabilityState =
  'none' | 'available' | 'reserved' | 'committed' | 'busy' | 'unavailable' | 'missing' | 'unknown';

export interface AppointedServicePointAvailability {
  state: AppointedServicePointAvailabilityState;
  providerId: string | null;
  providerName: string | null;
  label: string;
  detail: string | null;
  isAvailable: boolean;
  needsReassignment: boolean;
  reservationSlotLabel: string | null;
}

const CONCURRENCY_CONFLICT_ERROR_CODES = new Set([
  'QUEUE_009',
  'QUEUE_010',
  'QUEUE_012',
  'QUEUE_013',
  'QUEUE_014',
]);

/**
 * Evaluates live availability of an Appointment's `requestedProviderId` using
 * the shared board Service Point load list and reservation evaluation. An
 * Appointment's own reservation lock does not mark its appointed Service Point
 * as blocked for itself.
 */
export function resolveAppointedServicePointAvailability(
  appointment: CounterAppointment,
  servicePoints: CounterServicePointLoad[],
  evaluation: CounterReservationEvaluation,
  snapshotLoaded: boolean
): AppointedServicePointAvailability {
  const providerId = appointment.requestedProviderId?.trim() || null;
  if (!providerId) {
    return {
      state: 'none',
      providerId: null,
      providerName: null,
      label: APPOINTED_SP_STATUS_LABELS.none,
      detail: null,
      isAvailable: true,
      needsReassignment: false,
      reservationSlotLabel: null,
    };
  }

  const fallbackName =
    appointment.requestedProviderName?.trim() ||
    appointment.requestedProviderCode?.trim() ||
    providerId;

  if (!snapshotLoaded) {
    return {
      state: 'unknown',
      providerId,
      providerName: fallbackName,
      label: APPOINTED_SP_STATUS_LABELS.unknown,
      detail: null,
      isAvailable: false,
      needsReassignment: false,
      reservationSlotLabel: null,
    };
  }

  const servicePoint = servicePoints.find((candidate) => candidate.staffId?.trim() === providerId);
  if (!servicePoint) {
    return {
      state: 'missing',
      providerId,
      providerName: fallbackName,
      label: APPOINTED_SP_STATUS_LABELS.missing,
      detail: 'Không tìm thấy Điểm phục vụ đã đặt trong ca trực hiện tại.',
      isAvailable: false,
      needsReassignment: true,
      reservationSlotLabel: null,
    };
  }

  const providerName =
    servicePoint.fullName?.trim() ||
    appointment.requestedProviderName?.trim() ||
    servicePoint.staffCode?.trim() ||
    fallbackName;

  const commitment = evaluation.commitmentsByProviderId[providerId];
  if (commitment) {
    return {
      state: 'committed',
      providerId,
      providerName,
      label: APPOINTED_SP_STATUS_LABELS.committed,
      detail: 'Điểm phục vụ đang được giữ cho một lượt đặt lịch khác.',
      isAvailable: false,
      needsReassignment: true,
      reservationSlotLabel: null,
    };
  }

  const reservation = evaluation.reservationsByProviderId[providerId];
  if (reservation && reservation.appointmentId !== appointment.id) {
    return {
      state: 'reserved',
      providerId,
      providerName,
      label: APPOINTED_SP_STATUS_LABELS.reserved,
      detail: `Sắp có lịch hẹn khác lúc ${reservation.slotStartLabel}.`,
      isAvailable: false,
      needsReassignment: true,
      reservationSlotLabel: reservation.slotStartLabel,
    };
  }

  if ((servicePoint.busyServingCount ?? 0) > 0) {
    return {
      state: 'busy',
      providerId,
      providerName,
      label: APPOINTED_SP_STATUS_LABELS.busy,
      detail: `Đang phục vụ ${servicePoint.busyServingCount} lượt khách.`,
      isAvailable: false,
      needsReassignment: true,
      reservationSlotLabel: null,
    };
  }

  if (servicePoint.available !== true) {
    return {
      state: 'unavailable',
      providerId,
      providerName,
      label: APPOINTED_SP_STATUS_LABELS.unavailable,
      detail: 'Điểm phục vụ hiện không sẵn sàng tiếp nhận khách.',
      isAvailable: false,
      needsReassignment: true,
      reservationSlotLabel: null,
    };
  }

  return {
    state: 'available',
    providerId,
    providerName,
    label: APPOINTED_SP_STATUS_LABELS.available,
    detail: null,
    isAvailable: true,
    needsReassignment: false,
    reservationSlotLabel: null,
  };
}

/**
 * Returns effectively available Service Points eligible as Consensual Service
 * Point Reassignment targets, excluding the current appointed Service Point.
 */
export function listEligibleReassignmentServicePoints(
  servicePoints: CounterServicePointLoad[],
  evaluation: CounterReservationEvaluation,
  excludeProviderId: string | null
): ServicePointDockItem[] {
  const excluded = excludeProviderId?.trim() || null;
  return buildServicePointDockItems({
    servicePoints,
    evaluation,
    selectedProviderId: null,
    isOverrideLocked: false,
  }).filter((item) => item.available && item.providerId !== null && item.providerId !== excluded);
}

export interface ImmediateIntakeEligibility {
  eligible: boolean;
  reason: string | null;
  targetMode: 'appointed' | 'pool' | null;
}

/**
 * Determines whether a `CONFIRMED` Appointment can be atomically admitted into
 * `SERVING` via Immediate Intake under the current Reception Point and live
 * Service Point availability.
 */
export function canImmediateIntakeAppointment(
  appointment: CounterAppointment,
  availability: AppointedServicePointAvailability,
  eligiblePoolServicePoints: ServicePointDockItem[],
  selectedPoint: CounterReceptionPoint | null,
  snapshotLoaded = true
): ImmediateIntakeEligibility {
  const checkInBlock = resolveAppointmentCheckInBlockReason(appointment, selectedPoint);
  if (checkInBlock) {
    return { eligible: false, reason: checkInBlock, targetMode: null };
  }

  if (appointment.requestedProviderId?.trim()) {
    if (!snapshotLoaded || availability.state === 'unknown') {
      return {
        eligible: false,
        reason: IMMEDIATE_INTAKE_COPY.loadingReason,
        targetMode: null,
      };
    }
    if (availability.isAvailable) {
      return { eligible: true, reason: null, targetMode: 'appointed' };
    }
    return {
      eligible: false,
      reason: IMMEDIATE_INTAKE_COPY.appointedUnavailableReason,
      targetMode: null,
    };
  }

  if (!snapshotLoaded) {
    return {
      eligible: false,
      reason: IMMEDIATE_INTAKE_COPY.loadingReason,
      targetMode: null,
    };
  }

  if (eligiblePoolServicePoints.length > 0) {
    return { eligible: true, reason: null, targetMode: 'pool' };
  }
  return {
    eligible: false,
    reason: IMMEDIATE_INTAKE_COPY.unavailableReason,
    targetMode: null,
  };
}

/**
 * Matches a typed Appointment code or id against loaded facility Appointments
 * so the intake form can preview live appointed Service Point availability.
 */
export function findMatchingAppointmentByInput(
  rawInput: string,
  appointments: CounterAppointment[]
): CounterAppointment | null {
  const trimmed = rawInput.trim();
  if (!trimmed || isLikelyAppointmentQrToken(trimmed)) {
    return null;
  }
  const normalized = trimmed.toLowerCase();
  return (
    appointments.find(
      (appointment) =>
        appointment.id === trimmed ||
        appointment.appointmentCode.trim().toLowerCase() === normalized
    ) ?? null
  );
}

/**
 * Detects concurrent Service Point or ticket-version conflicts from
 * reassignment or Immediate Intake API responses so the UI can show a
 * localized banner and refresh the snapshot without wiping Counter Staff form
 * context. Domain 409s such as `QUEUE_006` are excluded so callers handle them
 * through their dedicated rule-error panels.
 */
export function isCounterConcurrencyConflict(info: CounterIntakeErrorInfo | null): boolean {
  if (!info) {
    return false;
  }
  return info.errorCode !== undefined && CONCURRENCY_CONFLICT_ERROR_CODES.has(info.errorCode);
}
