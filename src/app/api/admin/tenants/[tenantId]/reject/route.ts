import { z } from 'zod';

import { TENANT_ALREADY_PROCESSED_MESSAGE } from '@/features/platform/tenant.types';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import {
  buildPlatformAdminProxyErrorResponse,
  buildPlatformAdminSuccessResponse,
  proxyPlatformAdminBackend,
  requirePlatformAdminBff,
} from '@/lib/bff/platform-admin-auth';

const rejectBodySchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, 'Vui lòng nhập lý do từ chối hồ sơ.')
    .max(500, 'Lý do từ chối không vượt quá 500 ký tự.'),
});

/**
 * Rejects a `PENDING_APPROVAL` Tenant (`POST /api/admin/tenants/[tenantId]/reject`).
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

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return buildBffErrorResponse(400, 'SYS_002', 'Dữ liệu gửi lên không hợp lệ.');
  }

  const parsed = rejectBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? 'Vui lòng nhập lý do từ chối hồ sơ.';
    return buildBffErrorResponse(400, 'TENANT_020', message, {
      data: { reason: message },
    });
  }

  const proxy = await proxyPlatformAdminBackend({
    auth,
    method: 'POST',
    path: `/api/v1/central/tenants/${encodeURIComponent(trimmedId)}/reject`,
    body: { reason: parsed.data.reason },
  });

  if (!proxy.ok) {
    return buildPlatformAdminProxyErrorResponse(proxy, {
      networkErrorMessage: 'Không thể kết nối đến nền tảng quản lý cơ sở. Vui lòng thử lại sau.',
      invalidJsonMessage: 'Phản hồi từ chối hồ sơ không hợp lệ.',
      domainErrorOverrides: {
        TENANT_020: {
          status: 400,
          message: 'Vui lòng nhập lý do từ chối hồ sơ.',
          extra: { data: { reason: 'Vui lòng nhập lý do từ chối hồ sơ.' } },
        },
        TENANT_019: {
          status: 409,
          message: TENANT_ALREADY_PROCESSED_MESSAGE,
        },
      },
    });
  }

  return buildPlatformAdminSuccessResponse(proxy.payload);
}
