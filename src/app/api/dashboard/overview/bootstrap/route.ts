import { NextResponse } from 'next/server';
import { z } from 'zod';

import type { AuthUserSummary } from '@/features/auth/auth-session.schema';
import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { clearServerSessionCookies, clearSessionCookies } from '@/lib/auth/session-cookies';
import { resolveBffSessionCookies } from '@/lib/bff/auth-token-proxy';
import {
  buildBffErrorResponse,
  mapBackendErrorEnvelope,
  type MapBackendErrorInput,
} from '@/lib/bff/envelope';
import { executeWithUnauthorizedRetry } from '@/lib/bff/portal-auth-proxy';
import { resolveRequestOrigin } from '@/lib/bff/request-origin';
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
    if (parsed.origin === 'null' || parsed.origin !== resolveRequestOrigin(request)) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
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

function isAuthorizedDashboardSession(session: AuthUserSummary): boolean {
  return (
    session.primaryRole !== 'SUPERADMIN' && tenantCodeSchema.safeParse(session.tenantCode).success
  );
}

type StreamTokenFetchResult =
  | {
      ok: true;
      status: number;
      payload: unknown;
      accessToken: string;
      tenantCode: string;
    }
  | {
      ok: false;
      status: number;
      payload: unknown;
      retryAfterHeader: string | null;
      networkError?: boolean;
    };

async function fetchStreamToken(
  backendUrl: string,
  origin: string,
  accessToken: string,
  tenantCode: string
): Promise<StreamTokenFetchResult> {
  let tokenResponse: Response;
  try {
    tokenResponse = await fetch(`${backendUrl}/api/v1/dashboard/overview/stream-token`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${accessToken}`,
        'X-Tenant-Code': tenantCode,
        Origin: origin,
      },
    });
  } catch {
    return {
      ok: false,
      status: 503,
      payload: null,
      retryAfterHeader: null,
      networkError: true,
    };
  }

  const payload = await readJsonSafely(tokenResponse);
  if (!tokenResponse.ok) {
    return {
      ok: false,
      status: tokenResponse.status,
      payload,
      retryAfterHeader: tokenResponse.headers.get('retry-after'),
    };
  }

  return {
    ok: true,
    status: tokenResponse.status,
    payload,
    accessToken,
    tenantCode,
  };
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

  const resolved = await resolveBffSessionCookies();
  if (!resolved.ok) {
    return resolved.response;
  }

  const { accessToken, session } = resolved;
  const parsedTenantCode = tenantCodeSchema.safeParse(session.tenantCode);
  if (session.primaryRole === 'SUPERADMIN' || !parsedTenantCode.success) {
    return buildBffErrorResponse(403, 'SYS_009', 'Bạn không có quyền thực hiện thao tác này.');
  }

  let backendUrl: string;
  try {
    backendUrl = getServerEnv().backendUrl;
  } catch {
    return buildUnavailableResponse();
  }

  const tokenResult = await executeWithUnauthorizedRetry({
    initialAccessToken: accessToken,
    executeInitial: () => fetchStreamToken(backendUrl, origin, accessToken, parsedTenantCode.data),
    isAuthorizedSession: isAuthorizedDashboardSession,
    executeRetry: (refreshed) =>
      fetchStreamToken(
        backendUrl,
        origin,
        refreshed.tokenData.accessToken,
        tenantCodeSchema.parse(refreshed.session.tenantCode)
      ),
  });

  if (!tokenResult.ok) {
    if (tokenResult.networkError) {
      return buildUnavailableResponse();
    }

    const failureResponse = buildBackendFailureResponse({
      upstreamStatus: tokenResult.status,
      payload: tokenResult.payload,
      retryAfterHeader: tokenResult.retryAfterHeader,
    });
    if (failureResponse.status === 401) {
      await clearServerSessionCookies();
      clearSessionCookies(failureResponse);
    }
    return failureResponse;
  }

  const tokenPayload = streamTokenSuccessSchema.safeParse(tokenResult.payload);
  if (!tokenPayload.success) {
    return buildInvalidSessionResponse();
  }

  let sessionResponse: Response;
  try {
    sessionResponse = await fetch(`${backendUrl}/api/v1/dashboard/overview/stream-session`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${tokenResult.accessToken}`,
        'X-Tenant-Code': tokenResult.tenantCode,
        Origin: origin,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ streamToken: tokenPayload.data.data.streamToken }),
    });
  } catch {
    return buildUnavailableResponse();
  }

  if (!sessionResponse.ok) {
    const failureResponse = buildBackendFailureResponse({
      upstreamStatus: sessionResponse.status,
      payload: await readJsonSafely(sessionResponse),
      retryAfterHeader: sessionResponse.headers.get('retry-after'),
    });
    if (failureResponse.status === 401) {
      await clearServerSessionCookies();
      clearSessionCookies(failureResponse);
    }
    return failureResponse;
  }

  const sessionCookies = filterStreamSessionCookies(sessionResponse.headers.getSetCookie());
  if (sessionCookies.length === 0) {
    return buildInvalidSessionResponse();
  }

  const response = new NextResponse(null, { status: 204 });
  response.headers.set('Cache-Control', 'no-store');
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
