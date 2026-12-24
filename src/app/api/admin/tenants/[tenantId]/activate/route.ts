import { enforceCsrfProtection } from '@/lib/bff/csrf';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import {
  buildPlatformAdminProxyErrorResponse,
  buildPlatformAdminSuccessResponse,
  proxyPlatformAdminBackend,
  requirePlatformAdminBff,
} from '@/lib/bff/platform-admin-auth';

/**
 * Activates a `SUSPENDED` Tenant (`POST /api/admin/tenants/[tenantId]/activate`).
 */
export async function POST(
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
    method: 'POST',
    path: `/api/v1/central/tenants/${encodeURIComponent(trimmedId)}/activate`,
  });

  if (!proxy.ok) {
    return buildPlatformAdminProxyErrorResponse(proxy, {
      networkErrorMessage: 'Không thể kết nối đến hệ thống quản lý cơ sở. Vui lòng thử lại sau.',
      invalidJsonMessage: 'Phản hồi kích hoạt cơ sở không hợp lệ.',
    });
  }

  return buildPlatformAdminSuccessResponse(proxy.payload);
}
