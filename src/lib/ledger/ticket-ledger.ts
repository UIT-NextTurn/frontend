import { z } from 'zod';

export const TICKET_LEDGER_STORAGE_KEY = 'nt.tickets.v1';
export const TICKET_LEDGER_VERSION = 1 as const;
export const TICKET_LEDGER_MAX_ENTRIES = 10;

export const ticketLedgerCustomerTypeSchema = z.enum(['APPOINTMENT', 'WALK_IN']);
export type TicketLedgerCustomerType = z.infer<typeof ticketLedgerCustomerTypeSchema>;

/**
 * Same-day device-local Queue Ticket recovery record (`nt.tickets.v1`).
 * Strictly partitioned by `(tenantCode, workDate)` and capped at 10 entries.
 * Never persists `feedbackToken`, `customerPhone`, `customerName`, or `providerName`.
 */
export const ticketLedgerEntrySchema = z.object({
  ticketCode: z.string().trim().min(1),
  tenantCode: z.string().trim().min(1),
  workDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/),
  serviceName: z.string().trim().min(1),
  customerType: ticketLedgerCustomerTypeSchema.nullable(),
  recordedAt: z.string().trim().min(1),
});

export type TicketLedgerEntry = z.infer<typeof ticketLedgerEntrySchema>;

const ticketLedgerStoreSchema = z.object({
  v: z.literal(TICKET_LEDGER_VERSION),
  partitions: z.record(z.string(), z.array(ticketLedgerEntrySchema)),
});

type TicketLedgerStore = z.infer<typeof ticketLedgerStoreSchema>;

export interface TicketLedgerOptions {
  storage?: Storage;
  todayWorkDate?: string;
}

/**
 * Formats a `Date` into `YYYY-MM-DD` in the runtime local timezone.
 */
export function formatLocalWorkDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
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

function partitionKey(tenantCode: string, workDate: string): string {
  return `${tenantCode.trim()}::${workDate.trim()}`;
}

function createEmptyStore(): TicketLedgerStore {
  return {
    v: TICKET_LEDGER_VERSION,
    partitions: {},
  };
}

function readStore(storage: Storage): TicketLedgerStore {
  try {
    const raw = storage.getItem(TICKET_LEDGER_STORAGE_KEY);
    if (!raw) {
      return createEmptyStore();
    }
    const parsedJson: unknown = JSON.parse(raw);
    const parsedStore = ticketLedgerStoreSchema.safeParse(parsedJson);
    return parsedStore.success ? parsedStore.data : createEmptyStore();
  } catch {
    return createEmptyStore();
  }
}

function writeStore(storage: Storage, store: TicketLedgerStore): boolean {
  try {
    storage.setItem(TICKET_LEDGER_STORAGE_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

function pickCleanEntry(entry: TicketLedgerEntry): TicketLedgerEntry | null {
  const parsed = ticketLedgerEntrySchema.safeParse({
    ticketCode: entry.ticketCode,
    tenantCode: entry.tenantCode,
    workDate: entry.workDate,
    serviceName: entry.serviceName,
    customerType: entry.customerType,
    recordedAt: entry.recordedAt,
  });
  return parsed.success ? parsed.data : null;
}

function normalizePartitionEntries(
  entries: readonly TicketLedgerEntry[],
  tenantCode: string,
  workDate: string
): TicketLedgerEntry[] {
  const deduped = new Map<string, TicketLedgerEntry>();
  for (const raw of entries) {
    const clean = pickCleanEntry(raw);
    if (!clean || clean.tenantCode !== tenantCode || clean.workDate !== workDate) {
      continue;
    }
    const existing = deduped.get(clean.ticketCode);
    if (!existing || Date.parse(existing.recordedAt) <= Date.parse(clean.recordedAt)) {
      deduped.set(clean.ticketCode, clean);
    }
  }

  return Array.from(deduped.values())
    .sort((left, right) => Date.parse(right.recordedAt) - Date.parse(left.recordedAt))
    .slice(0, TICKET_LEDGER_MAX_ENTRIES);
}

/**
 * Reads today's same-day Queue Tickets for one Tenant from `nt.tickets.v1`.
 * Cross-Tenant and prior-day entries are strictly excluded.
 */
export function readTicketLedger(
  tenantCode: string,
  options: TicketLedgerOptions = {}
): TicketLedgerEntry[] {
  const trimmedTenant = tenantCode.trim();
  if (!trimmedTenant) {
    return [];
  }

  const storage = resolveStorage(options.storage);
  if (!storage) {
    return [];
  }

  const workDate = options.todayWorkDate ?? formatLocalWorkDate();
  const key = partitionKey(trimmedTenant, workDate);
  const store = readStore(storage);
  const rawEntries = Object.prototype.hasOwnProperty.call(store.partitions, key)
    ? store.partitions[key]
    : [];

  return normalizePartitionEntries(rawEntries, trimmedTenant, workDate);
}

/**
 * Records a Queue Ticket into `nt.tickets.v1` under `(tenantCode, workDate)`,
 * pruning prior-day partitions for the same Tenant and enforcing the 10-entry
 * cap.
 */
export function recordTicketLedgerEntry(
  entry: Omit<TicketLedgerEntry, 'recordedAt'> & { recordedAt?: string },
  options: TicketLedgerOptions = {}
): TicketLedgerEntry[] {
  const clean = pickCleanEntry({
    ...entry,
    recordedAt: entry.recordedAt ?? new Date().toISOString(),
  });
  if (!clean) {
    return [];
  }

  const storage = resolveStorage(options.storage);
  if (!storage) {
    return [];
  }

  const store = readStore(storage);
  const key = partitionKey(clean.tenantCode, clean.workDate);
  const existing = Object.prototype.hasOwnProperty.call(store.partitions, key)
    ? store.partitions[key]
    : [];

  const nextEntries = normalizePartitionEntries(
    [...existing, clean],
    clean.tenantCode,
    clean.workDate
  );

  const nextPartitions: Record<string, TicketLedgerEntry[]> = {};
  const tenantPrefix = `${clean.tenantCode}::`;
  for (const [existingKey, items] of Object.entries(store.partitions)) {
    if (existingKey.startsWith(tenantPrefix) && existingKey !== key) {
      continue;
    }
    nextPartitions[existingKey] = items;
  }
  nextPartitions[key] = nextEntries;

  writeStore(storage, {
    v: TICKET_LEDGER_VERSION,
    partitions: nextPartitions,
  });

  return nextEntries;
}
