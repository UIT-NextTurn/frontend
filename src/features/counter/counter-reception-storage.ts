import {
  buildCounterStorageScope,
  COUNTER_STORAGE_CHANGE_EVENT,
  type CounterKeyValueStorage,
} from './counter-queue-storage';

export const COUNTER_RECEPTION_POINT_STORAGE_KEY = 'nt.counter.receptionPoint.v1';

function resolveStorage(storage?: CounterKeyValueStorage | null): CounterKeyValueStorage | null {
  if (storage !== undefined) {
    return storage;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readStorageRecord(storage: CounterKeyValueStorage, key: string): Record<string, unknown> {
  try {
    const raw = storage.getItem(key);
    if (!raw) {
      return {};
    }
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeStorageRecord(
  storage: CounterKeyValueStorage,
  key: string,
  record: Record<string, unknown>
): void {
  try {
    storage.setItem(key, JSON.stringify(record));
  } catch {
    return;
  }
  try {
    window.dispatchEvent(new Event(COUNTER_STORAGE_CHANGE_EVENT));
  } catch {
    // Server rendering or a host without window; skip change notification.
  }
}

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
