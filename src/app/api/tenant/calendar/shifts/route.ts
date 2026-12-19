import { NextResponse } from 'next/server';
import { z } from 'zod';

import {
  CALENDAR_DOMAIN_ERROR_MESSAGES,
  createShiftSchema,
  resolveRecurrenceDates,
  shiftResponseSchema,
} from '@/features/tenant-admin/schedule/schedule.schema';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildTenantProxyErrorResponse,
  proxyTenantBackend,
  readJsonBody,
  requireTenantAdminSession,
} from '@/lib/bff/tenant-admin-auth';

export async function GET(request: Request) {
  const auth = await requireTenantAdminSession(request);
  if (!auth.ok) {
    return auth.response;
  }

  const url = new URL(request.url);
  const result = await proxyTenantBackend({
    path: '/api/v1/calendar/shifts',
    method: 'GET',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    query: {
      workDate: url.searchParams.get('workDate') ?? undefined,
      startDate: url.searchParams.get('startDate') ?? undefined,
      endDate: url.searchParams.get('endDate') ?? undefined,
      staffId: url.searchParams.get('staffId') ?? undefined,
      serviceId: url.searchParams.get('serviceId') ?? undefined,
      status: url.searchParams.get('status') ?? undefined,
    },
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, CALENDAR_DOMAIN_ERROR_MESSAGES);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const parsed = z.array(shiftResponseSchema).safeParse(envelope?.data);
  if (!parsed.success) {
    return buildBffErrorResponse(
      502,
      'SYS_005',
      'Dữ liệu lịch ca làm việc trả về không hợp lệ. Vui lòng thử lại.'
    );
  }

  return NextResponse.json({ success: true, data: parsed.data });
}

export async function POST(request: Request) {
  const auth = await requireTenantAdminSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const rawBody = await readJsonBody(request);
  const parsed = createShiftSchema.safeParse(rawBody);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (typeof key === 'string' && !fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    return buildBffErrorResponse(
      400,
      'SYS_002',
      'Dữ liệu tạo ca làm việc không hợp lệ. Vui lòng kiểm tra lại.',
      { data: fieldErrors }
    );
  }

  const dates = resolveRecurrenceDates({
    workDate: parsed.data.workDate,
    repeatUntil: parsed.data.repeatUntil || undefined,
    repeatDays: parsed.data.repeatDays,
  });

  if (dates.length === 0 || dates.length > 90) {
    return buildBffErrorResponse(
      400,
      'SYS_002',
      'Số lượng ca tạo trong một lần phải từ 1 đến 90 ca.'
    );
  }

  const body: Record<string, unknown> = {
    staffId: parsed.data.staffId,
    serviceId: parsed.data.serviceId,
    workDate: parsed.data.workDate,
    shiftStart:
      parsed.data.shiftStart.length === 5 ? `${parsed.data.shiftStart}:00` : parsed.data.shiftStart,
    shiftEnd:
      parsed.data.shiftEnd.length === 5 ? `${parsed.data.shiftEnd}:00` : parsed.data.shiftEnd,
  };
  if (parsed.data.repeatUntil) {
    body.repeatUntil = parsed.data.repeatUntil;
    if (parsed.data.repeatDays.length > 0) {
      body.repeatDays = parsed.data.repeatDays;
    }
  }

  const result = await proxyTenantBackend({
    path: '/api/v1/calendar/shifts',
    method: 'POST',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    body,
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, CALENDAR_DOMAIN_ERROR_MESSAGES);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  return NextResponse.json({ success: true, data: envelope?.data ?? null }, { status: 201 });
}
