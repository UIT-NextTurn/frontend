import { isRecord } from '@/lib/sse/projection';

export const COUNTER_CALL_LABELS_STORAGE_KEY = 'nt.counter.callLabels.v1';
export const COUNTER_CLAIM_STORAGE_KEY = 'nt.counter.claim.v1';
export const COUNTER_SERVICE_STORAGE_KEY = 'nt.counter.service.v1';
export const COUNTER_SHORTCUTS_ENABLED_STORAGE_KEY = 'nt.counter.shortcutsEnabled.v1';
export const MAX_CALL_LABEL_LENGTH = 50;
export const MAX_RECENT_CALL_LABELS = 5;
export const COUNTER_STORAGE_CHANGE_EVENT = 'nt-counter-storage-change';

export interface CounterKeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface CounterLocalClaim {
  ticketId: string;
  counterStaffId: string;
}

/**
 * Builds the strict `<tenantCode>:<userId>` partition key used by all Counter
 * Workstation localStorage records so clerks on different tenants never share
 * Call Labels, remembered Services, or local claims.
 */
export function buildCounterStorageScope(tenantCode: string, userId: string): string {
  return `${tenantCode}:${userId}`;
}

/**
 * Trims a Call Label and enforces the backend 50-character ceiling.
 */
export function normalizeCounterCallLabel(value: string): string {
  return value.trim().slice(0, MAX_CALL_LABEL_LENGTH);
}

export function resolveStorage(
  storage?: CounterKeyValueStorage | null
): CounterKeyValueStorage | null {
  if (storage !== undefined) {
    return storage;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readStorageRecord(
  storage: CounterKeyValueStorage,
  key: string
): Record<string, unknown> {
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

export function writeStorageRecord(
  storage: CounterKeyValueStorage,
  key: string,
  record: Record<string, unknown>
): void {
  try {
    storage.setItem(key, JSON.stringify(record));
  } catch {
    // Storage unavailable or quota exceeded; callers keep in-memory state.
    return;
  }
  try {
    window.dispatchEvent(new Event(COUNTER_STORAGE_CHANGE_EVENT));
  } catch {
    // Server rendering or a host without window; skip change notification.
  }
}

/**
 * Reads the most recent unique Call Labels for one Tenant Staff member,
 * sanitizing malformed entries without throwing.
 */
export function readRecentCallLabels(
  tenantCode: string,
  userId: string,
  storage?: CounterKeyValueStorage | null
): string[] {
  const resolved = resolveStorage(storage);
  if (!resolved) {
    return [];
  }
  const record = readStorageRecord(resolved, COUNTER_CALL_LABELS_STORAGE_KEY);
  const stored = record[buildCounterStorageScope(tenantCode, userId)];
  if (!Array.isArray(stored)) {
    return [];
  }

  const labels: string[] = [];
  for (const entry of stored) {
    if (typeof entry !== 'string') {
      continue;
    }
    const normalized = normalizeCounterCallLabel(entry);
    if (!normalized || labels.includes(normalized)) {
      continue;
    }
    labels.push(normalized);
    if (labels.length >= MAX_RECENT_CALL_LABELS) {
      break;
    }
  }
  return labels;
}

/**
 * Records a non-empty trimmed Call Label as the newest recent value, keeping
 * at most five entries for the `<tenantCode>:<userId>` scope.
 */
export function rememberRecentCallLabel(
  tenantCode: string,
  userId: string,
  value: string,
  storage?: CounterKeyValueStorage | null
): string[] {
  const normalized = normalizeCounterCallLabel(value);
  const resolved = resolveStorage(storage);
  const existing = readRecentCallLabels(tenantCode, userId, resolved);
  if (!normalized) {
    return existing;
  }

  const next = [normalized, ...existing.filter((label) => label !== normalized)].slice(
    0,
    MAX_RECENT_CALL_LABELS
  );
  if (!resolved) {
    return next;
  }

  const record = readStorageRecord(resolved, COUNTER_CALL_LABELS_STORAGE_KEY);
  record[buildCounterStorageScope(tenantCode, userId)] = next;
  writeStorageRecord(resolved, COUNTER_CALL_LABELS_STORAGE_KEY, record);
  return next;
}

/**
 * Reads the remembered Service id for one Tenant Staff member.
 */
export function readRememberedCounterService(
  tenantCode: string,
  userId: string,
  storage?: CounterKeyValueStorage | null
): string | null {
  const resolved = resolveStorage(storage);
  if (!resolved) {
    return null;
  }
  const record = readStorageRecord(resolved, COUNTER_SERVICE_STORAGE_KEY);
  const stored = record[buildCounterStorageScope(tenantCode, userId)];
  if (typeof stored !== 'string') {
    return null;
  }
  const normalized = stored.trim();
  return normalized.length > 0 ? normalized : null;
}

/**
 * Writes or clears the remembered Service id for one Tenant Staff member.
 */
export function writeRememberedCounterService(
  tenantCode: string,
  userId: string,
  serviceId: string | null,
  storage?: CounterKeyValueStorage | null
): void {
  const resolved = resolveStorage(storage);
  if (!resolved) {
    return;
  }
  const record = readStorageRecord(resolved, COUNTER_SERVICE_STORAGE_KEY);
  const scope = buildCounterStorageScope(tenantCode, userId);
  const normalized = serviceId?.trim() ?? '';
  if (normalized.length > 0) {
    record[scope] = normalized;
  } else {
    delete record[scope];
  }
  writeStorageRecord(resolved, COUNTER_SERVICE_STORAGE_KEY, record);
}

/**
 * Reads the locally claimed CALLING ticket for one Tenant Staff member.
 */
export function readCounterLocalClaim(
  tenantCode: string,
  userId: string,
  storage?: CounterKeyValueStorage | null
): CounterLocalClaim | null {
  const resolved = resolveStorage(storage);
  if (!resolved) {
    return null;
  }
  const record = readStorageRecord(resolved, COUNTER_CLAIM_STORAGE_KEY);
  const stored = record[buildCounterStorageScope(tenantCode, userId)];
  if (!isRecord(stored)) {
    return null;
  }
  const ticketId = typeof stored.ticketId === 'string' ? stored.ticketId.trim() : '';
  const counterStaffId =
    typeof stored.counterStaffId === 'string' ? stored.counterStaffId.trim() : '';
  if (!ticketId || !counterStaffId) {
    return null;
  }
  return { ticketId, counterStaffId };
}

/**
 * Records `{ ticketId, counterStaffId }` after a successful `call-next`.
 */
export function writeCounterLocalClaim(
  tenantCode: string,
  userId: string,
  claim: CounterLocalClaim,
  storage?: CounterKeyValueStorage | null
): void {
  const resolved = resolveStorage(storage);
  if (!resolved) {
    return;
  }
  const record = readStorageRecord(resolved, COUNTER_CLAIM_STORAGE_KEY);
  const scope = buildCounterStorageScope(tenantCode, userId);
  const ticketId = claim.ticketId.trim();
  const counterStaffId = claim.counterStaffId.trim();
  if (!ticketId || !counterStaffId) {
    clearCounterLocalClaim(tenantCode, userId, resolved);
    return;
  }
  record[scope] = { ticketId, counterStaffId };
  writeStorageRecord(resolved, COUNTER_CLAIM_STORAGE_KEY, record);
}

/**
 * Clears the locally claimed CALLING ticket for one Tenant Staff member.
 */
export function clearCounterLocalClaim(
  tenantCode: string,
  userId: string,
  storage?: CounterKeyValueStorage | null
): void {
  const resolved = resolveStorage(storage);
  if (!resolved) {
    return;
  }
  const record = readStorageRecord(resolved, COUNTER_CLAIM_STORAGE_KEY);
  delete record[buildCounterStorageScope(tenantCode, userId)];
  writeStorageRecord(resolved, COUNTER_CLAIM_STORAGE_KEY, record);
}

/**
 * Reads whether workstation keyboard shortcuts are enabled for one Tenant Staff
 * member on this device, keyed strictly by `<tenantCode>:<userId>`. Defaults to
 * enabled when unset, malformed, or when browser storage is unavailable.
 */
export function readCounterShortcutsEnabled(
  tenantCode: string,
  userId: string,
  storage?: CounterKeyValueStorage | null
): boolean {
  const resolved = resolveStorage(storage);
  if (!resolved) {
    return true;
  }
  const record = readStorageRecord(resolved, COUNTER_SHORTCUTS_ENABLED_STORAGE_KEY);
  const stored = record[buildCounterStorageScope(tenantCode, userId)];
  return typeof stored === 'boolean' ? stored : true;
}

/**
 * Persists whether workstation keyboard shortcuts are enabled for one Tenant
 * Staff member on this device, keyed strictly by `<tenantCode>:<userId>`.
 */
export function writeCounterShortcutsEnabled(
  tenantCode: string,
  userId: string,
  enabled: boolean,
  storage?: CounterKeyValueStorage | null
): void {
  const resolved = resolveStorage(storage);
  if (!resolved) {
    return;
  }
  const record = readStorageRecord(resolved, COUNTER_SHORTCUTS_ENABLED_STORAGE_KEY);
  record[buildCounterStorageScope(tenantCode, userId)] = enabled;
  writeStorageRecord(resolved, COUNTER_SHORTCUTS_ENABLED_STORAGE_KEY, record);
}

function readRawStorageValue(key: string): string | null {
  const resolved = resolveStorage(undefined);
  if (!resolved) {
    return null;
  }
  try {
    return resolved.getItem(key);
  } catch {
    return null;
  }
}

const recentCallLabelsCache: {
  scope: string | null;
  raw: string | null;
  value: string[];
} = { scope: null, raw: null, value: [] };

const localClaimCache: {
  scope: string | null;
  raw: string | null;
  value: CounterLocalClaim | null;
} = { scope: null, raw: null, value: null };

/**
 * Stable `useSyncExternalStore` snapshot for recent Call Labels. Returns the
 * cached array while the underlying raw storage value is unchanged so React
 * does not loop on fresh array identities.
 */
export function getRecentCallLabelsSnapshot(tenantCode: string, userId: string): string[] {
  const scope = buildCounterStorageScope(tenantCode, userId);
  const raw = readRawStorageValue(COUNTER_CALL_LABELS_STORAGE_KEY);
  if (recentCallLabelsCache.scope === scope && recentCallLabelsCache.raw === raw) {
    return recentCallLabelsCache.value;
  }
  const value = readRecentCallLabels(tenantCode, userId);
  recentCallLabelsCache.scope = scope;
  recentCallLabelsCache.raw = raw;
  recentCallLabelsCache.value = value;
  return value;
}

/**
 * Stable `useSyncExternalStore` snapshot for the locally claimed CALLING
 * ticket.
 */
export function getCounterLocalClaimSnapshot(
  tenantCode: string,
  userId: string
): CounterLocalClaim | null {
  const scope = buildCounterStorageScope(tenantCode, userId);
  const raw = readRawStorageValue(COUNTER_CLAIM_STORAGE_KEY);
  if (localClaimCache.scope === scope && localClaimCache.raw === raw) {
    return localClaimCache.value;
  }
  const value = readCounterLocalClaim(tenantCode, userId);
  localClaimCache.scope = scope;
  localClaimCache.raw = raw;
  localClaimCache.value = value;
  return value;
}
