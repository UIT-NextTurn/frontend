import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { publicServiceListEnvelopeSchema } from '@/features/discovery/discovery.schemas';
import { filterActiveServices } from '@/features/discovery/service-catalog';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import {
  buildPublicJsonResponse,
  buildPublicProxyErrorResponse,
  proxyPublicBackend,
} from '@/lib/bff/public-backend-proxy';

const PUBLIC_SERVICE_PAGE_SIZE = 100;

/**
 * Public Service catalog BFF proxy for the Tenant discovery screen. The Tenant
 * code comes from the route segment and is injected server-side; the browser
 * never supplies the `X-Tenant-Code` header. INACTIVE Services are removed
 * before the response leaves the BFF, and only catalog fields survive parsing,
 * so Service Point assignments never reach the client.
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
    path: `/api/v1/public/services?page=0&size=${PUBLIC_SERVICE_PAGE_SIZE}&sort=serviceCode,asc`,
    tenantCode: parsedTenantCode.data,
    messages: {
      configError: 'Nền tảng đặt lịch chưa sẵn sàng. Vui lòng thử lại sau.',
      networkError: 'Không thể kết nối đến nền tảng đặt lịch. Vui lòng thử lại sau.',
      invalidJson: 'Phản hồi danh mục dịch vụ không hợp lệ. Vui lòng thử lại sau.',
    },
  });
  if (!proxied.ok) {
    return buildPublicProxyErrorResponse(proxied);
  }

  const parsedCatalog = publicServiceListEnvelopeSchema.safeParse(proxied.payload);
  if (!parsedCatalog.success) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Phản hồi danh mục dịch vụ không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  return buildPublicJsonResponse(filterActiveServices(parsedCatalog.data.data));
}
