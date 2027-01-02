import 'server-only';

import { NextResponse } from 'next/server';

import {
  backendCustomerOtpSendDataSchema,
  CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE,
  CUSTOMER_OTP_DEFAULT_COOLDOWN_SECONDS,
  CUSTOMER_OTP_DEFAULT_EXPIRY_SECONDS,
  customerOtpSendRequestSchema,
  customerOtpVerifyRequestSchema,
} from '@/features/customer-auth/customer-otp.schema';
import {
  getServerCustomerSessionForTenant,
  isDevMockOtpTokenAllowed,
  validateCustomerAuthTokenPayload,
} from '@/lib/auth/customer-session';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import {
  backendErrorEnvelopeSchema,
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
  parseBackendSuccessEnvelope,
} from '@/lib/bff/envelope';
import { resolveCustomerOtpRetryAfterHeader } from '@/lib/bff/otp-retry-after';
import { enforceCustomerRateLimits, type RateLimitRule } from '@/lib/bff/rate-limit';
import { getCustomerSessionSecretConfig, getServerEnv } from '@/lib/env';

export const SAME_SESSION_EMAIL_MESSAGE = 'Email người nhận phải khác email phiên hiện tại.';

const SEND_ENV_UNAVAILABLE_MESSAGE = 'Nền tảng xác thực chưa sẵn sàng. Vui lòng thử lại sau.';

export interface CustomerOtpSendEnvContext {
  backendUrl: string;
}

export interface CustomerOtpVerifyEnvContext {
  backendUrl: string;
  secretConfig: ReturnType<typeof getCustomerSessionSecretConfig>;
}

export type CustomerOtpGuardResult<TContext> =
  { ok: true; context: TContext } | { ok: false; response: NextResponse };

export interface CustomerOtpSendInput {
  request: Request;
  tenantCode: string;
  email: string;
}

export interface CustomerOtpSendRouteOptions {
  invalidJsonEmailMessage: string;
  beforeRateLimit?: (
    input: CustomerOtpSendInput
  ) => Promise<CustomerOtpGuardResult<CustomerOtpSendEnvContext>>;
  buildRateLimitRules: (input: CustomerOtpSendInput) => RateLimitRule[];
}

export interface CustomerOtpVerifyInput {
  request: Request;
  tenantCode: string;
  email: string;
  otp: string;
}

export interface CustomerOtpVerifySuccessContext<TWidgetState = null> {
  request: Request;
  tenantCode: string;
  email: string;
  userId: string;
  accessToken: string;
  refreshToken: string | null;
  secretConfig: ReturnType<typeof getCustomerSessionSecretConfig>;
  widgetState: TWidgetState;
}

export interface CustomerOtpVerifyRouteOptions<TWidgetState = null> {
  validateWidgetOrigin?: (
    input: CustomerOtpVerifyInput
  ) =>
    | { ok: true; state: TWidgetState }
    | { ok: false; response: NextResponse }
    | Promise<{ ok: true; state: TWidgetState } | { ok: false; response: NextResponse }>;
  beforeRateLimit?: (
    input: CustomerOtpVerifyInput
  ) => Promise<CustomerOtpGuardResult<CustomerOtpVerifyEnvContext>>;
  buildRateLimitRules: (input: CustomerOtpVerifyInput) => RateLimitRule[];
  failClosedLogPrefix: '[customer-otp-verify]' | '[booking-contact-otp-verify]';
  buildSuccessResponse: (
    context: CustomerOtpVerifySuccessContext<TWidgetState>
  ) => Promise<NextResponse>;
}

export function extractRemainingAttempts(payload: unknown): number | undefined {
  const envelope = backendErrorEnvelopeSchema.safeParse(payload);
  if (!envelope.success || !envelope.data.message) {
    return undefined;
  }

  const match = envelope.data.message.match(/Attempts remaining:\s*(\d+)/i);
  if (!match?.[1]) {
    return undefined;
  }

  const count = Number(match[1]);
  return Number.isInteger(count) && count >= 0 ? count : undefined;
}

export function buildCustomerOtpSendEnvUnavailableResponse(): NextResponse {
  return buildBffErrorResponse(503, 'SYS_001', SEND_ENV_UNAVAILABLE_MESSAGE);
}

export function buildCustomerOtpVerifyFailClosedResponse(): NextResponse {
  return buildBffErrorResponse(503, 'AUTH_011', CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE);
}

export async function rejectMatchingActiveSessionEmail(
  tenantCode: string,
  email: string,
  secretConfig: ReturnType<typeof getCustomerSessionSecretConfig>
): Promise<NextResponse | null> {
  const activeSession = await getServerCustomerSessionForTenant(tenantCode, { secretConfig });
  if (
    activeSession.status === 'authenticated' &&
    activeSession.session.verifiedEmail.toLowerCase() === email.toLowerCase()
  ) {
    return buildBffErrorResponse(400, 'SYS_002', SAME_SESSION_EMAIL_MESSAGE, {
      data: { email: SAME_SESSION_EMAIL_MESSAGE },
    });
  }

  return null;
}

export async function loadEnvAndRejectActiveSessionEmail(
  tenantCode: string,
  email: string,
  buildEnvUnavailableResponse: () => NextResponse
): Promise<CustomerOtpGuardResult<CustomerOtpVerifyEnvContext>> {
  let backendUrl: string;
  let secretConfig: ReturnType<typeof getCustomerSessionSecretConfig>;
  try {
    backendUrl = getServerEnv().backendUrl;
    secretConfig = getCustomerSessionSecretConfig();
  } catch {
    return { ok: false, response: buildEnvUnavailableResponse() };
  }

  const sameSessionFailure = await rejectMatchingActiveSessionEmail(
    tenantCode,
    email,
    secretConfig
  );
  if (sameSessionFailure) {
    return { ok: false, response: sameSessionFailure };
  }

  return { ok: true, context: { backendUrl, secretConfig } };
}

/**
 * Shared Customer Email OTP send BFF handler used by both standard Customer sign-in
 * and delegated booking-contact verification routes.
 */
export async function handleCustomerOtpSend(
  request: Request,
  options: CustomerOtpSendRouteOptions
): Promise<NextResponse> {
  const csrfFailure = enforceCsrfProtection(request, { allowEmbeddedCrossSiteIframe: true });
  if (csrfFailure) {
    return csrfFailure;
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return buildBffErrorResponse(400, 'SYS_002', 'Dữ liệu yêu cầu không hợp lệ.', {
      data: { email: options.invalidJsonEmailMessage },
    });
  }

  const parsedInput = customerOtpSendRequestSchema.safeParse(rawBody);
  if (!parsedInput.success) {
    const firstIssue = parsedInput.error.issues[0];
    const fieldName = String(firstIssue?.path[0] ?? 'email');
    const message =
      firstIssue?.code === 'unrecognized_keys'
        ? 'Chỉ hỗ trợ xác thực qua email.'
        : (firstIssue?.message ?? 'Thông tin yêu cầu không hợp lệ.');

    return buildBffErrorResponse(400, 'SYS_002', message, {
      data: { [fieldName]: message },
    });
  }

  const { tenantCode, email } = parsedInput.data;
  const input: CustomerOtpSendInput = { request, tenantCode, email };

  let backendUrl: string;
  if (options.beforeRateLimit) {
    const preRateLimit = await options.beforeRateLimit(input);
    if (!preRateLimit.ok) {
      return preRateLimit.response;
    }

    const rateLimitFailure = enforceCustomerRateLimits(options.buildRateLimitRules(input));
    if (rateLimitFailure) {
      return rateLimitFailure;
    }

    backendUrl = preRateLimit.context.backendUrl;
  } else {
    const rateLimitFailure = enforceCustomerRateLimits(options.buildRateLimitRules(input));
    if (rateLimitFailure) {
      return rateLimitFailure;
    }

    try {
      backendUrl = getServerEnv().backendUrl;
    } catch {
      return buildCustomerOtpSendEnvUnavailableResponse();
    }
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${backendUrl}/api/v1/auth/customer/otp/send`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Tenant-Code': tenantCode,
      },
      body: JSON.stringify({ email }),
    });
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Không thể kết nối đến nền tảng xác thực. Vui lòng thử lại sau.'
    );
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    const status = upstream.status === 503 ? 503 : 502;
    return buildBffErrorResponse(
      status,
      status === 503 ? 'AUTH_011' : 'SYS_001',
      'Không thể gửi mã xác minh lúc này. Vui lòng thử lại sau.'
    );
  }

  if (!upstream.ok) {
    const retryAfterHeader = resolveCustomerOtpRetryAfterHeader({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });

    return buildMappedBackendErrorResponse({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader,
    });
  }

  const successEnvelope = parseBackendSuccessEnvelope(payload);
  const otpData = successEnvelope
    ? backendCustomerOtpSendDataSchema.safeParse(successEnvelope.data)
    : null;
  if (!otpData || !otpData.success) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Phản hồi gửi mã xác minh không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  return NextResponse.json(
    {
      success: true,
      data: {
        email,
        expiresInSeconds: otpData.data.expiresInSeconds ?? CUSTOMER_OTP_DEFAULT_EXPIRY_SECONDS,
        resendCooldownSeconds:
          otpData.data.resendCooldownSeconds ?? CUSTOMER_OTP_DEFAULT_COOLDOWN_SECONDS,
      },
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}

/**
 * Shared Customer Email OTP verify BFF handler enforcing CSRF, input validation,
 * rate limits, fail-closed token checks, and parameterized post-verify session issuance.
 */
export async function handleCustomerOtpVerify<TWidgetState = null>(
  request: Request,
  options: CustomerOtpVerifyRouteOptions<TWidgetState>
): Promise<NextResponse> {
  const csrfFailure = enforceCsrfProtection(request, { allowEmbeddedCrossSiteIframe: true });
  if (csrfFailure) {
    return csrfFailure;
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return buildBffErrorResponse(400, 'SYS_002', 'Dữ liệu yêu cầu không hợp lệ.', {
      data: { otp: 'Vui lòng nhập mã xác minh.' },
    });
  }

  const parsedInput = customerOtpVerifyRequestSchema.safeParse(rawBody);
  if (!parsedInput.success) {
    const firstIssue = parsedInput.error.issues[0];
    const fieldName = String(firstIssue?.path[0] ?? 'otp');
    const message =
      firstIssue?.code === 'unrecognized_keys'
        ? 'Chỉ hỗ trợ xác thực qua email.'
        : (firstIssue?.message ?? 'Thông tin xác minh không hợp lệ.');

    return buildBffErrorResponse(400, 'SYS_002', message, {
      data: { [fieldName]: message },
    });
  }

  const { tenantCode, email, otp } = parsedInput.data;
  const input: CustomerOtpVerifyInput = { request, tenantCode, email, otp };

  let widgetState = null as TWidgetState;
  if (options.validateWidgetOrigin) {
    const widgetResult = await options.validateWidgetOrigin(input);
    if (!widgetResult.ok) {
      return widgetResult.response;
    }
    widgetState = widgetResult.state;
  }

  let envContext: CustomerOtpVerifyEnvContext;
  if (options.beforeRateLimit) {
    const preRateLimit = await options.beforeRateLimit(input);
    if (!preRateLimit.ok) {
      return preRateLimit.response;
    }

    const rateLimitFailure = enforceCustomerRateLimits(options.buildRateLimitRules(input));
    if (rateLimitFailure) {
      return rateLimitFailure;
    }

    envContext = preRateLimit.context;
  } else {
    const rateLimitFailure = enforceCustomerRateLimits(options.buildRateLimitRules(input));
    if (rateLimitFailure) {
      return rateLimitFailure;
    }

    try {
      envContext = {
        backendUrl: getServerEnv().backendUrl,
        secretConfig: getCustomerSessionSecretConfig(),
      };
    } catch {
      return buildCustomerOtpVerifyFailClosedResponse();
    }
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${envContext.backendUrl}/api/v1/auth/customer/otp/verify`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Tenant-Code': tenantCode,
      },
      body: JSON.stringify({ email, otp }),
    });
  } catch {
    return buildCustomerOtpVerifyFailClosedResponse();
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return buildCustomerOtpVerifyFailClosedResponse();
  }

  if (!upstream.ok) {
    const envelope = backendErrorEnvelopeSchema.safeParse(payload);
    const errorCode = envelope.success ? envelope.data.errorCode : undefined;
    const upstreamError = {
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    };

    if (errorCode === 'AUTH_013') {
      const remainingAttempts = extractRemainingAttempts(payload);
      return buildMappedBackendErrorResponse(upstreamError, {
        status: 400,
        message:
          remainingAttempts === undefined
            ? undefined
            : `Mã xác minh chưa đúng. Còn ${remainingAttempts} lần thử.`,
        extra: remainingAttempts === undefined ? undefined : { remainingAttempts },
      });
    }

    if (errorCode === 'AUTH_015') {
      return buildMappedBackendErrorResponse(upstreamError, {
        extra: { remainingAttempts: 0 },
      });
    }

    return buildMappedBackendErrorResponse(upstreamError);
  }

  const successEnvelope = parseBackendSuccessEnvelope(payload);
  const validation = validateCustomerAuthTokenPayload(successEnvelope?.data, {
    allowDevMockToken: isDevMockOtpTokenAllowed(),
  });
  if (!validation.ok) {
    console.error(`${options.failClosedLogPrefix} fail-closed`, {
      reason: validation.reason,
      tokenPrefix: validation.tokenPrefix,
    });
    return buildCustomerOtpVerifyFailClosedResponse();
  }

  return options.buildSuccessResponse({
    request,
    tenantCode,
    email,
    userId: validation.userId,
    accessToken: validation.accessToken,
    refreshToken: validation.refreshToken,
    secretConfig: envContext.secretConfig,
    widgetState,
  });
}
