import { validateQuotaInputs } from '@/features/platform/quota-preset';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import {
  buildPlatformAdminProxyErrorResponse,
  buildPlatformAdminSuccessResponse,
  proxyPlatformAdminBackend,
  requirePlatformAdminBff,
} from '@/lib/bff/platform-admin-auth';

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

  const proxy = await proxyPlatformAdminBackend({
    auth,
    method: 'PUT',
    path: `/api/v1/central/tenants/${encodeURIComponent(trimmedId)}/quotas`,
    body: validated.data,
  });

  if (!proxy.ok) {
    return buildPlatformAdminProxyErrorResponse(proxy, {
      networkErrorMessage:
        'Không thể kết nối đến nền tảng cập nhật hạn ngạch. Vui lòng thử lại sau.',
      invalidJsonMessage: 'Phản hồi cập nhật hạn ngạch không hợp lệ.',
      domainErrorOverrides: {
        TENANT_012: {
          status: 400,
          message: 'Không thể đặt hạn ngạch nhân sự thấp hơn số nhân sự đang hoạt động.',
        },
        TENANT_013: {
          status: 400,
          message: 'Chỉ có thể điều chỉnh hạn ngạch khi cơ sở đang ở trạng thái hoạt động.',
        },
        TENANT_014: {
          status: 400,
          message: 'Giá trị hạn ngạch không hợp lệ. Vui lòng kiểm tra lại và thử lại.',
        },
        SYS_005: {
          status: 500,
          message: 'Không thể lưu thay đổi hạn ngạch do lỗi cơ sở dữ liệu. Vui lòng thử lại.',
        },
      },
    });
  }

  return buildPlatformAdminSuccessResponse(proxy.payload);
}
