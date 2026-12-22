import { parseBackendTimestamp } from '@/lib/bff/timestamp';

import type { TimeSlot } from './booking.schema';

export const DEFAULT_BOOKING_WINDOW_CAP_DAYS = 60;

export interface SlotFilterOptions {
  selectedServicePointId: string | null;
  minLeadTimeHours: number;
  now?: Date;
}

export interface SlotFilterResult {
  eligible: TimeSlot[];
  leadTimeBlocked: TimeSlot[];
}

export interface NearestAlternativeOptions extends SlotFilterOptions {
  limit?: number;
}

function normalizeTimePart(timeStr: string): string {
  const trimmed = timeStr.trim();
  if (/^\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}:00`;
  }
  return trimmed;
}

/**
 * Parses a slot's `workDate` and `slotStart` as a UTC instant matching backend
 * `APP_TIMEZONE=UTC` semantics.
 */
export function parseSlotStartTimestamp(workDate: string, slotStart: string): Date | null {
  return parseBackendTimestamp(`${workDate.trim()}T${normalizeTimePart(slotStart)}`);
}

/**
 * Returns true when the slot satisfies `minLeadTimeHours` relative to `now`.
 */
export function isSlotLeadTimeEligible(
  slot: Pick<TimeSlot, 'workDate' | 'slotStart'>,
  minLeadTimeHours: number,
  now: Date = new Date()
): boolean {
  const start = parseSlotStartTimestamp(slot.workDate, slot.slotStart);
  if (!start) {
    return false;
  }

  const minLeadMs = Math.max(0, minLeadTimeHours) * 60 * 60 * 1000;
  return start.getTime() - now.getTime() >= minLeadMs;
}

/**
 * Returns true when a slot matches capacity and Service Point eligibility.
 * Under an explicit Service Point, filters by `availableServicePointIds` when
 * the backend provides that array; when omitted, keeps available slots so the
 * server remains authoritative on `requestedProviderId`.
 */
export function isSlotServicePointEligible(
  slot: TimeSlot,
  selectedServicePointId: string | null
): boolean {
  if (slot.availableCount <= 0 || slot.status !== 'AVAILABLE') {
    return false;
  }

  if (!selectedServicePointId || !Array.isArray(slot.availableServicePointIds)) {
    return true;
  }

  return slot.availableServicePointIds.includes(selectedServicePointId);
}

/**
 * Filters Time Slots by Service Point eligibility and partitions remaining
 * slots into `eligible` vs `leadTimeBlocked` based on `minLeadTimeHours`.
 */
export function filterEligibleTimeSlots(
  slots: readonly TimeSlot[],
  options: SlotFilterOptions
): SlotFilterResult {
  const now = options.now ?? new Date();
  const eligible: TimeSlot[] = [];
  const leadTimeBlocked: TimeSlot[] = [];

  for (const slot of slots) {
    if (!isSlotServicePointEligible(slot, options.selectedServicePointId)) {
      continue;
    }

    if (isSlotLeadTimeEligible(slot, options.minLeadTimeHours, now)) {
      eligible.push(slot);
    } else {
      leadTimeBlocked.push(slot);
    }
  }

  return { eligible, leadTimeBlocked };
}

/**
 * Finds the nearest eligible alternative Time Slots to `targetSlot` satisfying
 * the active Service Point selection and `minLeadTimeHours`.
 */
export function findNearestAlternativeSlots(
  slots: readonly TimeSlot[],
  targetSlot: Pick<TimeSlot, 'id' | 'workDate' | 'slotStart'>,
  options: NearestAlternativeOptions
): TimeSlot[] {
  const targetStart = parseSlotStartTimestamp(targetSlot.workDate, targetSlot.slotStart);
  const { eligible } = filterEligibleTimeSlots(slots, options);
  const candidates = eligible.filter((slot) => slot.id !== targetSlot.id);

  if (!targetStart) {
    return candidates.slice(0, options.limit ?? 3);
  }

  const targetMs = targetStart.getTime();
  return [...candidates]
    .sort((left, right) => {
      const leftMs = parseSlotStartTimestamp(left.workDate, left.slotStart)?.getTime() ?? 0;
      const rightMs = parseSlotStartTimestamp(right.workDate, right.slotStart)?.getTime() ?? 0;
      const diff = Math.abs(leftMs - targetMs) - Math.abs(rightMs - targetMs);
      if (diff !== 0) {
        return diff;
      }
      // Prefer chronologically later slots on exact distance ties.
      return rightMs - leftMs;
    })
    .slice(0, options.limit ?? 3);
}

/**
 * Formats a `YYYY-MM-DD` date string plus `maxAdvanceBookingDays` into an
 * inclusive list of `YYYY-MM-DD` strings bounded by `DEFAULT_BOOKING_WINDOW_CAP_DAYS`.
 */
export function buildBookingWindowDates(
  startDateIso: string,
  maxAdvanceBookingDays: number
): string[] {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startDateIso.trim());
  if (!match) {
    return [];
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const totalDays = Math.min(
    Math.max(0, maxAdvanceBookingDays) + 1,
    DEFAULT_BOOKING_WINDOW_CAP_DAYS
  );
  const dates: string[] = [];

  for (let offset = 0; offset < totalDays; offset += 1) {
    const cursor = new Date(Date.UTC(year, month - 1, day + offset));
    const yyyy = String(cursor.getUTCFullYear()).padStart(4, '0');
    const mm = String(cursor.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(cursor.getUTCDate()).padStart(2, '0');
    dates.push(`${yyyy}-${mm}-${dd}`);
  }

  return dates;
}

/**
 * Formats slot start and end time strings as `HH:mm - HH:mm`.
 */
export function formatSlotTimeRange(slotStart: string, slotEnd: string): string {
  const formatPart = (raw: string) => {
    const trimmed = raw.trim();
    const parts = trimmed.split(':');
    if (parts.length >= 2) {
      return `${parts[0].padStart(2, '0')}:${parts[1].padStart(2, '0')}`;
    }
    return trimmed;
  };

  return `${formatPart(slotStart)} - ${formatPart(slotEnd)}`;
}
