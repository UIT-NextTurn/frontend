import { NextResponse } from 'next/server';

import {
  CALENDAR_DOMAIN_ERROR_MESSAGES,
  shiftResponseSchema,
  updateShiftSchema,
} from '@/features/tenant-admin/schedule/schedule.schema';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildTenantProxyErrorResponse,
  proxyTenantBackend,
  readJsonBody,
  requireTenantAdminSession,
} from '@/lib/bff/tenant-admin-auth';

interface ShiftRouteContext {
  params: Promise<{ shiftId: string }>;
}

export async function GET(request: Request, context: ShiftRouteContext) {
  const auth = await requireTenantAdminSession(request);
  if (!auth.ok) {
    return auth.response;
  }

  const { shiftId } = await context.params;
  const result = await proxyTenantBackend({
    path: `/api/v1/calendar/shifts/${encodeURIComponent(shiftId)}`,
    method: 'GET',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, CALENDAR_DOMAIN_ERROR_MESSAGES);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const shift = shiftResponseSchema.safeParse(envelope?.data);
  if (!shift.success) {
    return buildBffErrorResponse(502, 'SYS_005', 'Không thể đọc thông tin ca làm việc.');
  }

  return NextResponse.json({ success: true, data: shift.data });
}

export async function PUT(request: Request, context: ShiftRouteContext) {
  const auth = await requireTenantAdminSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const rawBody = await readJsonBody(request);
  const parsed = updateShiftSchema.safeParse(rawBody);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (typeof key === 'string' && !fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    return buildBffErrorResponse(400, 'SYS_002', 'Khung giờ ca làm việc không hợp lệ.', {
      data: fieldErrors,
    });
  }

  const { shiftId } = await context.params;
  const result = await proxyTenantBackend({
    path: `/api/v1/calendar/shifts/${encodeURIComponent(shiftId)}`,
    method: 'PUT',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    body: {
      shiftStart:
        parsed.data.shiftStart.length === 5
          ? `${parsed.data.shiftStart}:00`
          : parsed.data.shiftStart,
      shiftEnd:
        parsed.data.shiftEnd.length === 5 ? `${parsed.data.shiftEnd}:00` : parsed.data.shiftEnd,
    },
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, CALENDAR_DOMAIN_ERROR_MESSAGES);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const shift = shiftResponseSchema.safeParse(envelope?.data);
  if (!shift.success) {
    return buildBffErrorResponse(
      502,
      'SYS_005',
      'Không thể đọc thông tin ca làm việc sau khi cập nhật.'
    );
  }

  return NextResponse.json({ success: true, data: shift.data });
}
