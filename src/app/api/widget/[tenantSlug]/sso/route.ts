import { NextResponse } from 'next/server';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import {
  validateCustomerAuthTokenPayload,
  isDevMockOtpTokenAllowed,
} from '@/lib/auth/customer-session';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import {
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
  mapBackendErrorEnvelope,
  parseBackendSuccessEnvelope,
} from '@/lib/bff/envelope';
import { enforceCustomerRateLimits, extractClientIp } from '@/lib/bff/rate-limit';
import { getCustomerSessionSecretConfig, getServerEnv } from '@/lib/env';
import { fetchWidgetTenantPublicConfig } from '@/lib/widget/widget-config';
import {
  setWidgetSessionCookie,
  signWidgetSessionToken,
  toPublicWidgetSession,
} from '@/lib/widget/widget-session';
import { verifyWidgetSsoRequestPayload } from '@/lib/widget/widget-signature';

const WIDGET_UNAVAILABLE_MESSAGE =
  'Không thể kết nối phiên tài khoản lúc này. Vui lòng thử lại sau.';

const BACKEND_TO_WIDGET_ERROR_CODE: Readonly<Record<string, string>> = {
  AUTH_004: 'WIDGET_TENANT_INACTIVE',
  AUTH_011: 'WIDGET_BACKEND_UNAVAILABLE',
  AUTH_016: 'WIDGET_USER_BLOCKED',
  AUTH_019: 'WIDGET_KEY_INVALID',
  AUTH_020: 'WIDGET_ORIGIN_UNTRUSTED',
  AUTH_021: 'WIDGET_SIGNATURE_INVALID',
  AUTH_022: 'WIDGET_SIGNATURE_EXPIRED',
  AUTH_024: 'WIDGET_NONCE_REPLAYED',
  SYS_002: 'WIDGET_VALIDATION_FAILED',
};

export interface WidgetRouteContext {
  params: Promise<{ tenantSlug: string }>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validates the 8-field Business Widget SSO payload and host/origin trust against
 * DB-backed public Widget configuration, forwards all 8 fields and original signature
 * verbatim to the Java backend (which verifies HMAC and Valkey single-use nonces),
 * maps `409 AUTH_024` replays to `409 WIDGET_NONCE_REPLAYED`, fails closed on
 * `mock-keycloak-*` or missing `userId`, and mints `nt_widget_session` + `ephemeralToken`.
 */
export async function POST(request: Request, context: WidgetRouteContext) {
  const csrfFailure = enforceCsrfProtection(request, { allowEmbeddedCrossSiteIframe: true });
  if (csrfFailure) {
    return csrfFailure;
  }

  const { tenantSlug } = await context.params;
  const parsedTenant = tenantCodeSchema.safeParse(tenantSlug);
  if (!parsedTenant.success) {
    return buildBffErrorResponse(
      400,
      'WIDGET_VALIDATION_FAILED',
      parsedTenant.error.issues[0]?.message ?? 'Mã cơ sở không hợp lệ.'
    );
  }
  const tenantCode = parsedTenant.data;

  const rateLimitFailure = enforceCustomerRateLimits([
    {
      scope: 'widget:sso',
      dimension: 'ip',
      identifier: extractClientIp(request),
      limit: 30,
      windowMs: 60_000,
    },
  ]);
  if (rateLimitFailure) {
    return rateLimitFailure;
  }

  let backendUrl: string;
  let secretConfig: ReturnType<typeof getCustomerSessionSecretConfig>;
  try {
    backendUrl = getServerEnv().backendUrl;
    secretConfig = getCustomerSessionSecretConfig();
  } catch {
    return buildBffErrorResponse(503, 'WIDGET_BACKEND_UNAVAILABLE', WIDGET_UNAVAILABLE_MESSAGE);
  }

  const configResult = await fetchWidgetTenantPublicConfig(tenantCode);
  if (!configResult.ok) {
    if (
      configResult.reason === 'backend_unavailable' ||
      configResult.reason === 'missing_env' ||
      configResult.reason === 'malformed_json'
    ) {
      return buildBffErrorResponse(503, 'WIDGET_BACKEND_UNAVAILABLE', WIDGET_UNAVAILABLE_MESSAGE);
    }

    if (configResult.reason === 'tenant_inactive') {
      return buildBffErrorResponse(
        403,
        'WIDGET_TENANT_INACTIVE',
        'Cơ sở hiện chưa sẵn sàng hoạt động.'
      );
    }

    return buildBffErrorResponse(
      401,
      'WIDGET_KEY_INVALID',
      'Mã tích hợp không hợp lệ. Vui lòng kiểm tra lại cấu hình.'
    );
  }

  if (!configResult.config.configured || !configResult.config.widgetApiKey) {
    return buildBffErrorResponse(
      401,
      'WIDGET_KEY_INVALID',
      'Mã tích hợp không hợp lệ. Vui lòng kiểm tra lại cấu hình.'
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return buildBffErrorResponse(400, 'WIDGET_VALIDATION_FAILED', 'Dữ liệu yêu cầu không hợp lệ.');
  }

  if (!isRecord(rawBody)) {
    return buildBffErrorResponse(400, 'WIDGET_VALIDATION_FAILED', 'Dữ liệu yêu cầu không hợp lệ.');
  }

  const verification = verifyWidgetSsoRequestPayload({
    hostOrigin: rawBody.hostOrigin,
    payload: rawBody.payload,
    expectedWidgetApiKey: configResult.config.widgetApiKey,
    allowedOrigins: configResult.config.allowedOrigins,
  });

  if (!verification.ok) {
    return buildBffErrorResponse(verification.status, verification.errorCode, verification.message);
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${backendUrl}/api/v1/auth/customer/widget/sso`, {
      method: 'POST',
      cache: 'no-store',
      credentials: 'omit',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Widget-Key': verification.normalized.widgetApiKey,
      },
      body: JSON.stringify({
        widgetApiKey: verification.normalized.widgetApiKey,
        externalMemberId: verification.normalized.externalMemberId,
        email: verification.normalized.email,
        phoneNumber: verification.normalized.phoneNumber,
        fullName: verification.normalized.fullName,
        timestamp: verification.normalized.timestamp,
        originDomain: verification.normalized.originDomain,
        nonce: verification.normalized.nonce,
        signature: verification.signature,
      }),
    });
  } catch {
    return buildBffErrorResponse(503, 'WIDGET_BACKEND_UNAVAILABLE', WIDGET_UNAVAILABLE_MESSAGE);
  }

  let upstreamPayload: unknown;
  try {
    upstreamPayload = await upstream.json();
  } catch {
    return buildBffErrorResponse(503, 'WIDGET_BACKEND_UNAVAILABLE', WIDGET_UNAVAILABLE_MESSAGE);
  }

  if (!upstream.ok) {
    const upstreamInput = {
      upstreamStatus: upstream.status,
      payload: upstreamPayload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    };
    const mapped = mapBackendErrorEnvelope(upstreamInput);
    const widgetErrorCode =
      BACKEND_TO_WIDGET_ERROR_CODE[mapped.errorCode] ?? 'WIDGET_BACKEND_UNAVAILABLE';
    return buildMappedBackendErrorResponse(upstreamInput, {
      errorCode: widgetErrorCode,
      status: widgetErrorCode === 'WIDGET_BACKEND_UNAVAILABLE' ? 503 : mapped.status,
      ...(widgetErrorCode === 'WIDGET_NONCE_REPLAYED' ? { extra: { retryable: true } } : {}),
    });
  }

  const successEnvelope = parseBackendSuccessEnvelope(upstreamPayload);
  const tokenValidation = validateCustomerAuthTokenPayload(successEnvelope?.data, {
    allowDevMockToken: isDevMockOtpTokenAllowed(),
  });
  if (!tokenValidation.ok) {
    console.error('[widget-sso] fail-closed', {
      tenantCode,
      reason: tokenValidation.reason,
      tokenPrefix: tokenValidation.tokenPrefix,
    });
    return buildBffErrorResponse(503, 'WIDGET_BACKEND_UNAVAILABLE', WIDGET_UNAVAILABLE_MESSAGE);
  }

  const { token, session } = await signWidgetSessionToken(
    {
      tenantCode,
      userId: tokenValidation.userId,
      externalMemberId: verification.normalized.externalMemberId,
      fullName: verification.normalized.fullName,
      email: verification.normalized.email,
      phoneNumber: verification.normalized.phoneNumber,
      originDomain: verification.normalized.originDomain,
    },
    secretConfig
  );

  const response = NextResponse.json(
    {
      success: true,
      data: {
        session: toPublicWidgetSession(session),
        ephemeralToken: token,
      },
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    }
  );

  setWidgetSessionCookie(response, token);

  return response;
}
