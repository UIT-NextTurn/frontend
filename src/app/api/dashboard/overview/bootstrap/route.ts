import { NextResponse } from 'next/server';
import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { getServerAuthCookies } from '@/lib/auth/session-cookies';
import {
  buildBffErrorResponse,
  mapBackendErrorEnvelope,
  type MapBackendErrorInput,
} from '@/lib/bff/envelope';
import { getServerEnv } from '@/lib/env';

const streamTokenSuccessSchema = z.object({
  success: z.literal(true),
  data: z.object({
    streamToken: z.string().trim().min(1),
  }),
});

const STREAM_SESSION_COOKIE_NAME = 'nt_stream_session';

/**
 * Resolves the browser-visible origin, honouring the reverse proxy's forwarded
 * host and protocol so the CSRF check matches the page the browser loaded.
 */
function resolveExpectedOrigin(request: Request): string {
  const requestUrl = new URL(request.url);
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  if (!forwardedHost) {
    return requestUrl.origin;
  }

  const rawProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  const protocol =
    rawProto === 'http' || rawProto === 'https' ? rawProto : requestUrl.protocol.replace(/:$/, '');

  try {
    return new URL(`${protocol}://${forwardedHost}`).origin;
  } catch {
    return requestUrl.origin;
  }
}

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
    'Không thể kết nối đến hệ thống đồng bộ. Vui lòng thử lại sau.'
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

  const { accessToken, session } = await getServerAuthCookies();
  if (!accessToken || !session) {
    return buildBffErrorResponse(
      401,
      'SYS_008',
      'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
    );
  }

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

  const tenantCode = parsedTenantCode.data;
  const commonHeaders = {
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

  if (!tokenResponse.ok) {
    return buildBackendFailureResponse({
      upstreamStatus: tokenResponse.status,
      payload: await readJsonSafely(tokenResponse),
      retryAfterHeader: tokenResponse.headers.get('retry-after'),
    });
  }

  const tokenPayload = streamTokenSuccessSchema.safeParse(await readJsonSafely(tokenResponse));
  if (!tokenPayload.success) {
    return buildInvalidSessionResponse();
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
    return buildUnavailableResponse();
  }

  if (!sessionResponse.ok) {
    return buildBackendFailureResponse({
      upstreamStatus: sessionResponse.status,
      payload: await readJsonSafely(sessionResponse),
      retryAfterHeader: sessionResponse.headers.get('retry-after'),
    });
  }

  const sessionCookies = filterStreamSessionCookies(readSetCookieHeaders(sessionResponse));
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
