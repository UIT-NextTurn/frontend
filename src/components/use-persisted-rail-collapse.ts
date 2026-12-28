'use client';

import { useCallback, useSyncExternalStore } from 'react';

const memoryCollapsedByKey = new Map<string, boolean>();

function readPersistedCollapse(storageKey: string): boolean {
  const memoryFallback = memoryCollapsedByKey.get(storageKey) ?? false;
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw === 'true' || raw === 'false') {
      return raw === 'true';
    }
    return memoryFallback;
  } catch {
    return memoryFallback;
  }
}

function subscribeCollapse(
  storageKey: string,
  eventName: string,
  onStoreChange: () => void
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === storageKey) {
      onStoreChange();
    }
  };
  window.addEventListener('storage', handleStorage);
  window.addEventListener(eventName, onStoreChange);
  return () => {
    window.removeEventListener('storage', handleStorage);
    window.removeEventListener(eventName, onStoreChange);
  };
}

function getServerCollapseSnapshot(): boolean {
  return false;
}

export interface PersistedRailCollapseState {
  collapsed: boolean;
  toggleCollapse: () => void;
}

/**
 * Persists a portal navigation rail's collapsed state in `localStorage` under
 * `storageKey`, syncing across tabs via `storage` events and within the same
 * tab via `eventName`, with an in-memory fallback when storage throws.
 */
export function usePersistedRailCollapse(
  storageKey: string,
  eventName: string
): PersistedRailCollapseState {
  const subscribe = useCallback(
    (onStoreChange: () => void) => subscribeCollapse(storageKey, eventName, onStoreChange),
    [storageKey, eventName]
  );
  const getSnapshot = useCallback(() => readPersistedCollapse(storageKey), [storageKey]);
  const collapsed = useSyncExternalStore(subscribe, getSnapshot, getServerCollapseSnapshot);

  const toggleCollapse = useCallback(() => {
    const next = !readPersistedCollapse(storageKey);
    memoryCollapsedByKey.set(storageKey, next);
    try {
      window.localStorage.setItem(storageKey, String(next));
    } catch {
      // Storage unavailable (private browsing); keep in-memory state.
    }
    window.dispatchEvent(new Event(eventName));
  }, [storageKey, eventName]);

  return { collapsed, toggleCollapse };
}
