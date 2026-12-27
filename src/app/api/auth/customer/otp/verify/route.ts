import { NextResponse } from 'next/server';

import {
  CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE,
  customerOtpVerifyRequestSchema,
} from '@/features/customer-auth/customer-otp.schema';
import {
  getServerCustomerSessionStore,
  isDevMockOtpTokenAllowed,
  toPublicCustomerSession,
  upsertCustomerTenantSession,
  validateCustomerAuthTokenPayload,
} from '@/lib/auth/customer-session';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import {
  backendErrorEnvelopeSchema,
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
  parseBackendSuccessEnvelope,
} from '@/lib/bff/envelope';
import { CUSTOMER_RATE_LIMIT_POLICIES, enforceCustomerRateLimits } from '@/lib/bff/rate-limit';
import { getCustomerSessionSecretConfig, getServerEnv } from '@/lib/env';
import { resolveWidgetTenantConfig } from '@/lib/widget/widget-config';
import { isWidgetOriginAllowed, normalizeWidgetOrigin } from '@/lib/widget/widget-origin';
import { setWidgetSessionCookie, signWidgetSessionToken } from '@/lib/widget/widget-session';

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
 * Verifies a 6-digit Customer Email OTP via the Java backend, fails closed on
 * `mock-keycloak-*` tokens or missing `userId`, and establishes a Tenant-partitioned
 * Customer session isolated from Tenant Staff OIDC cookies.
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
  const rawWidgetOrigin = request.headers.get('x-nextturn-widget-origin')?.trim() ?? '';
  let verifiedWidgetOrigin: string | null = null;
  if (rawWidgetOrigin) {
    const widgetConfig = resolveWidgetTenantConfig(tenantCode);
    const normalizedWidgetOrigin = normalizeWidgetOrigin(rawWidgetOrigin);
    if (
      !widgetConfig.ok ||
      !normalizedWidgetOrigin ||
      !isWidgetOriginAllowed(normalizedWidgetOrigin, widgetConfig.config.allowedOrigins)
    ) {
      return buildBffErrorResponse(
        403,
        'WIDGET_ORIGIN_UNTRUSTED',
        'Tên miền trang chủ chưa được cấp quyền nhúng tiện ích.'
      );
    }
    verifiedWidgetOrigin = normalizedWidgetOrigin;
  }

  const rateLimitFailure = enforceCustomerRateLimits(
    CUSTOMER_RATE_LIMIT_POLICIES.otpVerify(request, email, `${tenantCode}:${email}:${otp}`)
  );
  if (rateLimitFailure) {
    return rateLimitFailure;
  }

  let backendUrl: string;
  let secretConfig: ReturnType<typeof getCustomerSessionSecretConfig>;
  try {
    backendUrl = getServerEnv().backendUrl;
    secretConfig = getCustomerSessionSecretConfig();
  } catch {
    return buildBffErrorResponse(503, 'AUTH_011', CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE);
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
    console.error('[customer-otp-verify] fail-closed', {
      reason: validation.reason,
      tokenPrefix: validation.tokenPrefix,
    });
    return buildBffErrorResponse(503, 'AUTH_011', CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE);
  }

  const existingStore = await getServerCustomerSessionStore(secretConfig);
  const previousTenantSession = Object.prototype.hasOwnProperty.call(
    existingStore.sessionsByTenant,
    tenantCode
  )
    ? existingStore.sessionsByTenant[tenantCode]
    : undefined;
  const preservedPhone =
    previousTenantSession &&
    previousTenantSession.userId === validation.userId &&
    previousTenantSession.verifiedEmail === email
      ? previousTenantSession.claimedPhone
      : undefined;

  const cookieStaging = new NextResponse(null);
  const { session } = await upsertCustomerTenantSession(cookieStaging, {
    existingStore,
    tenantCode,
    userId: validation.userId,
    verifiedEmail: email,
    claimedPhone: preservedPhone,
    accessToken: validation.accessToken,
    refreshToken: validation.refreshToken,
    secretConfig,
  });

  const widgetToken = verifiedWidgetOrigin
    ? (
        await signWidgetSessionToken(
          {
            tenantCode,
            userId: validation.userId,
            externalMemberId: `otp:${validation.userId}`,
            fullName: email,
            email,
            phoneNumber: preservedPhone ?? '',
            originDomain: verifiedWidgetOrigin,
          },
          secretConfig
        )
      ).token
    : null;

  const response = NextResponse.json(
    {
      success: true,
      data: {
        status: 'authenticated',
        session: toPublicCustomerSession(session),
        ...(widgetToken ? { ephemeralToken: widgetToken } : {}),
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
  if (widgetToken) {
    setWidgetSessionCookie(response, widgetToken);
  }

  return response;
}
