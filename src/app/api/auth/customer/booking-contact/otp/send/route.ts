import { NextResponse } from 'next/server';

import {
  backendCustomerOtpSendDataSchema,
  CUSTOMER_OTP_DEFAULT_COOLDOWN_SECONDS,
  CUSTOMER_OTP_DEFAULT_EXPIRY_SECONDS,
  customerOtpSendRequestSchema,
} from '@/features/customer-auth/customer-otp.schema';
import { getServerCustomerSessionForTenant } from '@/lib/auth/customer-session';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import {
  backendErrorEnvelopeSchema,
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
  parseBackendSuccessEnvelope,
} from '@/lib/bff/envelope';
import { enforceCustomerRateLimits, extractClientIp } from '@/lib/bff/rate-limit';
import { getCustomerSessionSecretConfig, getServerEnv } from '@/lib/env';

const SAME_SESSION_EMAIL_MESSAGE = 'Email người nhận phải khác email phiên hiện tại.';

function extractRetrySecondsFromCooldownMessage(payload: unknown): string | null {
  const envelope = backendErrorEnvelopeSchema.safeParse(payload);
  if (!envelope.success || !envelope.data.message) {
    return null;
  }

  const match = envelope.data.message.match(/wait\s+(\d+)\s+seconds/i);
  return match?.[1] ?? null;
}

/**
 * Dispatches a 6-digit recipient Email OTP for delegated booking (`Đặt cho người khác`)
 * without touching the initiating Customer's session cookies. Rejects recipient emails
 * matching the active Tenant Customer session email.
 */
export async function POST(request: Request) {
  const csrfFailure = enforceCsrfProtection(request);
  if (csrfFailure) {
    return csrfFailure;
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return buildBffErrorResponse(400, 'SYS_002', 'Dữ liệu yêu cầu không hợp lệ.', {
      data: { email: 'Vui lòng nhập email người nhận.' },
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

  let backendUrl: string;
  let secretConfig: ReturnType<typeof getCustomerSessionSecretConfig>;
  try {
    backendUrl = getServerEnv().backendUrl;
    secretConfig = getCustomerSessionSecretConfig();
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Hệ thống xác thực chưa sẵn sàng. Vui lòng thử lại sau.'
    );
  }

  const activeSession = await getServerCustomerSessionForTenant(tenantCode, { secretConfig });
  if (
    activeSession.status === 'authenticated' &&
    activeSession.session.verifiedEmail.toLowerCase() === email.toLowerCase()
  ) {
    return buildBffErrorResponse(400, 'SYS_002', SAME_SESSION_EMAIL_MESSAGE, {
      data: { email: SAME_SESSION_EMAIL_MESSAGE },
    });
  }

  const rateLimitFailure = enforceCustomerRateLimits([
    {
      scope: 'customer:booking-contact:otp:send',
      dimension: 'ip',
      identifier: extractClientIp(request),
      limit: 20,
      windowMs: 60_000,
    },
    {
      scope: 'customer:booking-contact:otp:send',
      dimension: 'email',
      identifier: email,
      limit: 5,
      windowMs: 300_000,
    },
  ]);
  if (rateLimitFailure) {
    return rateLimitFailure;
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
      'Không thể kết nối đến hệ thống xác thực. Vui lòng thử lại sau.'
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
    const envelope = backendErrorEnvelopeSchema.safeParse(payload);
    const errorCode = envelope.success ? envelope.data.errorCode : undefined;
    let retryAfterHeader = upstream.headers.get('retry-after');
    if (!retryAfterHeader && errorCode === 'AUTH_017') {
      retryAfterHeader = extractRetrySecondsFromCooldownMessage(payload);
    }
    if (!retryAfterHeader && errorCode === 'AUTH_018') {
      retryAfterHeader = '86400';
    }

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
