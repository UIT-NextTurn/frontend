import { NextResponse } from 'next/server';

import { enforceCsrfProtection } from '@/lib/bff/csrf';
import {
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
  mapBackendErrorEnvelope,
  parseBackendSuccessEnvelope,
} from '@/lib/bff/envelope';
import { requirePlatformAdminBff } from '@/lib/bff/platform-admin-auth';

/**
 * Inspects one Tenant (`GET /api/admin/tenants/[tenantId]`).
 */
export async function GET(request: Request, { params }: { params: Promise<{ tenantId: string }> }) {
  void request;
  const auth = await requirePlatformAdminBff();
  if (!auth.ok) {
    return auth.response;
  }

  const { tenantId } = await params;
  const trimmedId = tenantId.trim();
  if (!trimmedId) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã định danh cơ sở không hợp lệ.');
  }

  let upstream: Response;
  try {
    upstream = await fetch(
      `${auth.backendUrl}/api/v1/central/tenants/${encodeURIComponent(trimmedId)}`,
      {
        method: 'GET',
        cache: 'no-store',
        credentials: 'omit',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${auth.accessToken}`,
        },
      }
    );
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Không thể kết nối đến hệ thống quản lý cơ sở. Vui lòng thử lại sau.'
    );
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return buildBffErrorResponse(
      upstream.status === 503 ? 503 : 502,
      'SYS_001',
      'Phản hồi thông tin cơ sở không hợp lệ.'
    );
  }

  if (!upstream.ok) {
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

/**
 * Soft-deletes a Tenant (`DELETE /api/admin/tenants/[tenantId]`).
 * Maps `409 TENANT_016` to plain Vietnamese historical-data guidance.
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ tenantId: string }> }
) {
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

  let upstream: Response;
  try {
    upstream = await fetch(
      `${auth.backendUrl}/api/v1/central/tenants/${encodeURIComponent(trimmedId)}`,
      {
        method: 'DELETE',
        cache: 'no-store',
        credentials: 'omit',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${auth.accessToken}`,
        },
      }
    );
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Không thể kết nối đến hệ thống quản lý cơ sở. Vui lòng thử lại sau.'
    );
  }

  if (upstream.status === 204) {
    return NextResponse.json({ success: true, data: null }, { status: 200 });
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return buildBffErrorResponse(
      upstream.status === 503 ? 503 : 502,
      'SYS_001',
      'Phản hồi xóa cơ sở không hợp lệ.'
    );
  }

  if (!upstream.ok) {
    const mapped = mapBackendErrorEnvelope({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });

    if (mapped.errorCode === 'TENANT_016') {
      return buildBffErrorResponse(
        409,
        'TENANT_016',
        'Không thể xóa cơ sở vì đã có vé, lịch hẹn hoặc đánh giá. Bạn có thể tạm ngưng cơ sở thay thế.'
      );
    }

    return buildMappedBackendErrorResponse({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });
  }

  return NextResponse.json(
    { success: true, data: null },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
