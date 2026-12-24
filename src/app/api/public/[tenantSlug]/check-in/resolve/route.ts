import { NextResponse } from 'next/server';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import {
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
  mapBackendErrorEnvelope,
  parseBackendSuccessEnvelope,
} from '@/lib/bff/envelope';
import { getServerEnv } from '@/lib/env';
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

  let backendUrl: string;
  try {
    backendUrl = getServerEnv().backendUrl;
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Nền tảng tiếp đón chưa sẵn sàng. Vui lòng thử lại sau.'
    );
  }

  const search = new URLSearchParams({ token });
  let upstream: Response;
  try {
    upstream = await fetch(`${backendUrl}/api/v1/public/check-in/resolve?${search.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'omit',
      headers: {
        Accept: 'application/json',
        'X-Tenant-Code': parsedTenantCode.data,
      },
    });
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Không thể kết nối đến nền tảng tiếp đón. Vui lòng thử lại sau.'
    );
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return buildBffErrorResponse(
      upstream.status === 503 ? 503 : 502,
      'SYS_001',
      'Phản hồi xác thực mã QR không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  if (!upstream.ok) {
    const mapped = mapBackendErrorEnvelope({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });

    if (mapped.errorCode === 'CHECKIN_005') {
      return buildBffErrorResponse(
        400,
        'CHECKIN_005',
        'Mã QR điểm tiếp đón đã hết hạn. Vui lòng quét lại mã mới nhất tại quầy.'
      );
    }
    if (mapped.errorCode === 'CHECKIN_003') {
      return buildBffErrorResponse(
        400,
        'CHECKIN_003',
        'Điểm tiếp đón hiện đang tạm ngưng. Vui lòng thử lại sau hoặc nhờ nhân viên quầy hỗ trợ.'
      );
    }
    if (mapped.errorCode === 'CHECKIN_004' || mapped.errorCode === 'CHECKIN_001') {
      return buildBffErrorResponse(
        mapped.status,
        mapped.errorCode,
        'Mã QR không hợp lệ. Vui lòng quét lại mã QR tại điểm tiếp đón.'
      );
    }

    return buildMappedBackendErrorResponse({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });
  }

  const envelope = parseBackendSuccessEnvelope(payload);
  const projected = projectResolveResponse(envelope ? envelope.data : payload);
  if (!projected) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Phản hồi xác thực mã QR không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  return NextResponse.json(
    {
      success: true,
      data: projected,
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
