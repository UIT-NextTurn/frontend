import {
  appointmentConfirmationEnvelopeSchema,
  appointmentQrEnvelopeSchema,
  type AppointmentConfirmationData,
} from './appointment.schema';

export const APPOINTMENT_CONNECTION_ERROR_MESSAGE =
  'Không thể kết nối đến hệ thống tra cứu lịch hẹn. Vui lòng thử lại sau.';
export const APPOINTMENT_RESPONSE_ERROR_MESSAGE =
  'Phản hồi tra cứu lịch hẹn không hợp lệ. Vui lòng thử lại sau.';

export interface AppointmentApiErrorOptions {
  status: number;
  errorCode: string;
  message: string;
  retryAfterSeconds?: number;
  fieldErrors?: Record<string, string>;
  requiresVerification?: boolean;
}

/**
 * Typed error raised by Appointment BFF calls so Customer surfaces can render
 * plain Vietnamese recovery states, dynamic wait timers, and field errors
 * without exposing raw backend codes.
 */
export class AppointmentApiError extends Error {
  readonly status: number;
  readonly errorCode: string;
  readonly retryAfterSeconds?: number;
  readonly fieldErrors?: Record<string, string>;
  readonly requiresVerification: boolean;

  constructor(options: AppointmentApiErrorOptions) {
    super(options.message);
    this.name = 'AppointmentApiError';
    this.status = options.status;
    this.errorCode = options.errorCode;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.fieldErrors = options.fieldErrors;
    this.requiresVerification = options.requiresVerification === true;
  }
}

export interface AppointmentLookupPayload {
  tenantSlug: string;
  appointmentCode: string;
  customerPhone: string;
}

export interface AppointmentConfirmationPayload {
  tenantSlug: string;
  appointmentCode: string;
}

export interface AppointmentQrRevealPayload extends AppointmentConfirmationPayload {
  customerPhone?: string;
}

interface AppointmentErrorBody {
  success?: false;
  errorCode?: string;
  message?: string;
  retryAfterSeconds?: number;
  data?: Record<string, string>;
  requiresVerification?: boolean;
}

function buildLookupPath(tenantSlug: string): string {
  return `/api/public/${encodeURIComponent(tenantSlug)}/appointments/lookup`;
}

function buildConfirmationPath(tenantSlug: string, appointmentCode: string): string {
  return `/api/public/${encodeURIComponent(tenantSlug)}/appointments/${encodeURIComponent(
    appointmentCode
  )}`;
}

function parseRetryAfterHeader(header: string | null): number | undefined {
  if (!header) {
    return undefined;
  }
  const trimmed = header.trim();
  if (!/^\d+$/.test(trimmed)) {
    return undefined;
  }
  return Number(trimmed);
}

function isErrorBody(value: unknown): value is AppointmentErrorBody {
  return typeof value === 'object' && value !== null;
}

async function parseJsonOrThrow(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new AppointmentApiError({
      status: response.status >= 400 ? response.status : 502,
      errorCode: 'SYS_001',
      message: APPOINTMENT_RESPONSE_ERROR_MESSAGE,
    });
  }
}

function buildErrorFromResponse(response: Response, payload: unknown): AppointmentApiError {
  const headerRetryAfter = parseRetryAfterHeader(response.headers.get('Retry-After'));
  if (!isErrorBody(payload)) {
    return new AppointmentApiError({
      status: response.status,
      errorCode: 'SYS_001',
      message: APPOINTMENT_RESPONSE_ERROR_MESSAGE,
      retryAfterSeconds: headerRetryAfter,
    });
  }

  return new AppointmentApiError({
    status: response.status,
    errorCode: payload.errorCode ?? 'SYS_001',
    message: payload.message ?? APPOINTMENT_RESPONSE_ERROR_MESSAGE,
    retryAfterSeconds: payload.retryAfterSeconds ?? headerRetryAfter,
    fieldErrors: payload.data,
    requiresVerification: payload.requiresVerification === true,
  });
}

async function performFetch(
  input: string,
  init: RequestInit,
  unavailableMessage: string
): Promise<Response> {
  try {
    return await fetch(input, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...init,
      headers: {
        Accept: 'application/json',
        ...init.headers,
      },
    });
  } catch {
    throw new AppointmentApiError({
      status: 503,
      errorCode: 'SYS_001',
      message: unavailableMessage,
    });
  }
}

/**
 * Looks up one Appointment by `Mã lịch hẹn` plus `Số điện thoại`. The phone
 * travels only in the POST body; the BFF resolves and drops `appointmentId`.
 */
export async function lookupAppointment(
  payload: AppointmentLookupPayload
): Promise<AppointmentConfirmationData> {
  const response = await performFetch(
    buildLookupPath(payload.tenantSlug),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        appointmentCode: payload.appointmentCode,
        customerPhone: payload.customerPhone,
      }),
    },
    APPOINTMENT_CONNECTION_ERROR_MESSAGE
  );

  const body = await parseJsonOrThrow(response);
  if (!response.ok) {
    throw buildErrorFromResponse(response, body);
  }

  const parsed = appointmentConfirmationEnvelopeSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppointmentApiError({
      status: 502,
      errorCode: 'SYS_001',
      message: APPOINTMENT_RESPONSE_ERROR_MESSAGE,
    });
  }

  return parsed.data.data;
}

/**
 * Loads the confirmation projection through the current session or lookup
 * attestation. A `401` with `requiresVerification` asks the surface to verify.
 */
export async function fetchAppointmentConfirmation(
  payload: AppointmentConfirmationPayload
): Promise<AppointmentConfirmationData> {
  const response = await performFetch(
    buildConfirmationPath(payload.tenantSlug, payload.appointmentCode),
    { method: 'GET' },
    APPOINTMENT_CONNECTION_ERROR_MESSAGE
  );

  const body = await parseJsonOrThrow(response);
  if (!response.ok) {
    throw buildErrorFromResponse(response, body);
  }

  const parsed = appointmentConfirmationEnvelopeSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppointmentApiError({
      status: 502,
      errorCode: 'SYS_001',
      message: APPOINTMENT_RESPONSE_ERROR_MESSAGE,
    });
  }

  return parsed.data.data;
}

/**
 * Reveals the QR token strictly in the returned JSON response. Callers keep it
 * in React memory only; this module never touches storage or the URL.
 */
export async function revealAppointmentQr(payload: AppointmentQrRevealPayload): Promise<string> {
  const requestBody =
    payload.customerPhone === undefined ? {} : { customerPhone: payload.customerPhone };
  const response = await performFetch(
    `${buildConfirmationPath(payload.tenantSlug, payload.appointmentCode)}/qr`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    },
    APPOINTMENT_CONNECTION_ERROR_MESSAGE
  );

  const body = await parseJsonOrThrow(response);
  if (!response.ok) {
    throw buildErrorFromResponse(response, body);
  }

  const parsed = appointmentQrEnvelopeSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppointmentApiError({
      status: 502,
      errorCode: 'SYS_001',
      message: APPOINTMENT_RESPONSE_ERROR_MESSAGE,
    });
  }

  return parsed.data.data.qrToken;
}

/**
 * Resolves a Customer-facing message from any thrown Appointment call.
 */
export function resolveAppointmentErrorMessage(error: unknown): string {
  if (error instanceof AppointmentApiError) {
    return error.message.trim() || APPOINTMENT_CONNECTION_ERROR_MESSAGE;
  }
  return APPOINTMENT_CONNECTION_ERROR_MESSAGE;
}
