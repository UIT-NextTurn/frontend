import { NextResponse } from 'next/server';

import {
  SERVICE_DOMAIN_ERROR_MESSAGES,
  serviceResponseSchema,
  updateServiceSchema,
} from '@/features/tenant-admin/services/service-catalog.schema';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildTenantProxyErrorResponse,
  proxyTenantBackend,
  readJsonBody,
  requireTenantAdminSession,
} from '@/lib/bff/tenant-admin-auth';

interface ServiceRouteContext {
  params: Promise<{ serviceId: string }>;
}

export async function GET(request: Request, context: ServiceRouteContext) {
  const auth = await requireTenantAdminSession(request);
  if (!auth.ok) {
    return auth.response;
  }

  const { serviceId } = await context.params;
  const result = await proxyTenantBackend({
    path: `/api/v1/services/${encodeURIComponent(serviceId)}`,
    method: 'GET',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, SERVICE_DOMAIN_ERROR_MESSAGES);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const service = serviceResponseSchema.safeParse(envelope?.data);
  if (!service.success) {
    return buildBffErrorResponse(502, 'SYS_005', 'Không thể đọc thông tin dịch vụ.');
  }

  return NextResponse.json({ success: true, data: service.data });
}

export async function PUT(request: Request, context: ServiceRouteContext) {
  const auth = await requireTenantAdminSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const rawBody = await readJsonBody(request);
  const parsed = updateServiceSchema.safeParse(rawBody);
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

  const { serviceId } = await context.params;
  const result = await proxyTenantBackend({
    path: `/api/v1/services/${encodeURIComponent(serviceId)}`,
    method: 'PUT',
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
      'Không thể đọc thông tin dịch vụ vừa cập nhật. Vui lòng làm mới danh sách.'
    );
  }

  return NextResponse.json({ success: true, data: service.data });
}

export async function DELETE(request: Request, context: ServiceRouteContext) {
  const auth = await requireTenantAdminSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const { serviceId } = await context.params;
  const result = await proxyTenantBackend({
    path: `/api/v1/services/${encodeURIComponent(serviceId)}`,
    method: 'DELETE',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, SERVICE_DOMAIN_ERROR_MESSAGES);
  }

  return NextResponse.json({ success: true });
}
