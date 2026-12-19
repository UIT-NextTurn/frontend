import { NextResponse } from 'next/server';

import {
  RECEPTION_POINT_DOMAIN_ERROR_MESSAGES,
  receptionPointResponseSchema,
  updateReceptionPointStatusSchema,
} from '@/features/tenant-admin/reception-points/reception-points.schema';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildTenantProxyErrorResponse,
  proxyTenantBackend,
  readJsonBody,
  requireTenantAdminSession,
} from '@/lib/bff/tenant-admin-auth';

interface ReceptionPointStatusContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: ReceptionPointStatusContext) {
  const auth = await requireTenantAdminSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const rawBody = await readJsonBody(request);
  const parsed = updateReceptionPointStatusSchema.safeParse(rawBody);
  if (!parsed.success) {
    return buildBffErrorResponse(400, 'SYS_002', 'Trạng thái điểm tiếp đón không hợp lệ.');
  }

  const { id } = await context.params;
  const result = await proxyTenantBackend({
    path: `/api/v1/check-in/reception-points/${encodeURIComponent(id)}/status`,
    method: 'PATCH',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    body: parsed.data,
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, RECEPTION_POINT_DOMAIN_ERROR_MESSAGES);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const point = receptionPointResponseSchema.safeParse(envelope?.data);
  if (!point.success) {
    return buildBffErrorResponse(
      502,
      'SYS_005',
      'Không thể đọc trạng thái điểm tiếp đón sau khi cập nhật.'
    );
  }

  return NextResponse.json({ success: true, data: point.data });
}
