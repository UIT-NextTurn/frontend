import { toTenantWorkDate } from '@/lib/bff/server-clock';

import type { CounterAppointment, CounterService, CounterTicket } from './counter-snapshot.schema';

export const DEFAULT_SERVICE_STANDARD_DURATION_MINUTES = 15;
export const MIN_RESERVATION_LEAD_MINUTES = 15;
export const RESERVATION_GRACE_MINUTES = 10;

const MILLISECONDS_PER_MINUTE = 60_000;
const WORK_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const SLOT_TIME_PATTERN = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/;

const RELEASE_TICKET_STATUSES: ReadonlySet<CounterTicket['status']> = new Set([
  'CALLING',
  'SERVING',
  'COMPLETED',
  'NO_SHOW',
]);

export interface CounterReservationWindow {
  standardDurationMinutes: number;
  leadMinutes: number;
  windowStartMs: number;
  windowEndMs: number;
}

export interface CounterAppointmentReservationLock {
  appointmentId: string;
  providerId: string;
  slotStartMs: number;
  slotStartLabel: string;
  windowStartMs: number;
  windowEndMs: number;
}

export interface CounterAppointedCommitment {
  ticketId: string;
  providerId: string;
  status: 'CALLING' | 'SERVING';
}

export interface CounterReservationEvaluation {
  todayWorkDate: string;
  reservationsByProviderId: Record<string, CounterAppointmentReservationLock>;
  commitmentsByProviderId: Record<string, CounterAppointedCommitment>;
}

export interface CounterReservationEvaluationInput {
  appointments: CounterAppointment[];
  services: CounterService[];
  tickets: CounterTicket[];
  nowMs: number;
  todayWorkDate?: string;
}

/**
 * Parses an Appointment `workDate` (`YYYY-MM-DD`) and `slotStart` (`HH:mm[:ss]`)
 * as a UTC wall-clock instant, matching the backend timestamp convention.
 */
export function parseAppointmentSlotStartMs(
  workDate: string | null,
  slotStart: string | null
): number | null {
  if (!workDate || !slotStart) {
    return null;
  }

  const dateMatch = WORK_DATE_PATTERN.exec(workDate.trim());
  const timeMatch = SLOT_TIME_PATTERN.exec(slotStart.trim());
  if (!dateMatch || !timeMatch) {
    return null;
  }

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const second = timeMatch[3] ? Number(timeMatch[3]) : 0;

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return null;
  }

  const slotStartMs = Date.UTC(year, month - 1, day, hour, minute, second);
  const resolved = new Date(slotStartMs);
  const isSameWallClock =
    resolved.getUTCFullYear() === year &&
    resolved.getUTCMonth() === month - 1 &&
    resolved.getUTCDate() === day &&
    resolved.getUTCHours() === hour &&
    resolved.getUTCMinutes() === minute &&
    resolved.getUTCSeconds() === second;

  return isSameWallClock ? slotStartMs : null;
}

/**
 * Formats a UTC wall-clock reservation instant as `HH:mm` for the dock badge.
 */
export function formatReservationSlotLabel(slotStartMs: number): string {
  const value = new Date(slotStartMs);
  const hours = String(value.getUTCHours()).padStart(2, '0');
  const minutes = String(value.getUTCMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

/**
 * Resolves the Service's `standardDuration` in minutes, defaulting to `15`
 * when the Service is missing, null, zero, or negative.
 */
export function resolveStandardDurationMinutes(
  services: CounterService[] | ReadonlyMap<string, CounterService>,
  serviceId: string | null
): number {
  if (!serviceId) {
    return DEFAULT_SERVICE_STANDARD_DURATION_MINUTES;
  }
  const service = Array.isArray(services)
    ? services.find((candidate) => candidate.id === serviceId)
    : services.get(serviceId);
  const duration = service?.standardDuration;
  if (typeof duration === 'number' && duration > 0) {
    return duration;
  }
  return DEFAULT_SERVICE_STANDARD_DURATION_MINUTES;
}

/**
 * Computes the cross-Service capacity reservation window for an appointment
 * slot: `[slotStart - max(15m, T_standard + 1m), slotStart + 10m)`.
 */
export function computeReservationWindow(
  slotStartMs: number,
  standardDurationMinutes: number
): CounterReservationWindow {
  const leadMinutes = Math.max(MIN_RESERVATION_LEAD_MINUTES, standardDurationMinutes + 1);
  return {
    standardDurationMinutes,
    leadMinutes,
    windowStartMs: slotStartMs - leadMinutes * MILLISECONDS_PER_MINUTE,
    windowEndMs: slotStartMs + RESERVATION_GRACE_MINUTES * MILLISECONDS_PER_MINUTE,
  };
}

function isNewerReservationCandidate(
  candidate: CounterAppointmentReservationLock,
  existing: CounterAppointmentReservationLock | undefined
): boolean {
  if (!existing) {
    return true;
  }
  if (candidate.slotStartMs !== existing.slotStartMs) {
    return candidate.slotStartMs < existing.slotStartMs;
  }
  return candidate.appointmentId < existing.appointmentId;
}

/**
 * Evaluates today's cross-Service capacity reservations and appointed
 * Service Point commitments from the shared Counter snapshot.
 *
 * A `CONFIRMED` Appointment locks its `requestedProviderId` during
 * `[slotStart - max(15m, T_standard + 1m), slotStart + 10m)` until a linked
 * Queue Ticket enters `CALLING`, `SERVING`, `COMPLETED`, or `NO_SHOW`.
 * Appointed Queue Tickets in `CALLING` or `SERVING` keep their Service Point
 * committed until `COMPLETED` or `NO_SHOW`.
 */
export function evaluateCounterReservations(
  input: CounterReservationEvaluationInput
): CounterReservationEvaluation {
  const todayWorkDate = input.todayWorkDate ?? toTenantWorkDate(input.nowMs);
  const servicesById = new Map<string, CounterService>();
  for (const service of input.services) {
    if (!servicesById.has(service.id)) {
      servicesById.set(service.id, service);
    }
  }

  const ticketsByAppointmentId = new Map<string, CounterTicket[]>();
  const ticketsByAppointmentCode = new Map<string, CounterTicket[]>();
  for (const ticket of input.tickets) {
    if (ticket.appointmentId) {
      const linked = ticketsByAppointmentId.get(ticket.appointmentId);
      if (linked) {
        linked.push(ticket);
      } else {
        ticketsByAppointmentId.set(ticket.appointmentId, [ticket]);
      }
    }
    if (ticket.appointmentCode) {
      const linked = ticketsByAppointmentCode.get(ticket.appointmentCode);
      if (linked) {
        linked.push(ticket);
      } else {
        ticketsByAppointmentCode.set(ticket.appointmentCode, [ticket]);
      }
    }
  }

  const reservationsByProviderId: Record<string, CounterAppointmentReservationLock> = {};

  for (const appointment of input.appointments) {
    if (appointment.status !== 'CONFIRMED') {
      continue;
    }
    if (appointment.workDate?.trim() !== todayWorkDate) {
      continue;
    }
    const providerId = appointment.requestedProviderId?.trim();
    if (!providerId) {
      continue;
    }
    const slotStartMs = parseAppointmentSlotStartMs(appointment.workDate, appointment.slotStart);
    if (slotStartMs === null) {
      continue;
    }

    const standardDurationMinutes = resolveStandardDurationMinutes(
      servicesById,
      appointment.serviceId
    );
    const reservationWindow = computeReservationWindow(slotStartMs, standardDurationMinutes);
    if (
      input.nowMs < reservationWindow.windowStartMs ||
      input.nowMs >= reservationWindow.windowEndMs
    ) {
      continue;
    }

    const linkedById = appointment.id ? ticketsByAppointmentId.get(appointment.id) : undefined;
    const linkedByCode = appointment.appointmentCode
      ? ticketsByAppointmentCode.get(appointment.appointmentCode)
      : undefined;
    const hasReleasingTicket =
      Boolean(linkedById?.some((ticket) => RELEASE_TICKET_STATUSES.has(ticket.status))) ||
      Boolean(linkedByCode?.some((ticket) => RELEASE_TICKET_STATUSES.has(ticket.status)));
    if (hasReleasingTicket) {
      continue;
    }

    const lock: CounterAppointmentReservationLock = {
      appointmentId: appointment.id,
      providerId,
      slotStartMs,
      slotStartLabel: formatReservationSlotLabel(slotStartMs),
      windowStartMs: reservationWindow.windowStartMs,
      windowEndMs: reservationWindow.windowEndMs,
    };
    if (isNewerReservationCandidate(lock, reservationsByProviderId[providerId])) {
      reservationsByProviderId[providerId] = lock;
    }
  }

  const commitmentsByProviderId: Record<string, CounterAppointedCommitment> = {};
  for (const ticket of input.tickets) {
    const providerId = ticket.providerId?.trim();
    if (!providerId) {
      continue;
    }
    if (ticket.customerType !== 'APPOINTMENT' && !ticket.appointmentId?.trim()) {
      continue;
    }
    if (ticket.status !== 'CALLING' && ticket.status !== 'SERVING') {
      continue;
    }
    if (commitmentsByProviderId[providerId]) {
      continue;
    }
    commitmentsByProviderId[providerId] = {
      ticketId: ticket.id,
      providerId,
      status: ticket.status,
    };
  }

  return {
    todayWorkDate,
    reservationsByProviderId,
    commitmentsByProviderId,
  };
}
