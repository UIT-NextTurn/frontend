import {
  fetchAppointmentConfirmation,
  resolveAppointmentErrorMessage,
} from '@/features/appointments/appointment-api';
import type { AppointmentPublic } from '@/features/appointments/appointment.schema';
import type { CustomerLedgerEntry } from '@/lib/ledger/customer-ledger';

/**
 * Maximum number of simultaneous status revalidations issued for the device
 * ledger. Bounded so a full 20-entry partition never floods the BFF.
 */
export const ACCOUNT_LEDGER_SYNC_CONCURRENCY = 3;

export type LedgerSyncState =
  | { status: 'pending' }
  | { status: 'live'; appointment: AppointmentPublic }
  | { status: 'stale'; message: string };

/**
 * Runs `worker` over every item with at most `limit` promises in flight and
 * returns results in input order. A non-positive limit is clamped to one.
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) {
    return [];
  }

  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function drain(): Promise<void> {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await worker(items[index], index);
    }
  }

  const workerCount = Math.min(Math.max(1, Math.floor(limit)), items.length);
  await Promise.all(Array.from({ length: workerCount }, () => drain()));
  return results;
}

/**
 * Revalidates one ledger entry against the confirmation endpoint. Failures are
 * mapped to a neutral stale state so the stored snapshot stays visible while
 * the Customer can retry with `Thử đồng bộ lại`.
 */
export async function syncLedgerEntry(
  tenantSlug: string,
  entry: CustomerLedgerEntry
): Promise<LedgerSyncState> {
  try {
    const data = await fetchAppointmentConfirmation({
      tenantSlug,
      appointmentCode: entry.appointmentCode,
    });
    return { status: 'live', appointment: data.appointment };
  } catch (error) {
    return { status: 'stale', message: resolveAppointmentErrorMessage(error) };
  }
}
