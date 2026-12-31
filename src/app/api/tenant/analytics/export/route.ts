import {
  parseAnalyticsExportFormat,
  resolveAnalyticsDateRange,
  resolveReportFilename,
} from '@/features/tenant-admin/analytics/analytics-model';
import { parseAnalyticsQuery } from '@/features/tenant-admin/overview/overview-model';
import { DASHBOARD_DOMAIN_ERROR_MESSAGES } from '@/features/tenant-admin/overview/overview.schema';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { getTenantTodayIso } from '@/features/tenant-admin/schedule/schedule.schema';
import {
  buildTenantProxyErrorResponse,
  proxyTenantBackendDownload,
  requireTenantAdminSession,
} from '@/lib/bff/tenant-admin-auth';
import { resolveTenantTimeZone } from '@/lib/bff/tenant-timezone';

const DEFAULT_CONTENT_TYPES = {
  CSV: 'text/csv; charset=UTF-8',
  XLSX: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
} as const;

export async function GET(request: Request) {
  const auth = await requireTenantAdminSession(request);
  if (!auth.ok) {
    return auth.response;
  }

  const searchParams = new URL(request.url).searchParams;
  const parsedQuery = parseAnalyticsQuery(searchParams);
  if (!parsedQuery.ok) {
    return buildBffErrorResponse(400, parsedQuery.errorCode, parsedQuery.message);
  }

  const format = parseAnalyticsExportFormat(searchParams.get('format'));
  const { preset, fromDate, toDate, serviceId, staffId } = parsedQuery.query;
  const result = await proxyTenantBackendDownload({
    path: '/api/v1/dashboard/export',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    query: { format, preset, fromDate, toDate, serviceId, staffId },
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, DASHBOARD_DOMAIN_ERROR_MESSAGES);
  }

  const tenantTimeZone = await resolveTenantTimeZone(auth.tenantCode);
  const resolvedRange = resolveAnalyticsDateRange(
    parsedQuery.query,
    getTenantTodayIso(tenantTimeZone)
  );
  const filename = resolveReportFilename({
    upstreamContentDisposition: result.contentDisposition,
    tenantCode: auth.tenantCode,
    fromDate: resolvedRange.fromDate,
    toDate: resolvedRange.toDate,
    format,
  });
  const contentType = result.contentType?.trim() || DEFAULT_CONTENT_TYPES[format];

  return new Response(result.body, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
}
