import { widgetFetch } from '@/features/widget/widget-bff-client';

import {
  appointmentConfirmationEnvelopeSchema,
  appointmentMutationEnvelopeSchema,
  appointmentQrEnvelopeSchema,
  type AppointmentConfirmationData,
  type AppointmentPublic,
} from './appointment.schema';

export const APPOINTMENT_CONNECTION_ERROR_MESSAGE =
  'Không thể kết nối đến nền tảng tra cứu lịch hẹn. Vui lòng thử lại sau.';
export const APPOINTMENT_RESPONSE_ERROR_MESSAGE =
  'Phản hồi tra cứu lịch hẹn không hợp lệ. Vui lòng thử lại sau.';

export interface AppointmentApiErrorOptions {
  status: number;
  errorCode: string;
  message: string;
  retryAfterSeconds?: number;
  fieldErrors?: Record<string, string>;
  requiresVerification?: boolean;
  verificationPurpose?: 'qr_reveal' | 'delegated_manage';
  cancellationDeadlineHours?: number;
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
  readonly verificationPurpose?: 'qr_reveal' | 'delegated_manage';
  readonly cancellationDeadlineHours?: number;

  constructor(options: AppointmentApiErrorOptions) {
    super(options.message);
    this.name = 'AppointmentApiError';
    this.status = options.status;
    this.errorCode = options.errorCode;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.fieldErrors = options.fieldErrors;
    this.requiresVerification = options.requiresVerification === true;
    this.verificationPurpose = options.verificationPurpose;
    this.cancellationDeadlineHours = options.cancellationDeadlineHours;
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

export interface AppointmentCancelPayload extends AppointmentConfirmationPayload {
  cancellationReason?: string;
  customerPhone?: string;
}

export interface AppointmentReschedulePayload extends AppointmentConfirmationPayload {
  newSlotId: string;
  requestedProviderId?: string | null;
  clearRequestedProvider?: boolean;
  customerPhone?: string;
}

interface AppointmentErrorBody {
  success?: false;
  errorCode?: string;
  message?: string;
  retryAfterSeconds?: number;
  data?: Record<string, string>;
  requiresVerification?: boolean;
  verificationPurpose?: 'qr_reveal' | 'delegated_manage';
  cancellationDeadlineHours?: number;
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
    verificationPurpose: payload.verificationPurpose,
    cancellationDeadlineHours: payload.cancellationDeadlineHours,
  });
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
  );
}

async function performFetch(
  tenantSlug: string,
  input: string,
  init: RequestInit,
  unavailableMessage: string,
  appointmentCode?: string
): Promise<Response> {
  try {
    return await widgetFetch(
      tenantSlug,
      input,
      {
        credentials: 'same-origin',
        cache: 'no-store',
        ...init,
        headers: {
          Accept: 'application/json',
          ...init.headers,
        },
      },
      appointmentCode ? { appointmentCode } : undefined
    );
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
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
    payload.tenantSlug,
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
  payload: AppointmentConfirmationPayload,
  signal?: AbortSignal
): Promise<AppointmentConfirmationData> {
  const response = await performFetch(
    payload.tenantSlug,
    buildConfirmationPath(payload.tenantSlug, payload.appointmentCode),
    { method: 'GET', signal },
    APPOINTMENT_CONNECTION_ERROR_MESSAGE,
    payload.appointmentCode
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
    payload.tenantSlug,
    `${buildConfirmationPath(payload.tenantSlug, payload.appointmentCode)}/qr`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    },
    APPOINTMENT_CONNECTION_ERROR_MESSAGE,
    payload.appointmentCode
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
 * Formats plain Vietnamese copy for `APPT_007` deadline rejections using the
 * Tenant's `cancellationDeadlineHours` when available.
 */
export function formatDeadlineExceededMessage(cancellationDeadlineHours?: number): string {
  if (
    typeof cancellationDeadlineHours === 'number' &&
    Number.isFinite(cancellationDeadlineHours) &&
    cancellationDeadlineHours >= 0
  ) {
    return `Đã quá thời hạn thay đổi lịch hẹn (trước giờ hẹn ít nhất ${cancellationDeadlineHours} giờ). Vui lòng liên hệ trực tiếp cơ sở.`;
  }
  return 'Đã quá thời hạn hủy hoặc đổi lịch hẹn theo quy định của cơ sở. Vui lòng liên hệ trực tiếp cơ sở.';
}

/**
 * Cancels an Appointment through the BFF (`POST .../cancel`). Blank reasons are
 * handled server-side without exposing the forced-reason backend rule.
 */
export async function cancelAppointment(
  payload: AppointmentCancelPayload
): Promise<AppointmentPublic> {
  const requestBody: Record<string, unknown> = {};
  if (payload.cancellationReason !== undefined) {
    requestBody.cancellationReason = payload.cancellationReason;
  }
  if (payload.customerPhone !== undefined) {
    requestBody.customerPhone = payload.customerPhone;
  }

  const response = await performFetch(
    payload.tenantSlug,
    `${buildConfirmationPath(payload.tenantSlug, payload.appointmentCode)}/cancel`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    },
    APPOINTMENT_CONNECTION_ERROR_MESSAGE,
    payload.appointmentCode
  );

  const body = await parseJsonOrThrow(response);
  if (!response.ok) {
    throw buildErrorFromResponse(response, body);
  }

  const parsed = appointmentMutationEnvelopeSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppointmentApiError({
      status: 502,
      errorCode: 'SYS_001',
      message: APPOINTMENT_RESPONSE_ERROR_MESSAGE,
    });
  }

  return parsed.data.data.appointment;
}

/**
 * Reschedules an Appointment through the BFF (`PUT .../reschedule`) without
 * prior `Slot Holding`, preserving, replacing, or explicitly clearing
 * `requestedProviderId`.
 */
export async function rescheduleAppointment(
  payload: AppointmentReschedulePayload
): Promise<AppointmentPublic> {
  const requestBody: Record<string, unknown> = {
    newSlotId: payload.newSlotId,
  };
  if (payload.requestedProviderId !== undefined) {
    requestBody.requestedProviderId = payload.requestedProviderId;
  }
  if (payload.clearRequestedProvider !== undefined) {
    requestBody.clearRequestedProvider = payload.clearRequestedProvider;
  }
  if (payload.customerPhone !== undefined) {
    requestBody.customerPhone = payload.customerPhone;
  }

  const response = await performFetch(
    payload.tenantSlug,
    `${buildConfirmationPath(payload.tenantSlug, payload.appointmentCode)}/reschedule`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    },
    APPOINTMENT_CONNECTION_ERROR_MESSAGE,
    payload.appointmentCode
  );

  const body = await parseJsonOrThrow(response);
  if (!response.ok) {
    throw buildErrorFromResponse(response, body);
  }

  const parsed = appointmentMutationEnvelopeSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppointmentApiError({
      status: 502,
      errorCode: 'SYS_001',
      message: APPOINTMENT_RESPONSE_ERROR_MESSAGE,
    });
  }

  return parsed.data.data.appointment;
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
