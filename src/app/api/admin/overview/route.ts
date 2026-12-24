import {
  buildPlatformAdminProxyErrorResponse,
  buildPlatformAdminSuccessResponse,
  proxyPlatformAdminBackend,
  requirePlatformAdminBff,
} from '@/lib/bff/platform-admin-auth';

const ALLOWED_DAYS = new Set([7, 30, 90]);

function parseDaysParam(raw: string | null): 7 | 30 | 90 {
  if (!raw) {
    return 7;
  }
  const numeric = Number(raw);
  return ALLOWED_DAYS.has(numeric) ? (numeric as 7 | 30 | 90) : 7;
}

/**
 * Platform Overview telemetry BFF route (`GET /api/admin/overview?days=7|30|90`).
 * Proxies `GET /api/v1/central/dashboard/overview` using the authenticated
 * `Platform Administrator` Bearer token (no SSE subscription).
 */
export async function GET(request: Request) {
  const auth = await requirePlatformAdminBff();
  if (!auth.ok) {
    return auth.response;
  }

  const days = parseDaysParam(new URL(request.url).searchParams.get('days'));

  const proxy = await proxyPlatformAdminBackend({
    auth,
    method: 'GET',
    path: '/api/v1/central/dashboard/overview',
    query: { days: String(days) },
  });

  if (!proxy.ok) {
    return buildPlatformAdminProxyErrorResponse(proxy, {
      networkErrorMessage:
        'Không thể kết nối đến hệ thống tổng quan nền tảng. Vui lòng thử lại sau.',
      invalidJsonMessage: 'Phản hồi tổng quan nền tảng không hợp lệ. Vui lòng thử lại sau.',
    });
  }

  return buildPlatformAdminSuccessResponse(proxy.payload);
}
