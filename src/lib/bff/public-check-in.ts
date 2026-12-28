import 'server-only';

import type { NextResponse } from 'next/server';

import {
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
  mapBackendErrorEnvelope,
  type MappedBackendError,
  parseBackendSuccessEnvelope,
} from '@/lib/bff/envelope';
import {
  buildPublicJsonResponse,
  type PublicBackendUpstreamFailure,
} from '@/lib/bff/public-backend-proxy';
import { projectPublicTicketResponse } from '@/lib/bff/public-projections';
import {
  assertIssuedTicketReceptionPoint,
  type AssertIssuedTicketReceptionPointOptions,
  enforceReceptionPointToken,
  type ReceptionPointGuardResult,
} from '@/lib/bff/reception-guard';

/**
 * Canonical Vietnamese recovery copy for Reception Point check-in error codes
 * shared across `check-in/resolve`, `check-in/appointment`, and
 * `check-in/walk-in`.
 */
export const PUBLIC_CHECKIN_ERROR_MESSAGES = {
  CHECKIN_005: 'Mã QR điểm tiếp đón đã hết hạn. Vui lòng quét lại mã mới nhất tại quầy.',
  CHECKIN_003:
    'Điểm tiếp đón hiện đang tạm ngưng. Vui lòng thử lại sau hoặc nhờ nhân viên quầy hỗ trợ.',
  CHECKIN_004: 'Mã QR điểm tiếp đón không hợp lệ. Vui lòng quét lại mã tại quầy.',
  CHECKIN_001: 'Mã QR điểm tiếp đón không hợp lệ. Vui lòng quét lại mã tại quầy.',
} as const;

export type PublicCheckInRouteErrorMapper = (
  mapped: MappedBackendError,
  failure: PublicBackendUpstreamFailure
) => NextResponse | null;

/**
 * Maps an upstream Reception Point check-in failure onto canonical Vietnamese
 * recovery copy for `CHECKIN_005`, `CHECKIN_003`, `CHECKIN_004`, and
 * `CHECKIN_001`, then runs an optional route-specific domain error mapper
 * before falling back to `buildMappedBackendErrorResponse`.
 */
export function mapPublicCheckInErrorResponse(
  failure: PublicBackendUpstreamFailure,
  mapRouteError?: PublicCheckInRouteErrorMapper
): NextResponse {
  const mapped = mapBackendErrorEnvelope(failure);

  if (mapped.errorCode === 'CHECKIN_005') {
    return buildBffErrorResponse(400, 'CHECKIN_005', PUBLIC_CHECKIN_ERROR_MESSAGES.CHECKIN_005);
  }

  if (mapped.errorCode === 'CHECKIN_003') {
    return buildBffErrorResponse(400, 'CHECKIN_003', PUBLIC_CHECKIN_ERROR_MESSAGES.CHECKIN_003);
  }

  if (mapped.errorCode === 'CHECKIN_004' || mapped.errorCode === 'CHECKIN_001') {
    return buildBffErrorResponse(
      mapped.status,
      mapped.errorCode,
      PUBLIC_CHECKIN_ERROR_MESSAGES[mapped.errorCode]
    );
  }

  if (mapRouteError) {
    const routeResponse = mapRouteError(mapped, failure);
    if (routeResponse) {
      return routeResponse;
    }
  }

  return buildMappedBackendErrorResponse(failure);
}

/**
 * Extracts `receptionQrToken` from an unvalidated JSON request body and runs
 * `enforceReceptionPointToken` before Zod body schema validation.
 */
export function enforceReceptionPointTokenFromBody(rawBody: unknown): ReceptionPointGuardResult {
  const rawToken =
    typeof rawBody === 'object' && rawBody !== null
      ? (rawBody as Record<string, unknown>).receptionQrToken
      : undefined;
  return enforceReceptionPointToken(rawToken);
}

/**
 * Unwraps an issued Queue Ticket response from a Reception Point check-in
 * endpoint, records non-blocking Reception Point telemetry, strips PII via
 * `projectPublicTicketResponse`, and wraps the result with `Cache-Control: no-store`.
 */
export function buildIssuedPublicTicketResponse(
  payload: unknown,
  options: AssertIssuedTicketReceptionPointOptions
): NextResponse {
  const envelope = parseBackendSuccessEnvelope(payload);
  const rawTicket = envelope ? envelope.data : payload;

  assertIssuedTicketReceptionPoint(rawTicket, options);

  const projected = projectPublicTicketResponse(rawTicket);
  if (!projected) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Phản hồi phát hành phiếu không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  return buildPublicJsonResponse(projected);
}
