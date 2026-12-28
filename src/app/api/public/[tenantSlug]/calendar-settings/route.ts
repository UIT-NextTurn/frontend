import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { bookingPolicyEnvelopeSchema } from '@/features/discovery/discovery.schemas';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import {
  buildPublicJsonResponse,
  buildPublicProxyErrorResponse,
  proxyPublicBackend,
} from '@/lib/bff/public-backend-proxy';

/**
 * Public booking policy BFF proxy for the Tenant discovery screen. The Tenant
 * code comes from the route segment and is injected server-side. Only the three
 * policy numbers used by the banner are forwarded to the browser.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ tenantSlug: string }> }
) {
  void request;
  const { tenantSlug } = await params;
  const parsedTenantCode = tenantCodeSchema.safeParse(tenantSlug);
  if (!parsedTenantCode.success) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã cơ sở không hợp lệ.');
  }

  const proxied = await proxyPublicBackend({
    path: '/api/v1/public/calendar/settings',
    tenantCode: parsedTenantCode.data,
    messages: {
      configError: 'Nền tảng đặt lịch chưa sẵn sàng. Vui lòng thử lại sau.',
      networkError: 'Không thể kết nối đến nền tảng đặt lịch. Vui lòng thử lại sau.',
      invalidJson: 'Phản hồi chính sách đặt hẹn không hợp lệ. Vui lòng thử lại sau.',
    },
  });
  if (!proxied.ok) {
    return buildPublicProxyErrorResponse(proxied);
  }

  const parsedPolicy = bookingPolicyEnvelopeSchema.safeParse(proxied.payload);
  if (!parsedPolicy.success) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Phản hồi chính sách đặt hẹn không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  return buildPublicJsonResponse(parsedPolicy.data.data);
}
