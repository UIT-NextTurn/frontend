import { z } from 'zod';

import {
  counterServiceSchema,
  counterSnapshotSchema,
  type CounterService,
  type CounterSnapshot,
} from './counter-snapshot.schema';

const DEFAULT_SNAPSHOT_ERROR = 'Không thể tải bảng điều phối. Vui lòng thử lại.';
const DEFAULT_SERVICES_ERROR = 'Không thể tải danh mục dịch vụ. Vui lòng thử lại.';
const NETWORK_ERROR = 'Không thể kết nối đến máy chủ. Vui lòng thử lại.';
const INVALID_SNAPSHOT_ERROR = 'Dữ liệu bảng điều phối trả về không hợp lệ. Vui lòng thử lại.';
const INVALID_SERVICES_ERROR = 'Dữ liệu danh mục dịch vụ trả về không hợp lệ. Vui lòng thử lại.';

const counterErrorEnvelopeSchema = z.object({
  errorCode: z.string().optional(),
  message: z.string().optional(),
  data: z.unknown().optional(),
});

const counterFieldErrorMapSchema = z.record(z.string(), z.string());

const snapshotEnvelopeSchema = z.object({
  success: z.literal(true),
  data: counterSnapshotSchema,
});

const servicesEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.array(counterServiceSchema),
});

/**
 * Standardized error thrown by Counter BFF fetch helpers when a
 * `/api/counter/*` response returns a non-2xx status code.
 */
export class CounterApiError extends Error {
  readonly status: number;
  readonly errorCode?: string;
  readonly fieldErrors?: Record<string, string>;

  constructor(
    message: string,
    status: number,
    options: { errorCode?: string; fieldErrors?: Record<string, string> } = {}
  ) {
    super(message);
    this.name = 'CounterApiError';
    this.status = status;
    this.errorCode = options.errorCode;
    this.fieldErrors = options.fieldErrors;
  }
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
  );
}

async function requestCounterJson(
  url: string,
  signal: AbortSignal | undefined,
  fallbackMessage: string
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      signal,
    });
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

    throw new CounterApiError(message, response.status, {
      errorCode: parsedError.success ? parsedError.data.errorCode : undefined,
      fieldErrors: parsedFieldErrors?.success ? parsedFieldErrors.data : undefined,
    });
  }

  return payload;
}

/**
 * Fetches the shared Counter snapshot (board, appointments, tickets, and
 * upstream `serverTimeUtc`) through `GET /api/counter/snapshot`.
 */
export async function fetchCounterSnapshot(
  serviceId: string | null,
  signal?: AbortSignal
): Promise<CounterSnapshot> {
  const query = serviceId ? `?serviceId=${encodeURIComponent(serviceId)}` : '';
  const payload = await requestCounterJson(
    `/api/counter/snapshot${query}`,
    signal,
    DEFAULT_SNAPSHOT_ERROR
  );
  const parsed = snapshotEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(INVALID_SNAPSHOT_ERROR);
  }
  return parsed.data.data;
}

/**
 * Fetches cached Service metadata (`standardDuration`) through
 * `GET /api/counter/services`.
 */
export async function fetchCounterServices(signal?: AbortSignal): Promise<CounterService[]> {
  const payload = await requestCounterJson('/api/counter/services', signal, DEFAULT_SERVICES_ERROR);
  const parsed = servicesEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(INVALID_SERVICES_ERROR);
  }
  return parsed.data.data;
}
