import { tz } from '@date-fns/tz';
import { addDays, eachDayOfInterval, format, isValid, parse } from 'date-fns';

import { DEFAULT_TENANT_TIMEZONE, resolveValidTimeZone } from '@/lib/bff/server-clock';
import { parseBackendTimestamp } from '@/lib/bff/timestamp';

import type { TimeSlot } from './booking.schema';

const DEFAULT_BOOKING_WINDOW_CAP_DAYS = 60;
const UTC = tz('UTC');
const WORK_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SLOT_TIME_PATTERN = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/;
const ISO_OFFSET_PATTERN = /(?:Z|[+-]\d{2}:?\d{2})$/i;

export interface SlotFilterOptions {
  selectedServicePointId: string | null;
  minLeadTimeHours: number;
  now?: Date;
  timeZone?: string;
}

export interface SlotFilterResult {
  eligible: TimeSlot[];
  leadTimeBlocked: TimeSlot[];
}

export interface NearestAlternativeOptions extends SlotFilterOptions {
  limit?: number;
}

function parseSlotInstant(value: string | null | undefined): Date | null {
  const trimmed = value?.trim();
  if (!trimmed) {
    return null;
  }

  const backendParsed = parseBackendTimestamp(trimmed);
  if (backendParsed) {
    return backendParsed;
  }

  if (ISO_OFFSET_PATTERN.test(trimmed)) {
    const epochMs = Date.parse(trimmed);
    return Number.isNaN(epochMs) ? null : new Date(epochMs);
  }

  return null;
}

/**
 * Parses a slot's start instant. Prefers backend UTC `slotStartAt` when
 * present; otherwise interprets Tenant-local `workDate` and `slotStart` in the
 * Tenant `timeZone` (defaulting to `UTC`).
 */
export function parseSlotStartTimestamp(
  slot: Pick<TimeSlot, 'workDate' | 'slotStart' | 'slotStartAt'>,
  timeZone: string = DEFAULT_TENANT_TIMEZONE
): Date | null {
  const instant = parseSlotInstant(slot.slotStartAt);
  if (instant) {
    return instant;
  }

  const trimmedDate = slot.workDate.trim();
  const timeMatch = SLOT_TIME_PATTERN.exec(slot.slotStart.trim());
  if (!WORK_DATE_PATTERN.test(trimmedDate) || !timeMatch) {
    return null;
  }

  const [, rawHour, rawMinute, rawSecond = '00'] = timeMatch;
  const zone = tz(resolveValidTimeZone(timeZone));
  const parsed = parse(
    `${trimmedDate} ${rawHour.padStart(2, '0')}:${rawMinute}:${rawSecond}`,
    'yyyy-MM-dd HH:mm:ss',
    new Date(0),
    { in: zone }
  );

  return isValid(parsed) ? new Date(parsed.getTime()) : null;
}

/**
 * Returns true when the slot satisfies `minLeadTimeHours` relative to `now`.
 */
export function isSlotLeadTimeEligible(
  slot: Pick<TimeSlot, 'workDate' | 'slotStart' | 'slotStartAt'>,
  minLeadTimeHours: number,
  now: Date = new Date(),
  timeZone: string = DEFAULT_TENANT_TIMEZONE
): boolean {
  const start = parseSlotStartTimestamp(slot, timeZone);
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
function isSlotServicePointEligible(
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

    if (isSlotLeadTimeEligible(slot, options.minLeadTimeHours, now, options.timeZone)) {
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
  targetSlot: Pick<TimeSlot, 'id' | 'workDate' | 'slotStart' | 'slotStartAt'>,
  options: NearestAlternativeOptions
): TimeSlot[] {
  const targetStart = parseSlotStartTimestamp(targetSlot, options.timeZone);
  const { eligible } = filterEligibleTimeSlots(slots, options);
  const candidates = eligible.filter((slot) => slot.id !== targetSlot.id);

  if (!targetStart) {
    return candidates.slice(0, options.limit ?? 3);
  }

  const targetMs = targetStart.getTime();
  return [...candidates]
    .sort((left, right) => {
      const leftMs = parseSlotStartTimestamp(left, options.timeZone)?.getTime() ?? 0;
      const rightMs = parseSlotStartTimestamp(right, options.timeZone)?.getTime() ?? 0;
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
  const trimmed = startDateIso.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return [];
  }

  const start = parse(trimmed, 'yyyy-MM-dd', new Date(0), { in: UTC });
  if (!isValid(start)) {
    return [];
  }

  const totalDays = Math.min(
    Math.max(0, maxAdvanceBookingDays) + 1,
    DEFAULT_BOOKING_WINDOW_CAP_DAYS
  );
  const end = addDays(start, totalDays - 1, { in: UTC });

  return eachDayOfInterval({ start, end }, { in: UTC }).map((date) =>
    format(date, 'yyyy-MM-dd', { in: UTC })
  );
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
