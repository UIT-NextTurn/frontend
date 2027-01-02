import { z } from 'zod';

import {
  CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE,
  CUSTOMER_OTP_DEFAULT_COOLDOWN_SECONDS,
  CUSTOMER_OTP_DEFAULT_EXPIRY_SECONDS,
  type CustomerSessionInspectData,
  type CustomerSessionPublic,
  customerSessionInspectResponseSchema,
  customerSessionPublicSchema,
} from '@/features/customer-auth/customer-otp.schema';
import { probeWidgetSessionCookie, widgetFetch } from '@/features/widget/widget-bff-client';
import {
  setWidgetBookingContactToken,
  setWidgetClosureToken,
} from '@/features/widget/widget-session-closure';

export interface EmailOtpSendPayload {
  tenantCode: string;
  email: string;
}

export interface EmailOtpSendResult {
  email: string;
  expiresInSeconds: number;
  resendCooldownSeconds: number;
}

export interface EmailOtpVerifyPayload {
  tenantCode: string;
  email: string;
  otp: string;
}

export interface CustomerLogoutPayload {
  tenantCode?: string;
  clearAll?: boolean;
}

export interface CustomerLogoutResult {
  loggedOut: boolean;
  scope: 'tenant' | 'all';
  tenantCode: string | null;
}

export interface CustomerAuthApiErrorOptions {
  status: number;
  errorCode: string;
  message: string;
  retryAfterSeconds?: number;
  remainingAttempts?: number;
  fieldErrors?: Record<string, string>;
}

/**
 * Typed error raised by Customer BFF authentication calls so UI components can
 * render plain Vietnamese recovery states, dynamic wait timers, and field errors.
 */
export class CustomerAuthApiError extends Error {
  readonly status: number;
  readonly errorCode: string;
  readonly retryAfterSeconds?: number;
  readonly remainingAttempts?: number;
  readonly fieldErrors?: Record<string, string>;

  constructor(options: CustomerAuthApiErrorOptions) {
    super(options.message);
    this.name = 'CustomerAuthApiError';
    this.status = options.status;
    this.errorCode = options.errorCode;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.remainingAttempts = options.remainingAttempts;
    this.fieldErrors = options.fieldErrors;
  }
}

const errorBodySchema = z.object({
  success: z.literal(false).optional(),
  errorCode: z.string().optional(),
  message: z.string().optional(),
  retryAfterSeconds: z.number().int().nonnegative().optional(),
  remainingAttempts: z.number().int().nonnegative().optional(),
  data: z.record(z.string(), z.string()).optional(),
});

const sendSuccessSchema = z.object({
  success: z.literal(true),
  data: z.object({
    email: z.string(),
    expiresInSeconds: z.number().int().positive().default(CUSTOMER_OTP_DEFAULT_EXPIRY_SECONDS),
    resendCooldownSeconds: z
      .number()
      .int()
      .positive()
      .default(CUSTOMER_OTP_DEFAULT_COOLDOWN_SECONDS),
  }),
});

const verifySuccessSchema = z.object({
  success: z.literal(true),
  data: z.object({
    status: z.literal('authenticated'),
    session: customerSessionPublicSchema,
    ephemeralToken: z.string().min(1).optional(),
    bookingContactToken: z.string().min(1).optional(),
  }),
});

const inspectSuccessSchema = z.object({
  success: z.literal(true),
  data: customerSessionInspectResponseSchema,
});

const logoutSuccessSchema = z.object({
  success: z.literal(true),
  data: z.object({
    loggedOut: z.boolean(),
    scope: z.enum(['tenant', 'all']),
    tenantCode: z.string().nullable(),
  }),
});

export function parseRetryAfterHeaderValue(
  header: string | null,
  nowMs: number = Date.now()
): number | undefined {
  if (!header) {
    return undefined;
  }
  const trimmed = header.trim();
  if (!trimmed) {
    return undefined;
  }
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return seconds > 0 ? seconds : undefined;
  }
  if (/^[-+]\d+$/.test(trimmed)) {
    return undefined;
  }
  const timestamp = Date.parse(trimmed);
  if (Number.isNaN(timestamp)) {
    return undefined;
  }
  const diffMs = timestamp - nowMs;
  return diffMs > 0 ? Math.ceil(diffMs / 1000) : undefined;
}

function parseRetrySecondsFromMessage(message: string | undefined): number | undefined {
  if (!message) {
    return undefined;
  }
  const match = message.match(/(\d+)\s*(?:seconds?|secs?|giây)(?![a-zA-Z0-9_\u00C0-\u024F])/i);
  if (!match?.[1]) {
    return undefined;
  }
  const parsed = Number(match[1]);
  return parsed > 0 ? parsed : undefined;
}

function resolveRetryAfterSeconds(
  status: number,
  bodyRetryAfter: number | undefined,
  headerRetryAfter: number | undefined,
  message: string | undefined
): number | undefined {
  if (status !== 429) {
    return bodyRetryAfter ?? headerRetryAfter;
  }

  const candidates = [
    bodyRetryAfter,
    headerRetryAfter,
    parseRetrySecondsFromMessage(message),
  ].filter(
    (value): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0
  );

  return candidates.length > 0 ? Math.max(...candidates) : undefined;
}

async function parseJsonOrThrow(response: Response, fallbackMessage: string): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new CustomerAuthApiError({
      status: response.status >= 400 ? response.status : 502,
      errorCode: 'SYS_001',
      message: fallbackMessage,
    });
  }
}

function buildErrorFromPayload(
  response: Response,
  payload: unknown,
  fallbackMessage: string
): CustomerAuthApiError {
  const parsed = errorBodySchema.safeParse(payload);
  const headerRetryAfter = parseRetryAfterHeaderValue(response.headers.get('Retry-After'));

  if (!parsed.success) {
    return new CustomerAuthApiError({
      status: response.status,
      errorCode: 'SYS_001',
      message: fallbackMessage,
      retryAfterSeconds: headerRetryAfter,
    });
  }

  return new CustomerAuthApiError({
    status: response.status,
    errorCode: parsed.data.errorCode ?? 'SYS_001',
    message: parsed.data.message ?? fallbackMessage,
    retryAfterSeconds: resolveRetryAfterSeconds(
      response.status,
      parsed.data.retryAfterSeconds,
      headerRetryAfter,
      parsed.data.message
    ),
    remainingAttempts: parsed.data.remainingAttempts,
    fieldErrors: parsed.data.data,
  });
}

/**
 * Internal parameterized helper to request a 6-digit Email OTP from a Customer BFF endpoint.
 */
export async function sendEmailOtpRequest(
  endpoint: string,
  payload: EmailOtpSendPayload
): Promise<EmailOtpSendResult> {
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new CustomerAuthApiError({
      status: 503,
      errorCode: 'SYS_001',
      message: 'Không thể kết nối đến nền tảng xác minh. Vui lòng thử lại sau.',
    });
  }

  const body = await parseJsonOrThrow(
    response,
    'Không thể gửi mã xác minh lúc này. Vui lòng thử lại sau.'
  );

  if (!response.ok) {
    throw buildErrorFromPayload(
      response,
      body,
      'Không thể gửi mã xác minh lúc này. Vui lòng thử lại sau.'
    );
  }

  const parsed = sendSuccessSchema.safeParse(body);
  if (!parsed.success) {
    throw new CustomerAuthApiError({
      status: 502,
      errorCode: 'SYS_001',
      message: 'Phản hồi gửi mã xác minh không hợp lệ. Vui lòng thử lại sau.',
    });
  }

  return parsed.data.data;
}

/**
 * Requests a 6-digit Email OTP code for a Customer on a specific Tenant.
 */
export async function sendCustomerOtp(payload: EmailOtpSendPayload): Promise<EmailOtpSendResult> {
  return sendEmailOtpRequest('/api/auth/customer/otp/send', payload);
}

/**
 * Verifies a 6-digit Email OTP code and establishes a Tenant-partitioned Customer session.
 */
export interface VerifyCustomerOtpOptions {
  widgetHostOrigin?: string;
}

export interface VerifyEmailOtpRequestOptions extends VerifyCustomerOtpOptions {
  handleWidgetClosureToken?: boolean;
}

/**
 * Internal parameterized helper to verify a 6-digit Email OTP against a Customer BFF endpoint.
 */
export async function verifyEmailOtpRequest(
  endpoint: string,
  payload: EmailOtpVerifyPayload,
  options: VerifyEmailOtpRequestOptions = {}
): Promise<CustomerSessionPublic> {
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(options.widgetHostOrigin
          ? { 'X-NextTurn-Widget-Origin': options.widgetHostOrigin }
          : {}),
      },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new CustomerAuthApiError({
      status: 503,
      errorCode: 'AUTH_011',
      message: CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE,
    });
  }

  const body = await parseJsonOrThrow(response, CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE);

  if (!response.ok) {
    throw buildErrorFromPayload(response, body, CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE);
  }

  const parsed = verifySuccessSchema.safeParse(body);
  if (!parsed.success) {
    throw new CustomerAuthApiError({
      status: 503,
      errorCode: 'AUTH_011',
      message: CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE,
    });
  }

  if (options.handleWidgetClosureToken && parsed.data.data.ephemeralToken) {
    setWidgetClosureToken(payload.tenantCode, parsed.data.data.ephemeralToken);
    await probeWidgetSessionCookie(payload.tenantCode, options.widgetHostOrigin);
  }

  if (!options.handleWidgetClosureToken && parsed.data.data.bookingContactToken) {
    setWidgetBookingContactToken(payload.tenantCode, parsed.data.data.bookingContactToken);
  }

  return parsed.data.data.session;
}

/**
 * Verifies the 6-digit Customer Email OTP and establishes a Tenant-partitioned session.
 * When invoked from the Widget fallback flow with a verified `widgetHostOrigin`,
 * stores any returned `ephemeralToken` strictly in the in-memory closure.
 */
export async function verifyCustomerOtp(
  payload: EmailOtpVerifyPayload,
  options: VerifyCustomerOtpOptions = {}
): Promise<CustomerSessionPublic> {
  return verifyEmailOtpRequest('/api/auth/customer/otp/verify', payload, {
    widgetHostOrigin: options.widgetHostOrigin,
    handleWidgetClosureToken: true,
  });
}

/**
 * Inspects the active Customer session status and `ledgerScope` for a Tenant.
 */
export async function inspectCustomerSession(
  tenantCode: string
): Promise<CustomerSessionInspectData> {
  let response: Response;
  try {
    response = await widgetFetch(
      tenantCode,
      `/api/auth/customer/session?tenantCode=${encodeURIComponent(tenantCode)}`,
      {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
        },
      }
    );
  } catch {
    throw new CustomerAuthApiError({
      status: 503,
      errorCode: 'SYS_001',
      message: 'Không thể kiểm tra phiên đăng nhập lúc này. Vui lòng thử lại sau.',
    });
  }

  const body = await parseJsonOrThrow(
    response,
    'Không thể kiểm tra phiên đăng nhập lúc này. Vui lòng thử lại sau.'
  );

  if (!response.ok) {
    throw buildErrorFromPayload(
      response,
      body,
      'Không thể kiểm tra phiên đăng nhập lúc này. Vui lòng thử lại sau.'
    );
  }

  const parsed = inspectSuccessSchema.safeParse(body);
  if (!parsed.success) {
    throw new CustomerAuthApiError({
      status: 502,
      errorCode: 'SYS_001',
      message: 'Dữ liệu phiên đăng nhập không hợp lệ.',
    });
  }

  return parsed.data.data;
}

/**
 * Signs out a Customer from one Tenant or clears all Customer sessions on the device.
 */
export async function logoutCustomerSession(
  payload: CustomerLogoutPayload = {}
): Promise<CustomerLogoutResult> {
  let response: Response;
  try {
    response = await fetch('/api/auth/customer/logout', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new CustomerAuthApiError({
      status: 503,
      errorCode: 'SYS_001',
      message: 'Không thể đăng xuất lúc này. Vui lòng thử lại sau.',
    });
  }

  const body = await parseJsonOrThrow(
    response,
    'Không thể đăng xuất lúc này. Vui lòng thử lại sau.'
  );

  if (!response.ok) {
    throw buildErrorFromPayload(
      response,
      body,
      'Không thể đăng xuất lúc này. Vui lòng thử lại sau.'
    );
  }

  const parsed = logoutSuccessSchema.safeParse(body);
  if (!parsed.success) {
    throw new CustomerAuthApiError({
      status: 502,
      errorCode: 'SYS_001',
      message: 'Phản hồi đăng xuất không hợp lệ.',
    });
  }

  return parsed.data.data;
}
