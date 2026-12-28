import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildPublicJsonResponse,
  buildPublicProxyErrorResponse,
  proxyPublicBackend,
} from '@/lib/bff/public-backend-proxy';
import { mapPublicCheckInErrorResponse } from '@/lib/bff/public-check-in';
import { isRecord, readBoolean, readNumber, readString } from '@/lib/sse/projection';

interface ProjectedCheckInService {
  id: string;
  serviceCode: string | null;
  serviceName: string;
  standardDuration: number | null;
  price: number | null;
}

function projectService(raw: unknown): ProjectedCheckInService | null {
  if (!isRecord(raw)) {
    return null;
  }
  const id = readString(raw, 'id');
  const serviceName = readString(raw, 'serviceName');
  const status = readString(raw, 'status');
  if (!id || !serviceName) {
    return null;
  }
  if (status && status !== 'ACTIVE') {
    return null;
  }

  return {
    id,
    serviceCode: readString(raw, 'serviceCode'),
    serviceName,
    standardDuration: readNumber(raw, 'standardDuration'),
    price: readNumber(raw, 'price'),
  };
}

function projectResolveResponse(raw: unknown) {
  if (!isRecord(raw)) {
    return null;
  }

  const receptionPointId = readString(raw, 'receptionPointId');
  const pointName = readString(raw, 'pointName');
  if (!receptionPointId || !pointName) {
    return null;
  }

  const scopedService = projectService(raw.scopedService);
  const availableServices: ProjectedCheckInService[] = [];
  if (Array.isArray(raw.availableServices)) {
    for (const item of raw.availableServices) {
      const projected = projectService(item);
      if (projected) {
        availableServices.push(projected);
      }
    }
  }

  const qrMode = raw.qrMode === 'DYNAMIC' || raw.qrMode === 'STATIC' ? raw.qrMode : 'DYNAMIC';

  return {
    tenantCode: readString(raw, 'tenantCode'),
    tenantName: readString(raw, 'tenantName'),
    receptionPointId,
    pointCode: readString(raw, 'pointCode'),
    pointName,
    locationLabel: readString(raw, 'locationLabel'),
    qrMode,
    scopedService,
    availableServices,
    supportsAppointmentCheckIn: readBoolean(raw, 'supportsAppointmentCheckIn') ?? true,
    supportsWalkIn: readBoolean(raw, 'supportsWalkIn') ?? true,
  };
}

/**
 * Public Reception Point QR resolution BFF route. Derives `X-Tenant-Code`
 * strictly from `[tenantSlug]` and maps `CHECKIN_005`, `CHECKIN_003`,
 * `CHECKIN_004`, and `CHECKIN_001` to plain Vietnamese recovery copy.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ tenantSlug: string }> }
) {
  const { tenantSlug } = await params;
  const parsedTenantCode = tenantCodeSchema.safeParse(tenantSlug);
  if (!parsedTenantCode.success) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã cơ sở không hợp lệ.');
  }

  const token = new URL(request.url).searchParams.get('token')?.trim() ?? '';
  if (!token) {
    return buildBffErrorResponse(
      400,
      'CHECKIN_004',
      'Vui lòng quét mã QR tại điểm tiếp đón để tiếp tục.'
    );
  }

  const proxied = await proxyPublicBackend({
    path: '/api/v1/public/check-in/resolve',
    query: { token },
    tenantCode: parsedTenantCode.data,
    messages: {
      configError: 'Nền tảng tiếp đón chưa sẵn sàng. Vui lòng thử lại sau.',
      networkError: 'Không thể kết nối đến nền tảng tiếp đón. Vui lòng thử lại sau.',
      invalidJson: 'Phản hồi xác thực mã QR không hợp lệ. Vui lòng thử lại sau.',
    },
  });
  if (!proxied.ok) {
    return buildPublicProxyErrorResponse(proxied, mapPublicCheckInErrorResponse);
  }

  const envelope = parseBackendSuccessEnvelope(proxied.payload);
  const projected = projectResolveResponse(envelope ? envelope.data : proxied.payload);
  if (!projected) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Phản hồi xác thực mã QR không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  return buildPublicJsonResponse(projected);
}
