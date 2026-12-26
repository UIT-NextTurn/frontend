import 'server-only';

import { LRUCache } from 'lru-cache';

export const WIDGET_NONCE_TTL_SECONDS = 360;
const WIDGET_NONCE_TTL_MS = WIDGET_NONCE_TTL_SECONDS * 1000;
const MAX_NONCE_ENTRIES = 20_000;

const NONCE_STORE_SYMBOL = Symbol.for('nextturn.widget.consumedNonceStore');

interface GlobalWithNonceStore {
  [NONCE_STORE_SYMBOL]?: LRUCache<string, number>;
}

function getNonceStore(): LRUCache<string, number> {
  const globalObject = globalThis as GlobalWithNonceStore;
  if (!globalObject[NONCE_STORE_SYMBOL]) {
    globalObject[NONCE_STORE_SYMBOL] = new LRUCache<string, number>({
      max: MAX_NONCE_ENTRIES,
      ttl: WIDGET_NONCE_TTL_MS,
    });
  }
  return globalObject[NONCE_STORE_SYMBOL];
}

/**
 * Atomically checks and consumes `(tenantCode, nonce)` for 360 seconds.
 * Returns `true` on first use and `false` if already consumed within the TTL.
 */
export function consumeWidgetNonce(
  tenantCode: string,
  nonce: string,
  nowMs: number = Date.now()
): boolean {
  const store = getNonceStore();

  const key = `${tenantCode}:${nonce}`;
  const existingExpiresAt = store.get(key);
  if (existingExpiresAt !== undefined && existingExpiresAt > nowMs) {
    return false;
  }

  store.set(key, nowMs + WIDGET_NONCE_TTL_MS);
  return true;
}

/**
 * Clears the in-memory Widget nonce replay cache (for tests).
 */
export function resetWidgetNonceStore(): void {
  getNonceStore().clear();
}
