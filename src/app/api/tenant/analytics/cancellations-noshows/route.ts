import { NextResponse } from 'next/server';

import { cancellationNoShowAnalyticsSchema } from '@/features/tenant-admin/analytics/analytics.schema';
import { parseAnalyticsQuery } from '@/features/tenant-admin/overview/overview-model';
import { DASHBOARD_DOMAIN_ERROR_MESSAGES } from '@/features/tenant-admin/overview/overview.schema';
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

  const parsedQuery = parseAnalyticsQuery(new URL(request.url).searchParams);
  if (!parsedQuery.ok) {
    return buildBffErrorResponse(400, parsedQuery.errorCode, parsedQuery.message);
  }

  const { preset, fromDate, toDate, serviceId, staffId } = parsedQuery.query;
  const result = await proxyTenantBackend({
    path: '/api/v1/dashboard/analytics/cancellations-noshows',
    method: 'GET',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    query: { preset, fromDate, toDate, serviceId, staffId },
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, DASHBOARD_DOMAIN_ERROR_MESSAGES);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const parsed = cancellationNoShowAnalyticsSchema.safeParse(envelope?.data);
  if (!parsed.success) {
    return buildBffErrorResponse(
      502,
      'SYS_005',
      'Dữ liệu hủy lịch và vắng mặt trả về không hợp lệ. Vui lòng thử lại.'
    );
  }

  return NextResponse.json(
    { success: true, data: parsed.data },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
