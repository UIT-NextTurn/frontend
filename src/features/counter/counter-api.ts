import { z } from 'zod';

import {
  counterServiceSchema,
  counterSnapshotSchema,
  counterTicketSchema,
  type CounterService,
  type CounterSnapshot,
  type CounterTicket,
} from './counter-snapshot.schema';
import { requestCounterJson } from './counter-request';
import type {
  CallNextRequest,
  ImmediateIntakeTicketRequest,
  ReassignTicketProviderRequest,
  ServeTicketRequest,
  TicketTransitionRequest,
} from './counter-transition.schema';

export { CounterApiError } from './counter-request';

const DEFAULT_SNAPSHOT_ERROR = 'Không thể tải bảng điều phối. Vui lòng thử lại.';
const DEFAULT_SERVICES_ERROR = 'Không thể tải danh mục dịch vụ. Vui lòng thử lại.';
const DEFAULT_MUTATION_ERROR = 'Không thể thực hiện thao tác. Vui lòng thử lại.';
const DEFAULT_REASSIGNMENT_ERROR = 'Không thể chuyển Điểm phục vụ phụ trách. Vui lòng thử lại.';
const DEFAULT_IMMEDIATE_INTAKE_ERROR =
  'Không thể tiếp nhận ngay khách vào phục vụ. Vui lòng thử lại.';
const INVALID_SNAPSHOT_ERROR = 'Dữ liệu bảng điều phối trả về không hợp lệ. Vui lòng thử lại.';
const INVALID_SERVICES_ERROR = 'Dữ liệu danh mục dịch vụ trả về không hợp lệ. Vui lòng thử lại.';
const INVALID_TICKET_ERROR =
  'Không thể đọc thông tin phiếu thứ tự sau khi cập nhật. Vui lòng làm mới bảng điều phối.';

export type CounterTicketTransitionAction = 'recall' | 'serve' | 'complete' | 'no-show';

const snapshotEnvelopeSchema = z.object({
  success: z.literal(true),
  data: counterSnapshotSchema,
});

const servicesEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.array(counterServiceSchema),
});

const ticketEnvelopeSchema = z.object({
  success: z.literal(true),
  data: counterTicketSchema,
});

/**
 * Fetches the shared Counter snapshot (board, appointments, tickets, and
 * upstream `serverTimeUtc`) through `GET /api/counter/snapshot`.
 */
export async function fetchCounterSnapshot(
  serviceId: string | null,
  signal?: AbortSignal
): Promise<CounterSnapshot> {
  const query = serviceId ? `?serviceId=${encodeURIComponent(serviceId)}` : '';
  const payload = await requestCounterJson(
    `/api/counter/snapshot${query}`,
    signal,
    DEFAULT_SNAPSHOT_ERROR
  );
  const parsed = snapshotEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(INVALID_SNAPSHOT_ERROR);
  }
  return parsed.data.data;
}

/**
 * Fetches cached Service metadata (`standardDuration`) through
 * `GET /api/counter/services`.
 */
export async function fetchCounterServices(signal?: AbortSignal): Promise<CounterService[]> {
  const payload = await requestCounterJson('/api/counter/services', signal, DEFAULT_SERVICES_ERROR);
  const parsed = servicesEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(INVALID_SERVICES_ERROR);
  }
  return parsed.data.data;
}

async function postCounterTicket(url: string, body: unknown): Promise<CounterTicket> {
  const payload = await requestCounterJson(url, undefined, DEFAULT_MUTATION_ERROR, {
    method: 'POST',
    body,
  });
  const parsed = ticketEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(INVALID_TICKET_ERROR);
  }
  return parsed.data.data;
}

async function sendCounterTicketRequest(
  url: string,
  method: 'POST' | 'PATCH',
  body: unknown,
  fallbackMessage: string
): Promise<CounterTicket> {
  const payload = await requestCounterJson(url, undefined, fallbackMessage, { method, body });
  const parsed = ticketEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(INVALID_TICKET_ERROR);
  }
  return parsed.data.data;
}

/**
 * Calls `POST /api/counter/queue/call-next` with the selected Service and
 * trimmed Call Label, returning the newly called Queue Ticket.
 */
export async function callNextTicket(input: CallNextRequest): Promise<CounterTicket> {
  return postCounterTicket('/api/counter/queue/call-next', input);
}

/**
 * Calls `POST /api/counter/queue/tickets/{id}/recall` with `expectedVersion`
 * and the current Call Label.
 */
export async function recallTicket(
  ticketId: string,
  input: TicketTransitionRequest
): Promise<CounterTicket> {
  return postCounterTicket(
    `/api/counter/queue/tickets/${encodeURIComponent(ticketId)}/recall`,
    input
  );
}

/**
 * Calls `POST /api/counter/queue/tickets/{id}/serve` with `expectedVersion`
 * and an optional explicit `providerId`.
 */
export async function serveTicket(
  ticketId: string,
  input: ServeTicketRequest
): Promise<CounterTicket> {
  return postCounterTicket(
    `/api/counter/queue/tickets/${encodeURIComponent(ticketId)}/serve`,
    input
  );
}

/**
 * Calls `POST /api/counter/queue/tickets/{id}/complete` with `expectedVersion`.
 */
export async function completeTicket(
  ticketId: string,
  input: TicketTransitionRequest
): Promise<CounterTicket> {
  return postCounterTicket(
    `/api/counter/queue/tickets/${encodeURIComponent(ticketId)}/complete`,
    input
  );
}

/**
 * Calls `POST /api/counter/queue/tickets/{id}/no-show` with `expectedVersion`.
 */
export async function markTicketNoShow(
  ticketId: string,
  input: TicketTransitionRequest
): Promise<CounterTicket> {
  return postCounterTicket(
    `/api/counter/queue/tickets/${encodeURIComponent(ticketId)}/no-show`,
    input
  );
}

/**
 * Calls `PATCH /api/counter/queue/tickets/{id}/provider` for Consensual Service
 * Point Reassignment of a `WAITING` or `CALLING` Queue Ticket, forwarding
 * `expectedVersion` and the optional operational reason.
 */
export async function reassignTicketServicePoint(
  ticketId: string,
  input: ReassignTicketProviderRequest
): Promise<CounterTicket> {
  return sendCounterTicketRequest(
    `/api/counter/queue/tickets/${encodeURIComponent(ticketId.trim())}/provider`,
    'PATCH',
    input,
    DEFAULT_REASSIGNMENT_ERROR
  );
}

/**
 * Calls `POST /api/counter/queue/tickets/{id}/immediate-intake` to admit a
 * `WAITING` or `CALLING` Queue Ticket straight into `SERVING` with
 * `expectedVersion` forwarding.
 */
export async function immediateIntakeTicket(
  ticketId: string,
  input: ImmediateIntakeTicketRequest
): Promise<CounterTicket> {
  return sendCounterTicketRequest(
    `/api/counter/queue/tickets/${encodeURIComponent(ticketId.trim())}/immediate-intake`,
    'POST',
    input,
    DEFAULT_IMMEDIATE_INTAKE_ERROR
  );
}
