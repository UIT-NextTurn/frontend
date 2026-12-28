import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildPublicJsonResponse,
  buildPublicProxyErrorResponse,
  proxyPublicBackend,
} from '@/lib/bff/public-backend-proxy';
import { projectLobbyDisplayResponse } from '@/lib/bff/public-projections';

/**
 * Unauthenticated Lobby Display snapshot BFF route. Derives `X-Tenant-Code`
 * strictly from `[tenantSlug]` and projects every card onto the 3-field
 * public allowlist (`ticketCode`, `serviceName`, `counterLabel`) plus
 * ordering/state fields, stripping all customer and staff PII.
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
    path: '/api/v1/public/queue/display',
    tenantCode: parsedTenantCode.data,
    messages: {
      configError: 'Nền tảng màn hình sảnh chưa sẵn sàng. Vui lòng thử lại sau.',
      networkError: 'Không thể kết nối đến nền tảng màn hình sảnh. Vui lòng thử lại sau.',
      invalidJson: 'Phản hồi màn hình sảnh không hợp lệ. Vui lòng thử lại sau.',
    },
  });
  if (!proxied.ok) {
    return buildPublicProxyErrorResponse(proxied);
  }

  const envelope = parseBackendSuccessEnvelope(proxied.payload);
  const projected = projectLobbyDisplayResponse(envelope ? envelope.data : proxied.payload);
  if (!projected) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Phản hồi màn hình sảnh không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  return buildPublicJsonResponse(projected);
}
