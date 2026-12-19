import { NextResponse } from 'next/server';
import { z } from 'zod';

import {
  createReceptionPointSchema,
  RECEPTION_POINT_DOMAIN_ERROR_MESSAGES,
  receptionPointResponseSchema,
} from '@/features/tenant-admin/reception-points/reception-points.schema';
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

  const result = await proxyTenantBackend({
    path: '/api/v1/check-in/reception-points',
    method: 'GET',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, RECEPTION_POINT_DOMAIN_ERROR_MESSAGES);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const parsed = z.array(receptionPointResponseSchema).safeParse(envelope?.data);
  if (!parsed.success) {
    return buildBffErrorResponse(
      502,
      'SYS_005',
      'Dữ liệu điểm tiếp đón trả về không hợp lệ. Vui lòng thử lại.'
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
  const parsed = createReceptionPointSchema.safeParse(rawBody);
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

  const body: Record<string, unknown> = {
    pointCode: parsed.data.pointCode,
    pointName: parsed.data.pointName,
    qrMode: parsed.data.qrMode,
  };
  if (parsed.data.locationLabel) {
    body.locationLabel = parsed.data.locationLabel;
  }
  if (parsed.data.serviceId) {
    body.serviceId = parsed.data.serviceId;
  }
  if (parsed.data.qrMode === 'DYNAMIC' && parsed.data.rotationSeconds !== undefined) {
    body.rotationSeconds = parsed.data.rotationSeconds;
  }

  const result = await proxyTenantBackend({
    path: '/api/v1/check-in/reception-points',
    method: 'POST',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    body,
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
      'Không thể đọc thông tin điểm tiếp đón vừa tạo. Vui lòng làm mới danh sách.'
    );
  }

  return NextResponse.json({ success: true, data: point.data }, { status: 201 });
}
