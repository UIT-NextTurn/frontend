export interface LiveTimeSlot {
  id: string;
  serviceId: string;
  serviceName: string;
  workDate: string;
  slotStart: string;
  slotEnd: string;
  capacityPerSlot: number;
  bookedCount: number;
  availableCount: number;
  status: string;
  availableServicePointIds?: string[];
}

export interface ProviderAwareSlotAnalysis {
  hasProviderField: boolean;
  providerIds: string[];
  eligibleSlotCount: number;
}

export interface ProviderSlotPair {
  servicePointId: string;
  firstSlot: LiveTimeSlot;
  secondSlot: LiveTimeSlot;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readTrimmedString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function readFiniteNumber(record: Record<string, unknown>, key: string): number | null {
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Extracts the `data` field from a backend envelope when present, otherwise returns the payload. */
export function extractEnvelopeData(payload: unknown): unknown {
  if (isRecord(payload) && 'data' in payload) {
    return payload.data;
  }
  return payload;
}

/** Reads a list payload from `data` or a direct array response. */
export function extractListFromEnvelope(payload: unknown): unknown[] {
  const data = extractEnvelopeData(payload);
  if (Array.isArray(data)) {
    return data;
  }
  if (isRecord(data) && Array.isArray(data.content)) {
    return data.content;
  }
  return [];
}

/** Normalizes one backend Time Slot payload and preserves optional `availableServicePointIds`. */
export function parseLiveTimeSlot(value: unknown): LiveTimeSlot | null {
  if (!isRecord(value)) {
    return null;
  }

  const id = readTrimmedString(value, 'id');
  const serviceId = readTrimmedString(value, 'serviceId');
  const serviceName = readTrimmedString(value, 'serviceName');
  const workDate = readTrimmedString(value, 'workDate');
  const slotStart = readTrimmedString(value, 'slotStart');
  const slotEnd = readTrimmedString(value, 'slotEnd');
  const status = readTrimmedString(value, 'status');
  if (!id || !serviceId || !workDate || !slotStart || !slotEnd || !status) {
    return null;
  }

  const capacityPerSlot = readFiniteNumber(value, 'capacityPerSlot');
  const bookedCount = readFiniteNumber(value, 'bookedCount');
  const availableCount = readFiniteNumber(value, 'availableCount');
  if (capacityPerSlot === null || bookedCount === null || availableCount === null) {
    return null;
  }

  const rawProviderIds = value.availableServicePointIds;
  const availableServicePointIds = Array.isArray(rawProviderIds)
    ? rawProviderIds
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter((item) => item.length > 0)
    : undefined;

  return {
    id,
    serviceId,
    serviceName: serviceName ?? '',
    workDate,
    slotStart,
    slotEnd,
    capacityPerSlot,
    bookedCount,
    availableCount,
    status,
    ...(availableServicePointIds !== undefined ? { availableServicePointIds } : {}),
  };
}

/** Parses a backend slots envelope into typed Time Slots, dropping invalid rows. */
export function parseLiveTimeSlots(payload: unknown): LiveTimeSlot[] {
  const slots: LiveTimeSlot[] = [];
  for (const entry of extractListFromEnvelope(payload)) {
    const slot = parseLiveTimeSlot(entry);
    if (slot) {
      slots.push(slot);
    }
  }
  return slots;
}

/**
 * Summarizes whether live Time Slots carry the provider-aware
 * `availableServicePointIds[]` contract and which Service Points are bookable.
 */
export function analyzeProviderAwareSlots(
  slots: readonly LiveTimeSlot[]
): ProviderAwareSlotAnalysis {
  const providerIds = new Set<string>();
  let hasProviderField = false;
  let eligibleSlotCount = 0;

  for (const slot of slots) {
    if (!Array.isArray(slot.availableServicePointIds)) {
      continue;
    }
    hasProviderField = true;
    if (slot.status !== 'AVAILABLE' || slot.availableCount <= 0) {
      continue;
    }
    eligibleSlotCount += 1;
    for (const providerId of slot.availableServicePointIds) {
      providerIds.add(providerId);
    }
  }

  return {
    hasProviderField,
    providerIds: [...providerIds],
    eligibleSlotCount,
  };
}

/** Returns the slots an explicit Service Point can book under the provider-aware contract. */
export function filterSlotsForServicePoint(
  slots: readonly LiveTimeSlot[],
  servicePointId: string
): LiveTimeSlot[] {
  return slots.filter(
    (slot) =>
      slot.status === 'AVAILABLE' &&
      slot.availableCount > 0 &&
      Array.isArray(slot.availableServicePointIds) &&
      slot.availableServicePointIds.includes(servicePointId)
  );
}

/**
 * Finds one Service Point with two distinct available Time Slots so the live
 * spec can create an Appointment and then verify reschedule preservation.
 */
export function findProviderSlotPair(slots: readonly LiveTimeSlot[]): ProviderSlotPair | null {
  const analysis = analyzeProviderAwareSlots(slots);
  const orderedProviderIds = [...analysis.providerIds].sort();

  for (const servicePointId of orderedProviderIds) {
    const eligible = filterSlotsForServicePoint(slots, servicePointId);
    if (eligible.length >= 2) {
      const firstSlot = eligible[0];
      const secondSlot = eligible[1];
      if (firstSlot && secondSlot) {
        return { servicePointId, firstSlot, secondSlot };
      }
    }
  }

  return null;
}

/** Formats a UTC `YYYY-MM-DD` date offset from a starting date string. */
export function shiftDateIso(startDateIso: string, offsetDays: number): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startDateIso.trim());
  if (!match?.[1] || !match[2] || !match[3]) {
    return null;
  }

  const cursor = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + offsetDays)
  );
  const year = String(cursor.getUTCFullYear()).padStart(4, '0');
  const month = String(cursor.getUTCMonth() + 1).padStart(2, '0');
  const day = String(cursor.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Builds inclusive `YYYY-MM-DD` dates for the live booking search window. */
export function buildLiveSearchDates(
  startDateIso: string,
  maxAdvanceBookingDays: number,
  capDays = 30
): string[] {
  const totalDays = Math.min(Math.max(0, maxAdvanceBookingDays) + 1, Math.max(1, capDays));
  const dates: string[] = [];
  for (let offset = 0; offset < totalDays; offset += 1) {
    const date = shiftDateIso(startDateIso, offset);
    if (date) {
      dates.push(date);
    }
  }
  return dates;
}
