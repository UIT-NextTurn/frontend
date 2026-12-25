import { NextResponse } from 'next/server';

import {
  backendCustomerOtpSendDataSchema,
  CUSTOMER_OTP_DEFAULT_COOLDOWN_SECONDS,
  CUSTOMER_OTP_DEFAULT_EXPIRY_SECONDS,
  customerOtpSendRequestSchema,
} from '@/features/customer-auth/customer-otp.schema';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import {
  backendErrorEnvelopeSchema,
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
  parseBackendSuccessEnvelope,
  parseRetryAfterSeconds,
} from '@/lib/bff/envelope';
import { CUSTOMER_RATE_LIMIT_POLICIES, enforceCustomerRateLimits } from '@/lib/bff/rate-limit';
import { getServerEnv } from '@/lib/env';

function parsePositiveSecondsValue(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.ceil(value);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) {
      const parsed = Number(trimmed);
      return parsed > 0 ? parsed : null;
    }
  }
  return null;
}

function extractStructuredRetrySeconds(payload: unknown): number | null {
  if (!payload || typeof payload !== 'object') {
    return null;
  }
  const record = payload as Record<string, unknown>;
  const directCandidate =
    parsePositiveSecondsValue(record.retryAfterSeconds) ??
    parsePositiveSecondsValue(record.cooldownSeconds);
  if (directCandidate !== null) {
    return directCandidate;
  }

  if (record.data && typeof record.data === 'object') {
    const dataRecord = record.data as Record<string, unknown>;
    return (
      parsePositiveSecondsValue(dataRecord.retryAfterSeconds) ??
      parsePositiveSecondsValue(dataRecord.cooldownSeconds)
    );
  }

  return null;
}

function extractRetrySecondsFromCooldownMessage(payload: unknown): string | null {
  const structuredSeconds = extractStructuredRetrySeconds(payload);
  if (structuredSeconds !== null) {
    return String(structuredSeconds);
  }

  const envelope = backendErrorEnvelopeSchema.safeParse(payload);
  if (!envelope.success || !envelope.data.message) {
    return null;
  }

  const match = envelope.data.message.match(
    /(\d+)\s*(?:seconds?|secs?|giây)(?![a-zA-Z0-9_\u00C0-\u024F])/i
  );
  if (!match?.[1]) {
    return null;
  }

  const parsed = Number(match[1]);
  return parsed > 0 ? String(parsed) : null;
}

/**
 * Dispatches a 6-digit Customer Email OTP via the Java backend after enforcing
 * same-origin CSRF checks, strict email-only input, and multi-dimension rate limits.
 * Deliberately strips `existingUser` from the browser payload.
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
      data: { email: 'Vui lòng nhập email.' },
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
  const rateLimitFailure = enforceCustomerRateLimits(
    CUSTOMER_RATE_LIMIT_POLICIES.otpSend(request, email)
  );
  if (rateLimitFailure) {
    return rateLimitFailure;
  }

  let backendUrl: string;
  try {
    backendUrl = getServerEnv().backendUrl;
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Nền tảng xác thực chưa sẵn sàng. Vui lòng thử lại sau.'
    );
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
    const envelope = backendErrorEnvelopeSchema.safeParse(payload);
    const errorCode = envelope.success ? envelope.data.errorCode : undefined;
    let retryAfterHeader = upstream.headers.get('retry-after');
    const parsedHeaderSeconds = parseRetryAfterSeconds(retryAfterHeader);
    const hasPositiveHeader = parsedHeaderSeconds !== undefined && parsedHeaderSeconds > 0;
    if (!hasPositiveHeader) {
      if (errorCode === 'AUTH_018') {
        retryAfterHeader = '86400';
      } else if (errorCode === 'AUTH_017' || upstream.status === 429) {
        retryAfterHeader =
          extractRetrySecondsFromCooldownMessage(payload) ??
          String(CUSTOMER_OTP_DEFAULT_COOLDOWN_SECONDS);
      }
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
