import { z } from 'zod';

import { isRecord } from '@/lib/sse/projection';

const NETWORK_ERROR = 'Không thể kết nối đến máy chủ. Vui lòng thử lại.';
const AUTH_REFRESH_ENDPOINT = '/api/auth/refresh';
const SESSION_EXPIRED_ERROR_CODE = 'SYS_008';

let activeSessionRefresh: Promise<boolean> | null = null;

const counterErrorEnvelopeSchema = z.object({
  errorCode: z.string().optional(),
  message: z.string().optional(),
  data: z.unknown().optional(),
  meta: z.unknown().optional(),
});

const counterFieldErrorMapSchema = z.record(z.string(), z.string());

/**
 * Standardized error thrown by Counter BFF fetch helpers when a
 * `/api/counter/*` response returns a non-2xx status code.
 */
export class CounterApiError extends Error {
  readonly status: number;
  readonly errorCode?: string;
  readonly fieldErrors?: Record<string, string>;
  readonly meta?: Record<string, unknown>;

  constructor(
    message: string,
    status: number,
    options: {
      errorCode?: string;
      fieldErrors?: Record<string, string>;
      meta?: Record<string, unknown>;
    } = {}
  ) {
    super(message);
    this.name = 'CounterApiError';
    this.status = status;
    this.errorCode = options.errorCode;
    this.fieldErrors = options.fieldErrors;
    this.meta = options.meta;
  }
}

export function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
  );
}

function createAbortError(signal: AbortSignal): unknown {
  if (signal.reason !== undefined) {
    return signal.reason;
  }
  return Object.assign(new Error('Aborted'), { name: 'AbortError' });
}

/**
 * Deduplicates concurrent session refresh attempts within the browser tab via
 * a single module-level promise calling `POST /api/auth/refresh`.
 */
export function refreshCounterSession(): Promise<boolean> {
  if (activeSessionRefresh) {
    return activeSessionRefresh;
  }

  const refreshPromise = fetch(AUTH_REFRESH_ENDPOINT, {
    method: 'POST',
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  })
    .then((response) => response.status === 200)
    .catch(() => false)
    .finally(() => {
      if (activeSessionRefresh === refreshPromise) {
        activeSessionRefresh = null;
      }
    });

  activeSessionRefresh = refreshPromise;
  return refreshPromise;
}

export interface CounterJsonRequestOptions {
  method?: 'GET' | 'POST' | 'PUT';
  body?: unknown;
}

async function executeCounterJsonFetch(
  url: string,
  init: RequestInit,
  fallbackMessage: string
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    throw new Error(NETWORK_ERROR);
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const parsedError = counterErrorEnvelopeSchema.safeParse(payload);
    const message =
      parsedError.success && parsedError.data.message?.trim()
        ? parsedError.data.message
        : fallbackMessage;
    const parsedFieldErrors =
      parsedError.success && parsedError.data.data !== undefined
        ? counterFieldErrorMapSchema.safeParse(parsedError.data.data)
        : null;
    const parsedMeta =
      parsedError.success && isRecord(parsedError.data.meta) ? parsedError.data.meta : undefined;

    throw new CounterApiError(message, response.status, {
      errorCode: parsedError.success ? parsedError.data.errorCode : undefined,
      fieldErrors: parsedFieldErrors?.success ? parsedFieldErrors.data : undefined,
      ...(parsedMeta ? { meta: parsedMeta } : {}),
    });
  }

  return payload;
}

/**
 * Shared same-origin JSON transport for Counter BFF feature clients. Maps
 * network failures, BFF error envelopes, field error maps, and optional meta
 * into `CounterApiError`. When `requireCounterSession` rejects a request with
 * HTTP 401 `SYS_008`, performs one single-flight `POST /api/auth/refresh` and
 * retries the original request once if the refresh returns HTTP 200.
 */
export async function requestCounterJson(
  url: string,
  signal: AbortSignal | undefined,
  fallbackMessage: string,
  options: CounterJsonRequestOptions = {}
): Promise<unknown> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  const init: RequestInit = {
    method,
    cache: 'no-store',
    credentials: 'same-origin',
    headers,
    signal,
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(options.body);
  }

  try {
    return await executeCounterJsonFetch(url, init, fallbackMessage);
  } catch (error) {
    if (
      error instanceof CounterApiError &&
      error.status === 401 &&
      error.errorCode === SESSION_EXPIRED_ERROR_CODE
    ) {
      const refreshed = await refreshCounterSession();
      if (!refreshed) {
        throw error;
      }
      if (signal?.aborted) {
        throw createAbortError(signal);
      }
      return executeCounterJsonFetch(url, init, fallbackMessage);
    }
    throw error;
  }
}
