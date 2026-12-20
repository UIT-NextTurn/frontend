import { z } from 'zod';

const NETWORK_ERROR = 'Không thể kết nối đến máy chủ. Vui lòng thử lại.';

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export interface CounterJsonRequestOptions {
  method?: 'GET' | 'POST' | 'PUT';
  body?: unknown;
}

/**
 * Shared same-origin JSON transport for Counter BFF feature clients. Maps
 * network failures, BFF error envelopes, field error maps, and optional meta
 * into `CounterApiError`.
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
