import { enforceCsrfProtection } from '@/lib/bff/csrf';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import {
  buildPlatformAdminProxyErrorResponse,
  buildPlatformAdminSuccessResponse,
  proxyPlatformAdminBackend,
  requirePlatformAdminBff,
} from '@/lib/bff/platform-admin-auth';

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

  const proxy = await proxyPlatformAdminBackend({
    auth,
    method: 'GET',
    path: `/api/v1/central/tenants/${encodeURIComponent(trimmedId)}`,
  });

  if (!proxy.ok) {
    return buildPlatformAdminProxyErrorResponse(proxy, {
      networkErrorMessage: 'Không thể kết nối đến nền tảng quản lý cơ sở. Vui lòng thử lại sau.',
      invalidJsonMessage: 'Phản hồi thông tin cơ sở không hợp lệ.',
    });
  }

  return buildPlatformAdminSuccessResponse(proxy.payload);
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

  const proxy = await proxyPlatformAdminBackend({
    auth,
    method: 'DELETE',
    path: `/api/v1/central/tenants/${encodeURIComponent(trimmedId)}`,
  });

  if (!proxy.ok) {
    return buildPlatformAdminProxyErrorResponse(proxy, {
      networkErrorMessage: 'Không thể kết nối đến nền tảng quản lý cơ sở. Vui lòng thử lại sau.',
      invalidJsonMessage: 'Phản hồi xóa cơ sở không hợp lệ.',
      domainErrorOverrides: {
        TENANT_016: {
          status: 409,
          message:
            'Không thể xóa cơ sở vì đã có vé, lịch hẹn hoặc đánh giá. Bạn có thể tạm ngưng cơ sở thay thế.',
        },
      },
    });
  }

  return buildPlatformAdminSuccessResponse(null);
}
