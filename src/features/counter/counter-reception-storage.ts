import {
  buildCounterStorageScope,
  readStorageRecord,
  resolveStorage,
  writeStorageRecord,
  type CounterKeyValueStorage,
} from './counter-queue-storage';

export const COUNTER_RECEPTION_POINT_STORAGE_KEY = 'nt.counter.receptionPoint.v1';

/**
 * Reads the remembered active Reception Point id for one Tenant Staff member
 * and device, keyed strictly by `<tenantCode>:<userId>`.
 */
export function readRememberedReceptionPointId(
  tenantCode: string,
  userId: string,
  storage?: CounterKeyValueStorage | null
): string | null {
  const resolved = resolveStorage(storage);
  if (!resolved) {
    return null;
  }
  const record = readStorageRecord(resolved, COUNTER_RECEPTION_POINT_STORAGE_KEY);
  const stored = record[buildCounterStorageScope(tenantCode, userId)];
  if (typeof stored !== 'string') {
    return null;
  }
  const normalized = stored.trim();
  return normalized.length > 0 ? normalized : null;
}

/**
 * Writes or clears the remembered Reception Point id for one Tenant Staff
 * member and device, keyed strictly by `<tenantCode>:<userId>`.
 */
export function writeRememberedReceptionPointId(
  tenantCode: string,
  userId: string,
  receptionPointId: string | null,
  storage?: CounterKeyValueStorage | null
): void {
  const resolved = resolveStorage(storage);
  if (!resolved) {
    return;
  }
  const record = readStorageRecord(resolved, COUNTER_RECEPTION_POINT_STORAGE_KEY);
  const scope = buildCounterStorageScope(tenantCode, userId);
  const normalized = receptionPointId?.trim() ?? '';
  if (normalized.length > 0) {
    record[scope] = normalized;
  } else {
    delete record[scope];
  }
  writeStorageRecord(resolved, COUNTER_RECEPTION_POINT_STORAGE_KEY, record);
}
