import { z } from 'zod';

import {
  type AppointmentPublic,
  maskCustomerPhone,
} from '@/features/appointments/appointment.schema';
import { inspectCustomerSession } from '@/features/customer-auth/customer-otp-client';
import { parseBackendTimestamp } from '@/lib/bff/timestamp';

export const CUSTOMER_LEDGER_STORAGE_KEY = 'nt.ledger.v1';
export const CUSTOMER_LEDGER_VERSION = 1 as const;
export const CUSTOMER_LEDGER_MAX_ENTRIES = 20;
export const CUSTOMER_LEDGER_MAX_AGE_DAYS = 90;

const MAX_AGE_MS = CUSTOMER_LEDGER_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;

export const bookedForModeSchema = z.enum(['self', 'other']);
export type BookedForMode = z.infer<typeof bookedForModeSchema>;

/**
 * Decision-rich, non-sensitive Appointment ledger record stored under
 * `nt.ledger.v1`. Strictly limited to 8 fields; never stores QR tokens,
 * `customerPhone`, `customerEmail`, or `appointmentId`.
 */
export const customerLedgerEntrySchema = z.object({
  appointmentCode: z.string().trim().min(1),
  tenantCode: z.string().trim().min(1),
  serviceName: z.string().trim().min(1),
  workDate: z.string().trim().min(1),
  slotStart: z.string().trim().min(1),
  slotEnd: z.string().trim().min(1),
  createdAt: z.string().trim().min(1),
  bookedFor: bookedForModeSchema,
});

export type CustomerLedgerEntry = z.infer<typeof customerLedgerEntrySchema>;

const ledgerStoreSchema = z.object({
  v: z.literal(CUSTOMER_LEDGER_VERSION),
  scopes: z.record(z.string(), z.array(customerLedgerEntrySchema)),
});

type LedgerStore = z.infer<typeof ledgerStoreSchema>;

export interface CustomerLedgerOptions {
  now?: Date;
  storage?: Storage;
}

function resolveStorage(explicitStorage?: Storage): Storage | null {
  if (explicitStorage) {
    return explicitStorage;
  }

  if (typeof window === 'undefined') {
    return null;
  }

  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function createEmptyStore(): LedgerStore {
  return {
    v: CUSTOMER_LEDGER_VERSION,
    scopes: {},
  };
}

function pickAllowedFields(entry: CustomerLedgerEntry): CustomerLedgerEntry | null {
  const candidate = {
    appointmentCode: entry.appointmentCode,
    tenantCode: entry.tenantCode,
    serviceName: entry.serviceName,
    workDate: entry.workDate,
    slotStart: entry.slotStart,
    slotEnd: entry.slotEnd,
    createdAt: entry.createdAt,
    bookedFor: entry.bookedFor,
  };
  const parsed = customerLedgerEntrySchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

function parseEntryTimestampMs(createdAt: string): number {
  const backendDate = parseBackendTimestamp(createdAt);
  if (backendDate) {
    return backendDate.getTime();
  }
  const isoMs = Date.parse(createdAt);
  return Number.isFinite(isoMs) ? isoMs : Number.NaN;
}

function pruneAndSortEntries(
  entries: readonly CustomerLedgerEntry[],
  now: Date
): CustomerLedgerEntry[] {
  const cutoffMs = now.getTime() - MAX_AGE_MS;
  const deduped = new Map<string, CustomerLedgerEntry>();

  for (const rawEntry of entries) {
    const clean = pickAllowedFields(rawEntry);
    if (!clean) {
      continue;
    }

    const createdMs = parseEntryTimestampMs(clean.createdAt);
    if (!Number.isFinite(createdMs) || createdMs < cutoffMs) {
      continue;
    }

    const dedupeKey = `${clean.tenantCode}:${clean.appointmentCode}`;
    const existing = deduped.get(dedupeKey);
    if (!existing || parseEntryTimestampMs(existing.createdAt) <= createdMs) {
      deduped.set(dedupeKey, clean);
    }
  }

  return Array.from(deduped.values())
    .sort(
      (left, right) =>
        parseEntryTimestampMs(right.createdAt) - parseEntryTimestampMs(left.createdAt)
    )
    .slice(0, CUSTOMER_LEDGER_MAX_ENTRIES);
}

function readStore(storage: Storage): LedgerStore {
  try {
    const raw = storage.getItem(CUSTOMER_LEDGER_STORAGE_KEY);
    if (!raw) {
      return createEmptyStore();
    }

    const parsedJson: unknown = JSON.parse(raw);
    const parsedStore = ledgerStoreSchema.safeParse(parsedJson);
    if (!parsedStore.success) {
      return createEmptyStore();
    }

    return parsedStore.data;
  } catch {
    return createEmptyStore();
  }
}

function writeStore(storage: Storage, store: LedgerStore): boolean {
  try {
    storage.setItem(CUSTOMER_LEDGER_STORAGE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

/**
 * Reads bounded, pruned ledger entries for one opaque `ledgerScope`.
 */
export function readLedgerEntries(
  ledgerScope: string,
  options: CustomerLedgerOptions = {}
): CustomerLedgerEntry[] {
  const scope = ledgerScope.trim();
  if (!scope) {
    return [];
  }

  const storage = resolveStorage(options.storage);
  if (!storage) {
    return [];
  }

  const store = readStore(storage);
  const rawEntries = Object.prototype.hasOwnProperty.call(store.scopes, scope)
    ? store.scopes[scope]
    : [];

  return pruneAndSortEntries(rawEntries, options.now ?? new Date());
}

/**
 * Records a confirmed Appointment summary into `nt.ledger.v1` under the given
 * `ledgerScope`, keeping strictly 8 non-sensitive fields, at most 20 entries,
 * and at most 90 days of history.
 */
export function recordLedgerEntry(
  ledgerScope: string,
  entry: CustomerLedgerEntry,
  options: CustomerLedgerOptions = {}
): CustomerLedgerEntry[] {
  const scope = ledgerScope.trim();
  if (!scope) {
    return [];
  }

  const cleanEntry = pickAllowedFields(entry);
  if (!cleanEntry) {
    return readLedgerEntries(scope, options);
  }

  const storage = resolveStorage(options.storage);
  if (!storage) {
    return [];
  }

  const now = options.now ?? new Date();
  const store = readStore(storage);
  const existing = Object.prototype.hasOwnProperty.call(store.scopes, scope)
    ? store.scopes[scope]
    : [];

  const nextEntries = pruneAndSortEntries([...existing, cleanEntry], now);
  const nextStore: LedgerStore = {
    v: CUSTOMER_LEDGER_VERSION,
    scopes: {
      ...store.scopes,
      [scope]: nextEntries,
    },
  };

  const wrote = writeStore(storage, nextStore);
  return wrote ? nextEntries : pruneAndSortEntries(existing, now);
}

/**
 * Removes a single Appointment entry by `appointmentCode` from one `ledgerScope`.
 */
export function removeLedgerEntry(
  ledgerScope: string,
  appointmentCode: string,
  options: CustomerLedgerOptions = {}
): CustomerLedgerEntry[] {
  const scope = ledgerScope.trim();
  const code = appointmentCode.trim();
  if (!scope || !code) {
    return [];
  }

  const storage = resolveStorage(options.storage);
  if (!storage) {
    return [];
  }

  const store = readStore(storage);
  const existing = Object.prototype.hasOwnProperty.call(store.scopes, scope)
    ? store.scopes[scope]
    : [];

  const filtered = pruneAndSortEntries(
    existing.filter((item) => item.appointmentCode !== code),
    options.now ?? new Date()
  );

  const nextScopes = { ...store.scopes };
  if (filtered.length > 0) {
    nextScopes[scope] = filtered;
  } else {
    delete nextScopes[scope];
  }

  writeStore(storage, {
    v: CUSTOMER_LEDGER_VERSION,
    scopes: nextScopes,
  });

  return filtered;
}

/**
 * Clears one `ledgerScope` partition from `nt.ledger.v1` without touching other scopes.
 */
export function clearLedgerScope(
  ledgerScope: string,
  options: Pick<CustomerLedgerOptions, 'storage'> = {}
): void {
  const scope = ledgerScope.trim();
  if (!scope) {
    return;
  }

  const storage = resolveStorage(options.storage);
  if (!storage) {
    return;
  }

  const store = readStore(storage);
  if (!Object.prototype.hasOwnProperty.call(store.scopes, scope)) {
    return;
  }

  const nextScopes = { ...store.scopes };
  delete nextScopes[scope];
  writeStore(storage, {
    v: CUSTOMER_LEDGER_VERSION,
    scopes: nextScopes,
  });
}

/**
 * Removes the entire `nt.ledger.v1` store from `localStorage` (used by device-clear actions).
 */
export function clearAllCustomerLedger(options: Pick<CustomerLedgerOptions, 'storage'> = {}): void {
  const storage = resolveStorage(options.storage);
  if (!storage) {
    return;
  }

  try {
    storage.removeItem(CUSTOMER_LEDGER_STORAGE_KEY);
  } catch {
    // Ignore storage access errors in restricted browser contexts.
  }
}

/**
 * Best-effort sync of a verified Appointment into the authenticated Customer's
 * `nt.ledger.v1` partition. Preserves existing `createdAt` and `bookedFor`
 * values when updating an entry, and silently skips when unauthenticated,
 * when session inspection fails, or when `claimedPhone` mismatches
 * `appointment.customerPhoneMasked`.
 */
export async function syncVerifiedAppointmentToLedger(
  tenantSlug: string,
  appointment: AppointmentPublic,
  options: CustomerLedgerOptions = {}
): Promise<CustomerLedgerEntry[] | null> {
  try {
    const inspected = await inspectCustomerSession(tenantSlug);
    if (inspected.status !== 'authenticated') {
      return null;
    }

    const { session } = inspected;
    if (
      session.claimedPhone &&
      maskCustomerPhone(session.claimedPhone) !== appointment.customerPhoneMasked.trim()
    ) {
      return null;
    }

    const existingEntries = readLedgerEntries(session.ledgerScope, options);
    const existingEntry = existingEntries.find(
      (item) =>
        item.tenantCode === session.tenantCode &&
        item.appointmentCode === appointment.appointmentCode
    );

    const entry: CustomerLedgerEntry = {
      appointmentCode: appointment.appointmentCode,
      tenantCode: session.tenantCode,
      serviceName: appointment.serviceName,
      workDate: appointment.workDate,
      slotStart: appointment.slotStart,
      slotEnd: appointment.slotEnd,
      createdAt: existingEntry?.createdAt ?? (options.now ?? new Date()).toISOString(),
      bookedFor: existingEntry?.bookedFor ?? 'self',
    };

    return recordLedgerEntry(session.ledgerScope, entry, options);
  } catch {
    return null;
  }
}
