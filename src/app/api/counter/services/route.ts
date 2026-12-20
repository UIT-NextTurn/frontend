import { NextResponse } from 'next/server';
import { z } from 'zod';

import { counterServiceSchema } from '@/features/counter/counter-snapshot.schema';
import {
  buildCounterProxyErrorResponse,
  proxyCounterBackend,
  requireCounterSession,
} from '@/lib/bff/counter-auth';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';

const INVALID_SERVICES_MESSAGE = 'Dữ liệu danh mục dịch vụ trả về không hợp lệ. Vui lòng thử lại.';

const PUBLIC_SERVICES_QUERY = {
  page: '0',
  size: '100',
  sort: 'serviceCode,asc',
};

/**
 * Proxies the public Service catalog as cached metadata for `standardDuration`
 * and Service Point reservation calculations. Only ACTIVE Services are exposed.
 */
export async function GET(request: Request) {
  const auth = await requireCounterSession(request);
  if (!auth.ok) {
    return auth.response;
  }

  const result = await proxyCounterBackend({
    path: '/api/v1/public/services',
    method: 'GET',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    query: PUBLIC_SERVICES_QUERY,
  });

  if (!result.ok) {
    return buildCounterProxyErrorResponse(result);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const services = z.array(counterServiceSchema).safeParse(envelope?.data);
  if (!services.success) {
    return buildBffErrorResponse(502, 'SYS_005', INVALID_SERVICES_MESSAGE);
  }

  return NextResponse.json(
    {
      success: true,
      data: services.data.filter((service) => service.status === 'ACTIVE'),
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}
