import { NextResponse } from 'next/server';
import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import {
  clearSessionCookies,
  getServerAuthCookies,
  isJwtExpired,
  setSessionCookies,
} from '@/lib/auth/session-cookies';
import { refreshServerSession, type RefreshServerSessionSuccess } from '@/lib/bff/auth-token-proxy';
import {
  buildBffErrorResponse,
  mapBackendErrorEnvelope,
  type MapBackendErrorInput,
} from '@/lib/bff/envelope';
import { resolveExpectedOrigin } from '@/lib/bff/expected-origin';
import { getServerEnv } from '@/lib/env';

const streamTokenSuccessSchema = z.object({
  success: z.literal(true),
  data: z.object({
    streamToken: z.string().trim().min(1),
  }),
});

const STREAM_SESSION_COOKIE_NAME = 'nt_stream_session';

/**
 * Accepts only an exact same-origin `Origin` header. A missing, malformed, or
 * cross-origin value is rejected before any backend call.
 */
function readSameOrigin(request: Request): string | null {
  const rawOrigin = request.headers.get('origin');
  if (!rawOrigin) {
    return null;
  }

  try {
    const parsed = new URL(rawOrigin.trim());
    if (parsed.origin === 'null' || parsed.origin !== resolveExpectedOrigin(request)) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Reads every `Set-Cookie` header the runtime exposes, including runtimes that
 * only return the first cookie through `Headers.get`.
 */
function readSetCookieHeaders(response: Response): string[] {
  if (typeof response.headers.getSetCookie === 'function') {
    return response.headers.getSetCookie();
  }

  const single = response.headers.get('set-cookie');
  return single ? [single] : [];
}

function filterStreamSessionCookies(setCookies: string[]): string[] {
  return setCookies.filter((cookie) =>
    cookie.trimStart().startsWith(`${STREAM_SESSION_COOKIE_NAME}=`)
  );
}

function buildUnavailableResponse(): NextResponse {
  return buildBffErrorResponse(
    503,
    'SYS_001',
    'Không thể kết nối đến nền tảng đồng bộ. Vui lòng thử lại sau.'
  );
}

function buildInvalidSessionResponse(): NextResponse {
  return buildBffErrorResponse(
    502,
    'SYS_001',
    'Không thể khởi tạo phiên đồng bộ trực tiếp. Vui lòng thử lại.'
  );
}

/**
 * Maps an upstream failure without forwarding its `data` map. The bootstrap
 * response must never echo any part of the stream-token exchange back to the
 * browser, even from an unexpected error payload.
 */
function buildBackendFailureResponse(input: MapBackendErrorInput): NextResponse {
  const mapped = mapBackendErrorEnvelope(input);
  const response = buildBffErrorResponse(mapped.status, mapped.errorCode, mapped.message);
  if (mapped.retryAfterSeconds !== undefined) {
    response.headers.set('Retry-After', String(mapped.retryAfterSeconds));
  }
  return response;
}

/**
 * Tenant Dashboard SSE bootstrap. The browser sends its same-origin `POST` with
 * the staff session cookies; this handler mints a 30-second single-use
 * `streamToken`, exchanges it through the JSON-body `stream-session` endpoint,
 * and forwards only the backend `nt_stream_session` cookie. The browser never
 * receives the token.
 */
export async function POST(request: Request) {
  const origin = readSameOrigin(request);
  if (!origin) {
    return buildBffErrorResponse(403, 'SYS_009', 'Bạn không có quyền thực hiện thao tác này.');
  }

  const authCookies = await getServerAuthCookies();
  let accessToken = authCookies.accessToken;
  let session = authCookies.session;
  const { refreshToken } = authCookies;
  let refreshedSession: RefreshServerSessionSuccess | null = null;

  if ((!accessToken || isJwtExpired(accessToken) || !session) && refreshToken) {
    const refreshed = await refreshServerSession(refreshToken);
    if (!refreshed.ok) {
      if (refreshed.shouldClearCookies) {
        const response = buildBffErrorResponse(
          401,
          'SYS_008',
          'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
        );
        clearSessionCookies(response);
        return response;
      }
      return buildUnavailableResponse();
    }

    refreshedSession = refreshed;
    accessToken = refreshed.tokenData.accessToken;
    session = refreshed.session;
  }

  if (!accessToken || !session) {
    return buildBffErrorResponse(
      401,
      'SYS_008',
      'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
    );
  }

  const parsedTenantCode = tenantCodeSchema.safeParse(session.tenantCode);
  if (session.primaryRole === 'SUPERADMIN' || !parsedTenantCode.success) {
    const response = buildBffErrorResponse(
      403,
      'SYS_009',
      'Bạn không có quyền thực hiện thao tác này.'
    );
    if (refreshedSession) {
      setSessionCookies(response, refreshedSession.tokenData, refreshedSession.session);
    }
    return response;
  }

  let backendUrl: string;
  try {
    backendUrl = getServerEnv().backendUrl;
  } catch {
    return buildUnavailableResponse();
  }

  let tenantCode = parsedTenantCode.data;
  let commonHeaders = {
    Accept: 'application/json',
    Authorization: `Bearer ${accessToken}`,
    'X-Tenant-Code': tenantCode,
    Origin: origin,
  };

  let tokenResponse: Response;
  try {
    tokenResponse = await fetch(`${backendUrl}/api/v1/dashboard/overview/stream-token`, {
      method: 'POST',
      cache: 'no-store',
      headers: commonHeaders,
    });
  } catch {
    return buildUnavailableResponse();
  }

  if (tokenResponse.status === 401 && !refreshedSession && refreshToken) {
    const refreshed = await refreshServerSession(refreshToken);
    if (!refreshed.ok) {
      const failureResponse = buildBackendFailureResponse({
        upstreamStatus: tokenResponse.status,
        payload: await readJsonSafely(tokenResponse),
        retryAfterHeader: tokenResponse.headers.get('retry-after'),
      });
      if (refreshed.shouldClearCookies) {
        clearSessionCookies(failureResponse);
      }
      return failureResponse;
    }

    refreshedSession = refreshed;
    const retriedTenantCode = tenantCodeSchema.safeParse(refreshed.session.tenantCode);
    if (refreshed.session.primaryRole === 'SUPERADMIN' || !retriedTenantCode.success) {
      const forbiddenResponse = buildBffErrorResponse(
        403,
        'SYS_009',
        'Bạn không có quyền thực hiện thao tác này.'
      );
      setSessionCookies(forbiddenResponse, refreshed.tokenData, refreshed.session);
      return forbiddenResponse;
    }

    accessToken = refreshed.tokenData.accessToken;
    tenantCode = retriedTenantCode.data;
    commonHeaders = {
      Accept: 'application/json',
      Authorization: `Bearer ${accessToken}`,
      'X-Tenant-Code': tenantCode,
      Origin: origin,
    };

    try {
      tokenResponse = await fetch(`${backendUrl}/api/v1/dashboard/overview/stream-token`, {
        method: 'POST',
        cache: 'no-store',
        headers: commonHeaders,
      });
    } catch {
      const unavailableResponse = buildUnavailableResponse();
      setSessionCookies(unavailableResponse, refreshedSession.tokenData, refreshedSession.session);
      return unavailableResponse;
    }
  }

  if (!tokenResponse.ok) {
    const failureResponse = buildBackendFailureResponse({
      upstreamStatus: tokenResponse.status,
      payload: await readJsonSafely(tokenResponse),
      retryAfterHeader: tokenResponse.headers.get('retry-after'),
    });
    if (refreshedSession) {
      setSessionCookies(failureResponse, refreshedSession.tokenData, refreshedSession.session);
    }
    return failureResponse;
  }

  const tokenPayload = streamTokenSuccessSchema.safeParse(await readJsonSafely(tokenResponse));
  if (!tokenPayload.success) {
    const invalidResponse = buildInvalidSessionResponse();
    if (refreshedSession) {
      setSessionCookies(invalidResponse, refreshedSession.tokenData, refreshedSession.session);
    }
    return invalidResponse;
  }

  let sessionResponse: Response;
  try {
    sessionResponse = await fetch(`${backendUrl}/api/v1/dashboard/overview/stream-session`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        ...commonHeaders,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ streamToken: tokenPayload.data.data.streamToken }),
    });
  } catch {
    const unavailableResponse = buildUnavailableResponse();
    if (refreshedSession) {
      setSessionCookies(unavailableResponse, refreshedSession.tokenData, refreshedSession.session);
    }
    return unavailableResponse;
  }

  if (!sessionResponse.ok) {
    const failureResponse = buildBackendFailureResponse({
      upstreamStatus: sessionResponse.status,
      payload: await readJsonSafely(sessionResponse),
      retryAfterHeader: sessionResponse.headers.get('retry-after'),
    });
    if (refreshedSession) {
      setSessionCookies(failureResponse, refreshedSession.tokenData, refreshedSession.session);
    }
    return failureResponse;
  }

  const sessionCookies = filterStreamSessionCookies(readSetCookieHeaders(sessionResponse));
  if (sessionCookies.length === 0) {
    const invalidResponse = buildInvalidSessionResponse();
    if (refreshedSession) {
      setSessionCookies(invalidResponse, refreshedSession.tokenData, refreshedSession.session);
    }
    return invalidResponse;
  }

  const response = new NextResponse(null, { status: 204 });
  response.headers.set('Cache-Control', 'no-store');
  if (refreshedSession) {
    setSessionCookies(response, refreshedSession.tokenData, refreshedSession.session);
  }
  for (const cookie of sessionCookies) {
    response.headers.append('Set-Cookie', cookie);
  }

  return response;
}

async function readJsonSafely(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}
