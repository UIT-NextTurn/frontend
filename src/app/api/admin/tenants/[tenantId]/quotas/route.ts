import { NextResponse } from 'next/server';

import { validateQuotaInputs } from '@/features/platform/quota-preset';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import {
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
  mapBackendErrorEnvelope,
  parseBackendSuccessEnvelope,
} from '@/lib/bff/envelope';
import { requirePlatformAdminBff } from '@/lib/bff/platform-admin-auth';

/**
 * Updates an `ACTIVE` Tenant's quotas (`PUT /api/admin/tenants/[tenantId]/quotas`).
 * Mirrors `validateQuotaInputs` before calling backend (`400 SYS_002` with field
 * errors) and maps `TENANT_012`, `TENANT_013`, `TENANT_014`, and `SYS_005`.
 */
export async function PUT(request: Request, { params }: { params: Promise<{ tenantId: string }> }) {
  const csrfError = enforceCsrfProtection(request);
  if (csrfError) {
    return csrfError;
  }

  const auth = await requirePlatformAdminBff();
  if (!auth.ok) {
    return auth.response;
  }

  const { tenantId } = await params;
  const trimmedId = tenantId.trim();
  if (!trimmedId) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã định danh cơ sở không hợp lệ.');
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return buildBffErrorResponse(400, 'SYS_002', 'Dữ liệu hạn ngạch không hợp lệ.');
  }

  const validated = validateQuotaInputs(rawBody);
  if (!validated.ok) {
    return buildBffErrorResponse(
      400,
      'SYS_002',
      'Vui lòng kiểm tra lại các giá trị hạn ngạch được đánh dấu.',
      { data: validated.fieldErrors }
    );
  }

  let upstream: Response;
  try {
    upstream = await fetch(
      `${auth.backendUrl}/api/v1/central/tenants/${encodeURIComponent(trimmedId)}/quotas`,
      {
        method: 'PUT',
        cache: 'no-store',
        credentials: 'omit',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${auth.accessToken}`,
        },
        body: JSON.stringify(validated.data),
      }
    );
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Không thể kết nối đến hệ thống cập nhật hạn ngạch. Vui lòng thử lại sau.'
    );
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return buildBffErrorResponse(
      upstream.status === 503 ? 503 : 502,
      'SYS_001',
      'Phản hồi cập nhật hạn ngạch không hợp lệ.'
    );
  }

  if (!upstream.ok) {
    const mapped = mapBackendErrorEnvelope({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });

    if (mapped.errorCode === 'TENANT_012') {
      return buildBffErrorResponse(
        400,
        'TENANT_012',
        'Không thể đặt hạn ngạch nhân sự thấp hơn số nhân sự đang hoạt động.'
      );
    }

    if (mapped.errorCode === 'TENANT_013') {
      return buildBffErrorResponse(
        400,
        'TENANT_013',
        'Chỉ có thể điều chỉnh hạn ngạch khi cơ sở đang ở trạng thái hoạt động.'
      );
    }

    if (mapped.errorCode === 'TENANT_014') {
      return buildBffErrorResponse(
        400,
        'TENANT_014',
        'Giá trị hạn ngạch không hợp lệ. Vui lòng kiểm tra lại và thử lại.'
      );
    }

    if (mapped.errorCode === 'SYS_005') {
      return buildBffErrorResponse(
        500,
        'SYS_005',
        'Không thể lưu thay đổi hạn ngạch do lỗi cơ sở dữ liệu. Vui lòng thử lại.'
      );
    }

    return buildMappedBackendErrorResponse({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });
  }

  const envelope = parseBackendSuccessEnvelope(payload);
  return NextResponse.json(
    { success: true, data: envelope ? envelope.data : payload },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
