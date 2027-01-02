import 'server-only';

import { NextResponse } from 'next/server';

import { counterTicketSchema } from '@/features/counter/counter-snapshot.schema';
import {
  callNextRequestSchema,
  immediateIntakeTicketRequestSchema,
  reassignTicketProviderRequestSchema,
  serveTicketRequestSchema,
  ticketTransitionRequestSchema,
} from '@/features/counter/counter-transition.schema';
import {
  buildCounterProxyErrorResponse,
  buildCounterValidationErrorResponse,
  proxyCounterBackend,
  readCounterJsonBody,
  requireCounterSession,
} from '@/lib/bff/counter-auth';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';

const INVALID_REQUEST_MESSAGE =
  'Dữ liệu gửi lên không hợp lệ. Vui lòng kiểm tra lại các trường được đánh dấu.';
const INVALID_RESPONSE_MESSAGE =
  'Không thể đọc thông tin phiếu thứ tự sau khi cập nhật. Vui lòng làm mới bảng điều phối.';
const INVALID_TICKET_ID_MESSAGE = 'Mã phiếu thứ tự không hợp lệ.';

export type CounterTicketTransitionAction = 'recall' | 'serve' | 'complete' | 'no-show';

export interface CounterTicketRouteContext {
  params: Promise<{ id: string }>;
}

function buildTicketSuccessResponse(payload: unknown): NextResponse {
  const envelope = parseBackendSuccessEnvelope(payload);
  const ticket = counterTicketSchema.safeParse(envelope?.data);
  if (!ticket.success) {
    return buildBffErrorResponse(502, 'SYS_005', INVALID_RESPONSE_MESSAGE);
  }

  return NextResponse.json(
    { success: true, data: ticket.data },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

/**
 * Handles `POST /api/counter/queue/call-next` by authenticating the Counter
 * Staff session, validating the OpenAPI request body, and proxying upstream.
 */
export async function handleCallNextRequest(request: Request): Promise<NextResponse> {
  const auth = await requireCounterSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const rawBody = await readCounterJsonBody(request);
  const parsed = callNextRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return buildCounterValidationErrorResponse(parsed.error, INVALID_REQUEST_MESSAGE);
  }

  const forwardBody: Record<string, unknown> = { serviceId: parsed.data.serviceId };
  if (parsed.data.counterLabel !== undefined) {
    forwardBody.counterLabel = parsed.data.counterLabel;
  }
  if (auth.session.primaryRole === 'TENANT_ADMIN' && parsed.data.counterStaffId !== undefined) {
    forwardBody.counterStaffId = parsed.data.counterStaffId;
  }

  const result = await proxyCounterBackend({
    path: '/api/v1/queue/call-next',
    method: 'POST',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    body: forwardBody,
  });

  if (!result.ok) {
    return buildCounterProxyErrorResponse(result);
  }

  return buildTicketSuccessResponse(result.payload);
}

/**
 * Handles the four Queue Ticket FSM transition endpoints (`recall`, `serve`,
 * `complete`, `no-show`) with server-derived auth, tenant, and CSRF checks.
 */
export async function handleTicketTransitionRequest(
  request: Request,
  context: CounterTicketRouteContext,
  action: CounterTicketTransitionAction
): Promise<NextResponse> {
  const auth = await requireCounterSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const rawBody = await readCounterJsonBody(request);
  const schema = action === 'serve' ? serveTicketRequestSchema : ticketTransitionRequestSchema;
  const parsed = schema.safeParse(rawBody);
  if (!parsed.success) {
    return buildCounterValidationErrorResponse(parsed.error, INVALID_REQUEST_MESSAGE);
  }

  const { id } = await context.params;
  const ticketId = id.trim();
  if (!ticketId) {
    return buildBffErrorResponse(400, 'SYS_002', INVALID_TICKET_ID_MESSAGE);
  }

  const result = await proxyCounterBackend({
    path: `/api/v1/queue/tickets/${encodeURIComponent(ticketId)}/${action}`,
    method: 'POST',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    body: parsed.data,
  });

  if (!result.ok) {
    return buildCounterProxyErrorResponse(result);
  }

  return buildTicketSuccessResponse(result.payload);
}

/**
 * Handles `PATCH /api/counter/queue/tickets/{id}/provider` for Consensual
 * Service Point Reassignment of a `WAITING` or `CALLING` Queue Ticket, mapping
 * stale-version and unavailable-Service-Point conflicts to localized
 * envelopes.
 */
export async function handleTicketProviderReassignRequest(
  request: Request,
  context: CounterTicketRouteContext
): Promise<NextResponse> {
  const auth = await requireCounterSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const rawBody = await readCounterJsonBody(request);
  const parsed = reassignTicketProviderRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return buildCounterValidationErrorResponse(parsed.error, INVALID_REQUEST_MESSAGE);
  }

  const { id } = await context.params;
  const ticketId = id.trim();
  if (!ticketId) {
    return buildBffErrorResponse(400, 'SYS_002', INVALID_TICKET_ID_MESSAGE);
  }

  const result = await proxyCounterBackend({
    path: `/api/v1/queue/tickets/${encodeURIComponent(ticketId)}/provider`,
    method: 'PATCH',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    body: parsed.data,
  });

  if (!result.ok) {
    return buildCounterProxyErrorResponse(result);
  }

  return buildTicketSuccessResponse(result.payload);
}

async function readOptionalJsonBody(request: Request): Promise<unknown | null> {
  const rawText = await request.text();
  if (rawText.trim().length === 0) {
    return {};
  }
  try {
    return JSON.parse(rawText);
  } catch {
    return null;
  }
}

/**
 * Handles `POST /api/counter/queue/tickets/{id}/immediate-intake` by admitting
 * a `WAITING` or `CALLING` Queue Ticket straight into `SERVING` with optimistic
 * version forwarding. `counterStaffId` overrides are forwarded only for
 * `TENANT_ADMIN` callers, mirroring `call-next`.
 */
export async function handleTicketImmediateIntakeRequest(
  request: Request,
  context: CounterTicketRouteContext
): Promise<NextResponse> {
  const auth = await requireCounterSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const rawBody = await readOptionalJsonBody(request);
  if (rawBody === null) {
    return buildBffErrorResponse(400, 'SYS_002', INVALID_REQUEST_MESSAGE);
  }
  const parsed = immediateIntakeTicketRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return buildCounterValidationErrorResponse(parsed.error, INVALID_REQUEST_MESSAGE);
  }

  const { id } = await context.params;
  const ticketId = id.trim();
  if (!ticketId) {
    return buildBffErrorResponse(400, 'SYS_002', INVALID_TICKET_ID_MESSAGE);
  }

  const { counterStaffId, ...intakeBody } = parsed.data;
  const forwardBody: Record<string, unknown> = { ...intakeBody };
  if (auth.session.primaryRole === 'TENANT_ADMIN' && counterStaffId !== undefined) {
    forwardBody.counterStaffId = counterStaffId;
  }

  const result = await proxyCounterBackend({
    path: `/api/v1/queue/tickets/${encodeURIComponent(ticketId)}/immediate-intake`,
    method: 'POST',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    body: forwardBody,
  });

  if (!result.ok) {
    return buildCounterProxyErrorResponse(result);
  }

  return buildTicketSuccessResponse(result.payload);
}
