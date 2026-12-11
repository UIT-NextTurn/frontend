import { NextResponse } from 'next/server';
import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { feedbackErrorMessage } from '@/features/feedback/feedback-errors';
import { feedbackSubmitRequestSchema } from '@/features/feedback/feedback.schema';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import {
  backendErrorEnvelopeSchema,
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
} from '@/lib/bff/envelope';
import { enforceCustomerRateLimits, extractClientIp } from '@/lib/bff/rate-limit';
import { getServerEnv } from '@/lib/env';

const feedbackTokenSchema = z
  .string()
  .trim()
  .min(1)
  .max(512)
  .regex(/^[A-Za-z0-9_-]+$/);

const invalidLinkMessage = 'Liên kết đánh giá không hợp lệ.';

interface FeedbackRouteContext {
  params: Promise<{ tenantSlug: string; token: string }>;
}

interface ResolvedFeedbackRoute {
  tenantSlug: string;
  token: string;
}

/**
 * Sets the no-store and no-referrer posture shared by every feedback response.
 * The feedback token travels in the URL path, so it must never leak through a
 * Referer header or a shared cache.
 */
function withFeedbackHeaders(response: NextResponse): NextResponse {
  response.headers.set('Cache-Control', 'no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  return response;
}

function errorResponse(status: number, errorCode: string, message: string): NextResponse {
  return withFeedbackHeaders(buildBffErrorResponse(status, errorCode, message));
}

function resolveFeedbackRoute(
  context: FeedbackRouteContext
): Promise<ResolvedFeedbackRoute | NextResponse> {
  return context.params.then(({ tenantSlug: rawTenantSlug, token: rawToken }) => {
    const tenantSlug = tenantCodeSchema.safeParse(rawTenantSlug);
    if (!tenantSlug.success) {
      return errorResponse(400, 'SYS_002', 'Mã cơ sở không hợp lệ.');
    }

    const token = feedbackTokenSchema.safeParse(rawToken);
    if (!token.success) {
      return errorResponse(400, 'SYS_002', invalidLinkMessage);
    }

    return { tenantSlug: tenantSlug.data, token: token.data };
  });
}

function isErrorResponse<T>(value: T | NextResponse): value is NextResponse {
  return value instanceof NextResponse;
}

function readBackendUrl(): string | NextResponse {
  try {
    return getServerEnv().backendUrl;
  } catch {
    return errorResponse(503, 'SYS_001', 'Hệ thống đánh giá chưa sẵn sàng. Vui lòng thử lại sau.');
  }
}

async function readUpstreamPayload(upstream: Response): Promise<unknown | NextResponse> {
  try {
    return await upstream.json();
  } catch {
    return errorResponse(
      upstream.status === 503 ? 503 : 502,
      'SYS_001',
      'Phản hồi đánh giá không hợp lệ. Vui lòng thử lại sau.'
    );
  }
}

/**
 * Maps an upstream feedback failure onto a Vietnamese BFF envelope. The
 * machine error code stays in the envelope for the UI state machine, while the
 * message never contains the raw code or the token.
 */
function mapFeedbackFailure(upstream: Response, payload: unknown): NextResponse {
  const envelope = backendErrorEnvelopeSchema.safeParse(payload);
  const errorCode = envelope.success ? envelope.data.errorCode : undefined;

  return withFeedbackHeaders(
    buildMappedBackendErrorResponse(
      {
        upstreamStatus: upstream.status,
        payload,
        retryAfterHeader: upstream.headers.get('retry-after'),
      },
      { message: feedbackErrorMessage(errorCode, upstream.status) }
    )
  );
}

/**
 * Public Customer Feedback form BFF route. The browser calls this same-origin
 * handler; the handler derives `X-Tenant-Code` from the `[tenantSlug]` route
 * segment and forwards the one-time token without any credentials.
 */
export async function GET(request: Request, context: FeedbackRouteContext): Promise<NextResponse> {
  void request;
  const route = await resolveFeedbackRoute(context);
  if (isErrorResponse(route)) {
    return route;
  }

  const backendUrl = readBackendUrl();
  if (isErrorResponse(backendUrl)) {
    return backendUrl;
  }

  let upstream: Response;
  try {
    upstream = await fetch(
      `${backendUrl}/api/v1/public/feedback/${encodeURIComponent(route.token)}`,
      {
        method: 'GET',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          'X-Tenant-Code': route.tenantSlug,
        },
        credentials: 'omit',
      }
    );
  } catch {
    return errorResponse(
      503,
      'SYS_001',
      'Không thể kết nối đến hệ thống đánh giá. Vui lòng thử lại sau.'
    );
  }

  const payload = await readUpstreamPayload(upstream);
  if (isErrorResponse(payload)) {
    return payload;
  }

  if (!upstream.ok) {
    return mapFeedbackFailure(upstream, payload);
  }

  return withFeedbackHeaders(NextResponse.json(payload, { status: 200 }));
}

/**
 * Submits the CSAT rating through the same tenant-scoped BFF route after
 * enforcing CSRF protection, per-IP rate limiting, and request validation.
 */
export async function POST(request: Request, context: FeedbackRouteContext): Promise<NextResponse> {
  const csrfFailure = enforceCsrfProtection(request);
  if (csrfFailure) {
    return withFeedbackHeaders(csrfFailure);
  }

  const route = await resolveFeedbackRoute(context);
  if (isErrorResponse(route)) {
    return route;
  }

  const rateLimitFailure = enforceCustomerRateLimits([
    {
      scope: 'customer:feedback:submit',
      dimension: 'ip',
      identifier: extractClientIp(request),
      limit: 20,
      windowMs: 60_000,
    },
  ]);
  if (rateLimitFailure) {
    return withFeedbackHeaders(rateLimitFailure);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return errorResponse(400, 'SYS_002', 'Dữ liệu đánh giá không hợp lệ.');
  }

  const body = feedbackSubmitRequestSchema.safeParse(rawBody);
  if (!body.success) {
    return errorResponse(400, 'SYS_002', 'Dữ liệu đánh giá không hợp lệ.');
  }

  const backendUrl = readBackendUrl();
  if (isErrorResponse(backendUrl)) {
    return backendUrl;
  }

  let upstream: Response;
  try {
    upstream = await fetch(
      `${backendUrl}/api/v1/public/feedback/${encodeURIComponent(route.token)}`,
      {
        method: 'POST',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'X-Tenant-Code': route.tenantSlug,
        },
        body: JSON.stringify(body.data),
        credentials: 'omit',
      }
    );
  } catch {
    return errorResponse(
      503,
      'SYS_001',
      'Không thể kết nối đến hệ thống đánh giá. Vui lòng thử lại sau.'
    );
  }

  const payload = await readUpstreamPayload(upstream);
  if (isErrorResponse(payload)) {
    return payload;
  }

  if (!upstream.ok) {
    return mapFeedbackFailure(upstream, payload);
  }

  return withFeedbackHeaders(NextResponse.json(payload, { status: upstream.status }));
}
