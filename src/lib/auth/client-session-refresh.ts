const AUTH_REFRESH_ENDPOINT = '/api/auth/refresh';

export interface ClientSessionRefreshResult {
  ok: boolean;
  status: number | null;
  unauthorized: boolean;
}

let activeSessionRefresh: Promise<ClientSessionRefreshResult> | null = null;

/**
 * Deduplicates concurrent `POST /api/auth/refresh` attempts within the browser
 * tab using a single module-level in-flight promise.
 */
export function refreshClientSession(): Promise<ClientSessionRefreshResult> {
  if (activeSessionRefresh) {
    return activeSessionRefresh;
  }

  const refreshPromise = fetch(AUTH_REFRESH_ENDPOINT, {
    method: 'POST',
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  })
    .then((response): ClientSessionRefreshResult => {
      if (response.status === 200) {
        return { ok: true, status: response.status, unauthorized: false };
      }
      return {
        ok: false,
        status: response.status,
        unauthorized: response.status === 401 || response.status === 403,
      };
    })
    .catch((): ClientSessionRefreshResult => ({
      ok: false,
      status: null,
      unauthorized: false,
    }))
    .finally(() => {
      if (activeSessionRefresh === refreshPromise) {
        activeSessionRefresh = null;
      }
    });

  activeSessionRefresh = refreshPromise;
  return refreshPromise;
}

/**
 * Resets the module-level in-flight refresh promise (for unit tests).
 */
export function resetClientSessionRefreshForTests(): void {
  activeSessionRefresh = null;
}
