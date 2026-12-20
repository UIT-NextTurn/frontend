import { NextResponse } from 'next/server';
import { z } from 'zod';

import {
  CALENDAR_DOMAIN_ERROR_MESSAGES,
  timeSlotResponseSchema,
} from '@/features/tenant-admin/schedule/schedule.schema';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildTenantProxyErrorResponse,
  proxyTenantBackend,
  requireTenantAdminSession,
} from '@/lib/bff/tenant-admin-auth';

export async function GET(request: Request) {
  const auth = await requireTenantAdminSession(request);
  if (!auth.ok) {
    return auth.response;
  }

  const url = new URL(request.url);
  const serviceId = url.searchParams.get('serviceId')?.trim();
  const workDate = url.searchParams.get('workDate')?.trim();
  const availableOnly = url.searchParams.get('availableOnly') ?? 'false';

  if (!serviceId || !workDate) {
    return buildBffErrorResponse(
      400,
      'SYS_006',
      'Vui lòng chọn dịch vụ và ngày làm việc để kiểm tra khung giờ.'
    );
  }

  const result = await proxyTenantBackend({
    path: '/api/v1/calendar/slots',
    method: 'GET',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    query: {
      serviceId,
      workDate,
      availableOnly,
    },
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, CALENDAR_DOMAIN_ERROR_MESSAGES);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const parsed = z.array(timeSlotResponseSchema).safeParse(envelope?.data);
  if (!parsed.success) {
    return buildBffErrorResponse(
      502,
      'SYS_005',
      'Dữ liệu khung giờ trả về không hợp lệ. Vui lòng thử lại.'
    );
  }

  return NextResponse.json({ success: true, data: parsed.data });
}
