import { NextResponse } from 'next/server';

import {
  CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE,
  customerOtpVerifyRequestSchema,
} from '@/features/customer-auth/customer-otp.schema';
import {
  issueBookingContactAssertion,
  toPublicBookingContactSession,
} from '@/lib/auth/booking-contact-assertion';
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
import { enforceCustomerRateLimits, extractClientIp } from '@/lib/bff/rate-limit';
import { getCustomerSessionSecretConfig, getServerEnv } from '@/lib/env';

const SAME_SESSION_EMAIL_MESSAGE = 'Email người nhận phải khác email phiên hiện tại.';

function extractRemainingAttempts(payload: unknown): number | undefined {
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

/**
 * Verifies a 6-digit recipient Email OTP via the Java backend, fails closed on
 * `mock-keycloak-*` tokens or missing `userId`, and mints a 15-minute single-use
 * `nt_booking_contact` cookie while leaving all `nt_customer_*` cookies untouched.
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

  let backendUrl: string;
  let secretConfig: ReturnType<typeof getCustomerSessionSecretConfig>;
  try {
    backendUrl = getServerEnv().backendUrl;
    secretConfig = getCustomerSessionSecretConfig();
  } catch {
    return buildBffErrorResponse(503, 'AUTH_011', CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE);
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
      scope: 'customer:booking-contact:otp:verify',
      dimension: 'ip',
      identifier: extractClientIp(request),
      limit: 30,
      windowMs: 60_000,
    },
    {
      scope: 'customer:booking-contact:otp:verify',
      dimension: 'email',
      identifier: email,
      limit: 10,
      windowMs: 300_000,
    },
    {
      scope: 'customer:booking-contact:otp:verify',
      dimension: 'code',
      identifier: `${tenantCode}:${email}:${otp}`,
      limit: 5,
      windowMs: 300_000,
    },
  ]);
  if (rateLimitFailure) {
    return rateLimitFailure;
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${backendUrl}/api/v1/auth/customer/otp/verify`, {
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
    return buildBffErrorResponse(503, 'AUTH_011', CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE);
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return buildBffErrorResponse(503, 'AUTH_011', CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE);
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
    console.error('[booking-contact-otp-verify] fail-closed', {
      reason: validation.reason,
      tokenPrefix: validation.tokenPrefix,
    });
    return buildBffErrorResponse(503, 'AUTH_011', CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE);
  }

  const cookieStaging = new NextResponse(null);
  const assertion = await issueBookingContactAssertion(cookieStaging, {
    tenantCode,
    userId: validation.userId,
    verifiedEmail: email,
    secretConfig,
  });

  const response = NextResponse.json(
    {
      success: true,
      data: {
        status: 'authenticated',
        session: toPublicBookingContactSession(assertion),
      },
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    }
  );

  for (const setCookieHeader of cookieStaging.headers.getSetCookie()) {
    response.headers.append('Set-Cookie', setCookieHeader);
  }

  return response;
}
