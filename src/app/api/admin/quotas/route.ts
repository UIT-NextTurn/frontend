import {
  buildPlatformAdminProxyErrorResponse,
  buildPlatformAdminSuccessResponse,
  proxyPlatformAdminBackend,
  requirePlatformAdminBff,
} from '@/lib/bff/platform-admin-auth';

const ALLOWED_FILTERS = new Set(['ALL', 'TICKET_EXCEEDED', 'STAFF_WARNING']);

function sanitizeFilter(raw: string | null): 'ALL' | 'TICKET_EXCEEDED' | 'STAFF_WARNING' {
  const normalized = raw?.trim().toUpperCase() ?? 'ALL';
  return ALLOWED_FILTERS.has(normalized)
    ? (normalized as 'ALL' | 'TICKET_EXCEEDED' | 'STAFF_WARNING')
    : 'ALL';
}

/**
 * Unpaged Platform Quota Watchboard BFF route (`GET /api/admin/quotas`).
 * Proxies `GET /api/v1/central/dashboard/quotas` without BFF pagination.
 */
export async function GET(request: Request) {
  const auth = await requirePlatformAdminBff();
  if (!auth.ok) {
    return auth.response;
  }

  const filter = sanitizeFilter(new URL(request.url).searchParams.get('filter'));

  const proxy = await proxyPlatformAdminBackend({
    auth,
    method: 'GET',
    path: '/api/v1/central/dashboard/quotas',
    query: { filter },
  });

  if (!proxy.ok) {
    return buildPlatformAdminProxyErrorResponse(proxy, {
      networkErrorMessage: 'Không thể kết nối đến bảng theo dõi hạn ngạch. Vui lòng thử lại sau.',
      invalidJsonMessage: 'Phản hồi theo dõi hạn ngạch không hợp lệ.',
    });
  }

  return buildPlatformAdminSuccessResponse(proxy.payload);
}
