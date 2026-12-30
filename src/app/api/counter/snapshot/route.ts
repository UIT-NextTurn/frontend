import { NextResponse } from 'next/server';
import { z } from 'zod';

import {
  backendCounterQueueBoardSchema,
  counterAppointmentSchema,
  counterTicketSchema,
} from '@/features/counter/counter-snapshot.schema';
import {
  buildCounterProxyErrorResponse,
  proxyCounterBackend,
  requireCounterSession,
} from '@/lib/bff/counter-auth';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import { normalizeServerTimeFromDateHeader, toTenantWorkDate } from '@/lib/bff/server-clock';
import { resolveTenantTimeZone } from '@/lib/bff/tenant-timezone';

const INVALID_SNAPSHOT_MESSAGE = 'Dữ liệu bảng điều phối trả về không hợp lệ. Vui lòng thử lại.';

/**
 * Shared Counter Staff snapshot BFF route. Fetches the queue board, today's
 * appointments, and today's tickets in parallel through one request and
 * returns `serverTimeUtc` derived from the upstream `Date` header.
 */
export async function GET(request: Request) {
  const auth = await requireCounterSession(request);
  if (!auth.ok) {
    return auth.response;
  }

  const url = new URL(request.url);
  const serviceId = url.searchParams.get('serviceId')?.trim() || undefined;
  const tenantTimeZone = await resolveTenantTimeZone(auth.tenantCode);
  const workDate = toTenantWorkDate(Date.now(), tenantTimeZone);

  const [boardResult, appointmentsResult, ticketsResult] = await Promise.all([
    proxyCounterBackend({
      path: '/api/v1/queue/board',
      method: 'GET',
      accessToken: auth.accessToken,
      tenantCode: auth.tenantCode,
      query: { serviceId },
    }),
    proxyCounterBackend({
      path: '/api/v1/appointments',
      method: 'GET',
      accessToken: auth.accessToken,
      tenantCode: auth.tenantCode,
    }),
    proxyCounterBackend({
      path: '/api/v1/tickets',
      method: 'GET',
      accessToken: auth.accessToken,
      tenantCode: auth.tenantCode,
      query: { workDate },
    }),
  ]);

  if (!boardResult.ok) {
    return buildCounterProxyErrorResponse(boardResult);
  }
  if (!appointmentsResult.ok) {
    return buildCounterProxyErrorResponse(appointmentsResult);
  }
  if (!ticketsResult.ok) {
    return buildCounterProxyErrorResponse(ticketsResult);
  }

  const boardEnvelope = parseBackendSuccessEnvelope(boardResult.payload);
  const board = backendCounterQueueBoardSchema.safeParse(boardEnvelope?.data);
  const appointmentsEnvelope = parseBackendSuccessEnvelope(appointmentsResult.payload);
  const appointments = z.array(counterAppointmentSchema).safeParse(appointmentsEnvelope?.data);
  const ticketsEnvelope = parseBackendSuccessEnvelope(ticketsResult.payload);
  const tickets = z.array(counterTicketSchema).safeParse(ticketsEnvelope?.data);

  if (!board.success || !appointments.success || !tickets.success) {
    return buildBffErrorResponse(502, 'SYS_005', INVALID_SNAPSHOT_MESSAGE);
  }

  const serverTimeUtc = normalizeServerTimeFromDateHeader(
    boardResult.dateHeader ?? appointmentsResult.dateHeader ?? ticketsResult.dateHeader
  );

  return NextResponse.json(
    {
      success: true,
      data: {
        board: board.data,
        appointments: appointments.data,
        tickets: tickets.data,
        serverTimeUtc,
        tenantTimeZone,
      },
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}
