import 'server-only';

import { NextResponse } from 'next/server';
import { z } from 'zod';

import {
  counterAppointmentCancelRequestSchema,
  counterAppointmentRescheduleRequestSchema,
  counterIntakeAppointmentRequestSchema,
  counterIntakeWalkInRequestSchema,
  receptionPointSchema,
  receptionQrSchema,
  type CounterReceptionQr,
} from '@/features/counter/counter-intake.schema';
import {
  counterAppointmentSchema,
  counterTicketSchema,
  type CounterTicket,
} from '@/features/counter/counter-snapshot.schema';
import {
  immediateIntakeAppointmentRequestSchema,
  reassignAppointmentProviderRequestSchema,
} from '@/features/counter/counter-transition.schema';
import {
  buildCounterValidationErrorResponse,
  proxyCounterBackend,
  readCounterJsonBody,
  requireCounterSession,
  type CounterSessionAuthResult,
  type ProxyCounterBackendResult,
} from '@/lib/bff/counter-auth';
import { sanitizeCounterErrorText } from '@/lib/bff/counter-error-copy';
import {
  COUNTER_INTAKE_ERROR_MESSAGES,
  buildCounterAppointmentMutationErrorResponse,
  buildCounterIntakeErrorResponse,
  mapCounterIntakeErrorEnvelope,
} from '@/lib/bff/counter-intake-errors';
import { rewriteReceptionQrResponseUrl } from '@/lib/bff/check-in-url';
import {
  backendErrorEnvelopeSchema,
  buildBffErrorResponse,
  parseBackendSuccessEnvelope,
  type MapBackendErrorInput,
} from '@/lib/bff/envelope';
import { resolveRequestOrigin } from '@/lib/bff/request-origin';
import { resolveTenantTimeZone } from '@/lib/bff/tenant-timezone';
import {
  assertIssuedTicketReceptionPoint,
  enforceReceptionPointSelection,
  enforceReceptionPointToken,
  type ReceptionPointIssuancePath,
} from '@/lib/bff/reception-guard';
import { isRecord, readString } from '@/lib/sse/projection';

const INVALID_REQUEST_MESSAGE =
  'Dữ liệu gửi lên không hợp lệ. Vui lòng kiểm tra lại các trường được đánh dấu.';
const INVALID_RECEPTION_POINT_ID_MESSAGE = 'Mã Điểm tiếp đón không hợp lệ.';
const INVALID_APPOINTMENT_ID_MESSAGE = 'Mã lịch hẹn không hợp lệ.';
const INVALID_POINTS_MESSAGE = 'Dữ liệu Điểm tiếp đón trả về không hợp lệ. Vui lòng thử lại.';
const INVALID_QR_MESSAGE = 'Không thể đọc thông tin mã QR của Điểm tiếp đón. Vui lòng thử lại.';
const INVALID_QR_LINK_MESSAGE = 'Không thể xác định đường dẫn check-in của Điểm tiếp đón.';
const INVALID_APPOINTMENTS_MESSAGE = 'Dữ liệu lịch hẹn trả về không hợp lệ. Vui lòng thử lại.';
const INVALID_APPOINTMENT_RESPONSE_MESSAGE =
  'Không thể đọc thông tin lịch hẹn sau khi cập nhật. Vui lòng thử lại.';
const INVALID_TICKET_RESPONSE_MESSAGE =
  'Phản hồi phát hành phiếu thứ tự không hợp lệ. Vui lòng thử lại.';
const DEFAULT_STAFF_CANCEL_REASON = 'Hủy lịch hẹn tại quầy theo yêu cầu của khách hàng.';

type CounterAuthSuccess = Extract<CounterSessionAuthResult, { ok: true }>;
type ProxyCounterFailure = Extract<ProxyCounterBackendResult, { ok: false }>;
type DeskIssuanceKind = 'appointment' | 'walkin';

export interface CounterRouteContext {
  params: Promise<{ id: string }>;
}

type CounterErrorResponseBuilder = (input: MapBackendErrorInput) => NextResponse;

function buildIntakeProxyFailureResponse(
  failure: ProxyCounterFailure,
  buildErrorResponse: CounterErrorResponseBuilder = buildCounterIntakeErrorResponse
): NextResponse {
  if (failure.configError) {
    return buildBffErrorResponse(
      500,
      'SYS_005',
      'Cấu hình máy chủ chưa sẵn sàng. Vui lòng liên hệ quản trị nền tảng.'
    );
  }
  if (failure.networkError) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Không thể kết nối tới máy chủ. Vui lòng thử lại sau.'
    );
  }
  return buildErrorResponse({
    upstreamStatus: failure.status,
    payload: failure.payload,
    retryAfterHeader: failure.retryAfterHeader,
  });
}

function readBackendErrorCode(payload: unknown): string | null {
  const envelope = backendErrorEnvelopeSchema.safeParse(payload);
  if (!envelope.success || typeof envelope.data.errorCode !== 'string') {
    return null;
  }
  return envelope.data.errorCode;
}

function readSanitizedUpstreamMessage(payload: unknown): string | null {
  const envelope = backendErrorEnvelopeSchema.safeParse(payload);
  if (!envelope.success || typeof envelope.data.message !== 'string') {
    return null;
  }
  const sanitized = sanitizeCounterErrorText(envelope.data.message);
  if (!sanitized || !/[\p{L}\p{N}]/u.test(sanitized)) {
    return null;
  }
  return sanitized;
}

function extractCheckInWindowMeta(rawData: Record<string, unknown> | null) {
  const slotStartAt = rawData ? readString(rawData, 'slotStartAt') : null;
  const slotStart = slotStartAt ?? (rawData ? readString(rawData, 'slotStart') : null);
  return {
    currentDateTime: rawData ? readString(rawData, 'currentDateTime') : null,
    earliestCheckInAt: rawData ? readString(rawData, 'earliestCheckInAt') : null,
    latestCheckInAt: rawData ? readString(rawData, 'latestCheckInAt') : null,
    slotStartAt,
    slotStart,
    serviceId: rawData ? readString(rawData, 'serviceId') : null,
  };
}

function extractAppointmentRuleMeta(
  rawData: Record<string, unknown> | null
): Record<string, string> | undefined {
  if (!rawData) {
    return undefined;
  }
  const meta: Record<string, string> = {};
  const slotStartAt = readString(rawData, 'slotStartAt');
  const slotStart = slotStartAt ?? readString(rawData, 'slotStart');
  const earliestCheckInAt = readString(rawData, 'earliestCheckInAt');
  const latestCheckInAt = readString(rawData, 'latestCheckInAt');
  const currentDateTime = readString(rawData, 'currentDateTime');
  const serviceId = readString(rawData, 'serviceId');
  if (slotStart) {
    meta.slotStart = slotStart;
  }
  if (slotStartAt) {
    meta.slotStartAt = slotStartAt;
  }
  if (earliestCheckInAt) {
    meta.earliestCheckInAt = earliestCheckInAt;
  }
  if (latestCheckInAt) {
    meta.latestCheckInAt = latestCheckInAt;
  }
  if (currentDateTime) {
    meta.currentDateTime = currentDateTime;
  }
  if (serviceId) {
    meta.serviceId = serviceId;
  }
  return Object.keys(meta).length > 0 ? meta : undefined;
}

function buildDeskIssuanceFailureResponse(
  failure: ProxyCounterFailure,
  kind: DeskIssuanceKind
): NextResponse {
  const input = {
    upstreamStatus: failure.status,
    payload: failure.payload,
    retryAfterHeader: failure.retryAfterHeader,
  };
  const mapped = mapCounterIntakeErrorEnvelope(input);
  const rawData =
    isRecord(failure.payload) && isRecord(failure.payload.data) ? failure.payload.data : null;

  if (mapped.errorCode === 'TICKET_012') {
    return buildCounterIntakeErrorResponse(input, {
      status: 400,
      extra: {
        meta: extractCheckInWindowMeta(rawData),
      },
    });
  }

  if (mapped.errorCode === 'TICKET_013') {
    return buildCounterIntakeErrorResponse(input, {
      status: 400,
      extra: {
        meta: extractCheckInWindowMeta(rawData),
      },
    });
  }

  if (mapped.errorCode === 'CHECKIN_003' || mapped.errorCode === 'CHECKIN_005') {
    return buildCounterIntakeErrorResponse(input, { status: 400 });
  }

  if (kind === 'walkin' && mapped.errorCode === 'TICKET_011') {
    return buildCounterIntakeErrorResponse(input, { status: 400 });
  }

  if (kind === 'walkin' && mapped.errorCode === 'TICKET_015') {
    return buildCounterIntakeErrorResponse(input, { status: 409 });
  }

  const hasIntakeCatalogMessage = Object.prototype.hasOwnProperty.call(
    COUNTER_INTAKE_ERROR_MESSAGES,
    mapped.errorCode
  );
  const isUncataloguedAppointmentRule =
    kind === 'appointment' &&
    !hasIntakeCatalogMessage &&
    ((mapped.status === 400 && !mapped.recognized) || mapped.status === 409);

  if (isUncataloguedAppointmentRule) {
    const sanitizedMessage = readSanitizedUpstreamMessage(failure.payload);
    if (sanitizedMessage) {
      const meta = extractAppointmentRuleMeta(rawData);
      const response = buildBffErrorResponse(mapped.status, mapped.errorCode, sanitizedMessage, {
        ...(mapped.data ? { data: mapped.data } : {}),
        ...(meta ? { meta } : {}),
      });
      if (mapped.retryAfterSeconds !== undefined) {
        response.headers.set('Retry-After', String(mapped.retryAfterSeconds));
      }
      response.headers.set('Cache-Control', 'no-store');
      return response;
    }
  }

  return buildCounterIntakeErrorResponse(input);
}

interface FreshReceptionQrResult {
  ok: true;
  qr: CounterReceptionQr;
  receptionQrToken: string;
}

type FreshReceptionQrOutcome = FreshReceptionQrResult | { ok: false; response: NextResponse };

async function fetchFreshReceptionQr(
  auth: CounterAuthSuccess,
  receptionPointId: string
): Promise<FreshReceptionQrOutcome> {
  const result = await proxyCounterBackend({
    path: `/api/v1/check-in/reception-points/${encodeURIComponent(receptionPointId)}/qr`,
    method: 'GET',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
  });

  if (!result.ok) {
    return { ok: false, response: buildIntakeProxyFailureResponse(result) };
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const rawData = envelope ? envelope.data : null;
  const rawToken = isRecord(rawData) ? rawData.qrToken : undefined;
  const tokenGuard = enforceReceptionPointToken(rawToken);
  if (!tokenGuard.ok) {
    return { ok: false, response: tokenGuard.response };
  }

  const parsed = receptionQrSchema.safeParse(rawData);
  if (!parsed.success) {
    return { ok: false, response: buildBffErrorResponse(502, 'SYS_005', INVALID_QR_MESSAGE) };
  }

  return {
    ok: true,
    qr: parsed.data,
    receptionQrToken: tokenGuard.receptionQrToken,
  };
}

type BuildIssuanceBodyResult =
  { ok: true; body: Record<string, unknown> } | { ok: false; response: NextResponse };

type BuildIssuanceBody = (
  receptionQrToken: string,
  qr: CounterReceptionQr
) => BuildIssuanceBodyResult;

interface ExecuteDeskIssuanceInput {
  auth: CounterAuthSuccess;
  receptionPointId: string;
  path: string;
  telemetryPath: ReceptionPointIssuancePath;
  kind: DeskIssuanceKind;
  buildBody: BuildIssuanceBody;
}

type ExecuteDeskIssuanceOutcome =
  { ok: true; ticket: CounterTicket } | { ok: false; response: NextResponse };

async function executeDeskIssuance(
  input: ExecuteDeskIssuanceInput
): Promise<ExecuteDeskIssuanceOutcome> {
  const firstQr = await fetchFreshReceptionQr(input.auth, input.receptionPointId);
  if (!firstQr.ok) {
    return firstQr;
  }

  const firstBody = input.buildBody(firstQr.receptionQrToken, firstQr.qr);
  if (!firstBody.ok) {
    return firstBody;
  }

  let result = await proxyCounterBackend({
    path: input.path,
    method: 'POST',
    accessToken: input.auth.accessToken,
    tenantCode: input.auth.tenantCode,
    body: firstBody.body,
  });

  if (!result.ok && readBackendErrorCode(result.payload) === 'CHECKIN_005') {
    const refreshed = await fetchFreshReceptionQr(input.auth, input.receptionPointId);
    if (!refreshed.ok) {
      return refreshed;
    }
    const retryBody = input.buildBody(refreshed.receptionQrToken, refreshed.qr);
    if (!retryBody.ok) {
      return retryBody;
    }
    result = await proxyCounterBackend({
      path: input.path,
      method: 'POST',
      accessToken: input.auth.accessToken,
      tenantCode: input.auth.tenantCode,
      body: retryBody.body,
    });
  }

  if (!result.ok) {
    return {
      ok: false,
      response: buildDeskIssuanceFailureResponse(result, input.kind),
    };
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const rawTicket = envelope ? envelope.data : result.payload;
  assertIssuedTicketReceptionPoint(rawTicket, {
    path: input.telemetryPath,
    tenantCode: input.auth.tenantCode,
  });

  const parsedTicket = counterTicketSchema.safeParse(rawTicket);
  if (!parsedTicket.success) {
    return {
      ok: false,
      response: buildBffErrorResponse(502, 'SYS_005', INVALID_TICKET_RESPONSE_MESSAGE),
    };
  }

  return { ok: true, ticket: parsedTicket.data };
}

function buildTicketSuccessResponse(ticket: CounterTicket, status = 200): NextResponse {
  return NextResponse.json(
    { success: true, data: ticket },
    { status, headers: { 'Cache-Control': 'no-store' } }
  );
}

function buildAppointmentSuccessResponse(appointment: z.infer<typeof counterAppointmentSchema>) {
  return NextResponse.json(
    { success: true, data: appointment },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}

/**
 * Handles `GET /api/counter/reception-points` for Counter Staff and Tenant
 * Administrators. Reusable by Wave 6 `/<tenantSlug>/counter/qr`.
 */
export async function handleCounterReceptionPointsRequest(request: Request): Promise<NextResponse> {
  const auth = await requireCounterSession(request);
  if (!auth.ok) {
    return auth.response;
  }

  const result = await proxyCounterBackend({
    path: '/api/v1/check-in/reception-points',
    method: 'GET',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
  });
  if (!result.ok) {
    return buildIntakeProxyFailureResponse(result);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const parsed = z.array(receptionPointSchema).safeParse(envelope?.data);
  if (!parsed.success) {
    return buildBffErrorResponse(502, 'SYS_005', INVALID_POINTS_MESSAGE);
  }

  return NextResponse.json(
    { success: true, data: parsed.data },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}

/**
 * Handles `GET /api/counter/reception-points/{id}/qr` and rewrites relative
 * `checkInUrl` into an absolute tenant-scoped check-in URL. Reusable by Wave 6.
 */
export async function handleCounterReceptionPointQrRequest(
  request: Request,
  context: CounterRouteContext
): Promise<NextResponse> {
  const auth = await requireCounterSession(request);
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await context.params;
  const receptionPointId = id.trim();
  if (!receptionPointId) {
    return buildBffErrorResponse(400, 'SYS_002', INVALID_RECEPTION_POINT_ID_MESSAGE);
  }

  const result = await proxyCounterBackend({
    path: `/api/v1/check-in/reception-points/${encodeURIComponent(receptionPointId)}/qr`,
    method: 'GET',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
  });
  if (!result.ok) {
    return buildIntakeProxyFailureResponse(result);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const parsed = receptionQrSchema.safeParse(envelope?.data);
  if (!parsed.success) {
    return buildBffErrorResponse(502, 'SYS_005', INVALID_QR_MESSAGE);
  }

  const rewritten = rewriteReceptionQrResponseUrl(parsed.data, {
    origin: resolveRequestOrigin(request),
    tenantSlug: auth.tenantCode,
    fallbackToken: parsed.data.qrToken,
  });
  if (!rewritten) {
    return buildBffErrorResponse(502, 'SYS_005', INVALID_QR_LINK_MESSAGE);
  }

  return NextResponse.json(
    { success: true, data: rewritten },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}

/**
 * Handles `POST /api/counter/intake/appointment`: resolves the selected
 * Reception Point's fresh rotating QR token server-side, injects
 * `receptionQrToken`, retries once transparently on `CHECKIN_005`, and runs
 * post-issuance `reception_point_missing` telemetry.
 */
export async function handleCounterIntakeAppointmentRequest(
  request: Request
): Promise<NextResponse> {
  const auth = await requireCounterSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const rawBody = await readCounterJsonBody(request);
  if (rawBody === null) {
    return buildBffErrorResponse(400, 'SYS_002', INVALID_REQUEST_MESSAGE);
  }

  const rawPointId = isRecord(rawBody) ? rawBody.receptionPointId : undefined;
  const pointGuard = enforceReceptionPointSelection(rawPointId);
  if (!pointGuard.ok) {
    return pointGuard.response;
  }

  const parsed = counterIntakeAppointmentRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return buildCounterValidationErrorResponse(parsed.error, INVALID_REQUEST_MESSAGE);
  }

  const outcome = await executeDeskIssuance({
    auth,
    receptionPointId: pointGuard.receptionPointId,
    path: '/api/v1/public/check-in/appointment',
    telemetryPath: 'POST /api/v1/public/check-in/appointment',
    kind: 'appointment',
    buildBody: (receptionQrToken) => ({
      ok: true,
      body: {
        ...(parsed.data.appointmentId ? { appointmentId: parsed.data.appointmentId } : {}),
        ...(parsed.data.qrToken ? { qrToken: parsed.data.qrToken } : {}),
        ...(parsed.data.clientTimestamp ? { clientTimestamp: parsed.data.clientTimestamp } : {}),
        receptionQrToken,
      },
    }),
  });

  if (!outcome.ok) {
    return outcome.response;
  }
  return buildTicketSuccessResponse(outcome.ticket);
}

/**
 * Handles `POST /api/counter/intake/walk-in`: resolves the selected Reception
 * Point's fresh rotating QR token, injects `receptionQrToken`, enforces the
 * strict 10-digit phone and Service-scoped Reception Point rules, retries once
 * transparently on `CHECKIN_005`, and runs telemetry assertion.
 */
export async function handleCounterIntakeWalkInRequest(request: Request): Promise<NextResponse> {
  const auth = await requireCounterSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const rawBody = await readCounterJsonBody(request);
  if (rawBody === null) {
    return buildBffErrorResponse(400, 'SYS_002', INVALID_REQUEST_MESSAGE);
  }

  const rawPointId = isRecord(rawBody) ? rawBody.receptionPointId : undefined;
  const pointGuard = enforceReceptionPointSelection(rawPointId);
  if (!pointGuard.ok) {
    return pointGuard.response;
  }

  const parsed = counterIntakeWalkInRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return buildCounterValidationErrorResponse(parsed.error, INVALID_REQUEST_MESSAGE);
  }

  const outcome = await executeDeskIssuance({
    auth,
    receptionPointId: pointGuard.receptionPointId,
    path: '/api/v1/public/check-in/walk-in',
    telemetryPath: 'POST /api/v1/public/check-in/walk-in',
    kind: 'walkin',
    buildBody: (receptionQrToken, qr) => {
      const scopedServiceId = qr.serviceId?.trim() || null;
      const requestedServiceId = parsed.data.serviceId ?? null;
      if (scopedServiceId && requestedServiceId && requestedServiceId !== scopedServiceId) {
        const message = COUNTER_INTAKE_ERROR_MESSAGES.SERVICE_MISMATCH_WITH_RECEPTION;
        return {
          ok: false,
          response: buildBffErrorResponse(400, 'SERVICE_MISMATCH_WITH_RECEPTION', message, {
            data: { serviceId: message },
          }),
        };
      }

      const effectiveServiceId = scopedServiceId ?? requestedServiceId;
      if (!effectiveServiceId) {
        return {
          ok: false,
          response: buildBffErrorResponse(400, 'SYS_002', 'Vui lòng chọn dịch vụ.', {
            data: { serviceId: 'Vui lòng chọn dịch vụ.' },
          }),
        };
      }

      return {
        ok: true,
        body: {
          serviceId: effectiveServiceId,
          customerPhone: parsed.data.customerPhone,
          ...(parsed.data.customerName ? { customerName: parsed.data.customerName } : {}),
          receptionQrToken,
        },
      };
    },
  });

  if (!outcome.ok) {
    return outcome.response;
  }
  return buildTicketSuccessResponse(outcome.ticket);
}

/**
 * Handles `GET /api/counter/appointments` for today's facility Appointment
 * lookup.
 */
export async function handleCounterAppointmentsRequest(request: Request): Promise<NextResponse> {
  const auth = await requireCounterSession(request);
  if (!auth.ok) {
    return auth.response;
  }

  const [result, tenantTimeZone] = await Promise.all([
    proxyCounterBackend({
      path: '/api/v1/appointments',
      method: 'GET',
      accessToken: auth.accessToken,
      tenantCode: auth.tenantCode,
    }),
    resolveTenantTimeZone(auth.tenantCode),
  ]);
  if (!result.ok) {
    return buildIntakeProxyFailureResponse(result);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const parsed = z.array(counterAppointmentSchema).safeParse(envelope?.data);
  if (!parsed.success) {
    return buildBffErrorResponse(502, 'SYS_005', INVALID_APPOINTMENTS_MESSAGE);
  }

  return NextResponse.json(
    { success: true, data: parsed.data, tenantTimeZone },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}

/**
 * Handles `POST /api/counter/appointments/{id}/cancel` with the Counter Staff
 * bearer token so the backend applies staff-privilege deadline bypass.
 */
export async function handleCounterAppointmentCancelRequest(
  request: Request,
  context: CounterRouteContext
): Promise<NextResponse> {
  const auth = await requireCounterSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await context.params;
  const appointmentId = id.trim();
  if (!appointmentId) {
    return buildBffErrorResponse(400, 'SYS_002', INVALID_APPOINTMENT_ID_MESSAGE);
  }

  const rawBody = await readCounterJsonBody(request);
  if (rawBody === null) {
    return buildBffErrorResponse(400, 'SYS_002', INVALID_REQUEST_MESSAGE);
  }
  const parsed = counterAppointmentCancelRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return buildCounterValidationErrorResponse(parsed.error, INVALID_REQUEST_MESSAGE);
  }

  const cancellationReason = parsed.data.cancellationReason.trim() || DEFAULT_STAFF_CANCEL_REASON;
  const result = await proxyCounterBackend({
    path: `/api/v1/appointments/${encodeURIComponent(appointmentId)}/cancel`,
    method: 'POST',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    body: {
      cancellationReason,
      ...(parsed.data.customerPhone ? { customerPhone: parsed.data.customerPhone } : {}),
    },
  });
  if (!result.ok) {
    return buildIntakeProxyFailureResponse(result, buildCounterAppointmentMutationErrorResponse);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const appointment = counterAppointmentSchema.safeParse(envelope?.data);
  if (!appointment.success) {
    return buildBffErrorResponse(502, 'SYS_005', INVALID_APPOINTMENT_RESPONSE_MESSAGE);
  }

  return buildAppointmentSuccessResponse(appointment.data);
}

/**
 * Handles `PUT /api/counter/appointments/{id}/reschedule` with the Counter
 * Staff bearer token so the backend applies staff-privilege deadline bypass.
 */
export async function handleCounterAppointmentRescheduleRequest(
  request: Request,
  context: CounterRouteContext
): Promise<NextResponse> {
  const auth = await requireCounterSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await context.params;
  const appointmentId = id.trim();
  if (!appointmentId) {
    return buildBffErrorResponse(400, 'SYS_002', INVALID_APPOINTMENT_ID_MESSAGE);
  }

  const rawBody = await readCounterJsonBody(request);
  if (rawBody === null) {
    return buildBffErrorResponse(400, 'SYS_002', INVALID_REQUEST_MESSAGE);
  }
  const parsed = counterAppointmentRescheduleRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return buildCounterValidationErrorResponse(parsed.error, INVALID_REQUEST_MESSAGE);
  }

  const result = await proxyCounterBackend({
    path: `/api/v1/appointments/${encodeURIComponent(appointmentId)}/reschedule`,
    method: 'PUT',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    body: {
      newSlotId: parsed.data.newSlotId,
      ...(parsed.data.holdingToken ? { holdingToken: parsed.data.holdingToken } : {}),
      ...(parsed.data.customerPhone ? { customerPhone: parsed.data.customerPhone } : {}),
    },
  });
  if (!result.ok) {
    return buildIntakeProxyFailureResponse(result, buildCounterAppointmentMutationErrorResponse);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const appointment = counterAppointmentSchema.safeParse(envelope?.data);
  if (!appointment.success) {
    return buildBffErrorResponse(502, 'SYS_005', INVALID_APPOINTMENT_RESPONSE_MESSAGE);
  }

  return buildAppointmentSuccessResponse(appointment.data);
}

/**
 * Handles `PATCH /api/counter/appointments/{id}/provider` for Consensual
 * Service Point Reassignment of a `CONFIRMED` Appointment before check-in,
 * forwarding the optional operational reason and recording the audit trail
 * upstream.
 */
export async function handleCounterAppointmentProviderReassignRequest(
  request: Request,
  context: CounterRouteContext
): Promise<NextResponse> {
  const auth = await requireCounterSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await context.params;
  const appointmentId = id.trim();
  if (!appointmentId) {
    return buildBffErrorResponse(400, 'SYS_002', INVALID_APPOINTMENT_ID_MESSAGE);
  }

  const rawBody = await readCounterJsonBody(request);
  const parsed = reassignAppointmentProviderRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return buildCounterValidationErrorResponse(parsed.error, INVALID_REQUEST_MESSAGE);
  }

  const result = await proxyCounterBackend({
    path: `/api/v1/appointments/${encodeURIComponent(appointmentId)}/provider`,
    method: 'PATCH',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    body: parsed.data,
  });
  if (!result.ok) {
    return buildIntakeProxyFailureResponse(result, buildCounterAppointmentMutationErrorResponse);
  }

  const reassignedEnvelope = parseBackendSuccessEnvelope(result.payload);
  const reassigned = counterAppointmentSchema.safeParse(reassignedEnvelope?.data);
  if (!reassigned.success) {
    return buildBffErrorResponse(502, 'SYS_005', INVALID_APPOINTMENT_RESPONSE_MESSAGE);
  }

  return buildAppointmentSuccessResponse(reassigned.data);
}

/**
 * Handles `POST /api/counter/intake/immediate-intake`: atomically checks in an
 * arriving Booking Customer and admits them straight into `SERVING` on an
 * explicit or auto-routed Service Point, preserving the Appointment-to-Queue
 * Ticket linkage. Mirrors the upstream `201 Created` response and reuses the
 * desk intake failure mapping so check-in window rules stay consistent.
 */
export async function handleCounterAppointmentImmediateIntakeRequest(
  request: Request
): Promise<NextResponse> {
  const auth = await requireCounterSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const rawBody = await readCounterJsonBody(request);
  const parsed = immediateIntakeAppointmentRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return buildCounterValidationErrorResponse(parsed.error, INVALID_REQUEST_MESSAGE);
  }

  const { counterStaffId, receptionPointId, ...intakeBody } = parsed.data;
  const baseBody: Record<string, unknown> = { ...intakeBody };
  if (auth.session.primaryRole === 'TENANT_ADMIN' && counterStaffId !== undefined) {
    baseBody.counterStaffId = counterStaffId;
  }

  let result: ProxyCounterBackendResult;
  if (!parsed.data.receptionQrToken && receptionPointId) {
    const pointGuard = enforceReceptionPointSelection(receptionPointId);
    if (!pointGuard.ok) {
      return pointGuard.response;
    }

    const firstQr = await fetchFreshReceptionQr(auth, pointGuard.receptionPointId);
    if (!firstQr.ok) {
      return firstQr.response;
    }

    result = await proxyCounterBackend({
      path: '/api/v1/queue/immediate-intake',
      method: 'POST',
      accessToken: auth.accessToken,
      tenantCode: auth.tenantCode,
      body: {
        ...baseBody,
        receptionQrToken: firstQr.receptionQrToken,
      },
    });

    if (!result.ok && readBackendErrorCode(result.payload) === 'CHECKIN_005') {
      const refreshedQr = await fetchFreshReceptionQr(auth, pointGuard.receptionPointId);
      if (!refreshedQr.ok) {
        return refreshedQr.response;
      }
      result = await proxyCounterBackend({
        path: '/api/v1/queue/immediate-intake',
        method: 'POST',
        accessToken: auth.accessToken,
        tenantCode: auth.tenantCode,
        body: {
          ...baseBody,
          receptionQrToken: refreshedQr.receptionQrToken,
        },
      });
    }
  } else {
    result = await proxyCounterBackend({
      path: '/api/v1/queue/immediate-intake',
      method: 'POST',
      accessToken: auth.accessToken,
      tenantCode: auth.tenantCode,
      body: baseBody,
    });
  }
  if (!result.ok) {
    return buildDeskIssuanceFailureResponse(result, 'appointment');
  }

  const intakeEnvelope = parseBackendSuccessEnvelope(result.payload);
  const ticket = counterTicketSchema.safeParse(
    intakeEnvelope ? intakeEnvelope.data : result.payload
  );
  if (!ticket.success) {
    return buildBffErrorResponse(502, 'SYS_005', INVALID_TICKET_RESPONSE_MESSAGE);
  }

  return buildTicketSuccessResponse(ticket.data, 201);
}
