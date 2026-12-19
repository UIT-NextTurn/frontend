import { NextResponse } from 'next/server';

import {
  createServiceSchema,
  SERVICE_DOMAIN_ERROR_MESSAGES,
  serviceResponseSchema,
  serviceStatusSchema,
} from '@/features/tenant-admin/services/service-catalog.schema';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import { normalizePaginatedResult, resolvePageRequest } from '@/lib/bff/pagination';
import { buildSortQuery } from '@/lib/bff/sort';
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
  const pageReq = resolvePageRequest({
    page: url.searchParams.get('page'),
    size: url.searchParams.get('size'),
  });
  const sortQuery = buildSortQuery('services', {
    sort: url.searchParams.get('sort'),
    dir: url.searchParams.get('dir'),
  });

  const keyword = url.searchParams.get('keyword')?.trim() || undefined;
  const rawStatus = url.searchParams.get('status')?.trim();
  const parsedStatus = serviceStatusSchema.safeParse(rawStatus);
  const status = parsedStatus.success ? parsedStatus.data : undefined;

  const result = await proxyTenantBackend({
    path: '/api/v1/services',
    method: 'GET',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    query: {
      page: String(pageReq.backendPage),
      size: String(pageReq.size),
      ...sortQuery,
      keyword,
      status,
    },
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, SERVICE_DOMAIN_ERROR_MESSAGES);
  }

  const normalized = normalizePaginatedResult(result.payload, serviceResponseSchema);
  if (!normalized) {
    return buildBffErrorResponse(
      502,
      'SYS_005',
      'Dữ liệu danh mục dịch vụ trả về không hợp lệ. Vui lòng thử lại.'
    );
  }

  return NextResponse.json({
    success: true,
    data: normalized,
  });
}

export async function POST(request: Request) {
  const auth = await requireTenantAdminSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const rawBody = await readJsonBody(request);
  const parsed = createServiceSchema.safeParse(rawBody);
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
      'Dữ liệu gửi lên không hợp lệ. Vui lòng kiểm tra lại các trường được đánh dấu.',
      { data: fieldErrors }
    );
  }

  const result = await proxyTenantBackend({
    path: '/api/v1/services',
    method: 'POST',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    body: parsed.data,
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, SERVICE_DOMAIN_ERROR_MESSAGES);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const service = serviceResponseSchema.safeParse(envelope?.data);
  if (!service.success) {
    return buildBffErrorResponse(
      502,
      'SYS_005',
      'Không thể đọc thông tin dịch vụ vừa tạo. Vui lòng làm mới danh sách.'
    );
  }

  return NextResponse.json({ success: true, data: service.data }, { status: 201 });
}
