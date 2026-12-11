/** @jest-environment node */

import { GET } from './route';

const BACKEND_ORIGIN = 'http://backend.internal:8080';
const LOCAL_ORIGIN = 'http://localhost:3000';

function routeContext(tenantSlug: string): { params: Promise<{ tenantSlug: string }> } {
  return { params: Promise.resolve({ tenantSlug }) };
}

function servicesRequest(tenantSlug = 'pk-alpha'): Request {
  return new Request(`${LOCAL_ORIGIN}/api/public/${tenantSlug}/services`);
}

function readHeaders(init: RequestInit | undefined): Headers {
  return new Headers(init?.headers);
}

const activeService = {
  id: 'svc-1',
  serviceCode: 'SVC-0001',
  serviceName: 'Tư vấn trực tiếp',
  standardDuration: 15,
  price: 150000,
  status: 'ACTIVE',
  createdAt: '2026-11-15 15:30:00',
  updatedAt: '2026-11-15 15:30:00',
};

const inactiveService = {
  ...activeService,
  id: 'svc-2',
  serviceCode: 'SVC-0002',
  serviceName: 'Dịch vụ đã ngừng',
  status: 'INACTIVE',
};

const backendPayload = {
  timestamp: '2026-11-15 15:30:00',
  status: 200,
  success: true,
  message: 'Lấy danh mục dịch vụ cơ sở thành công',
  data: [activeService, inactiveService],
  pagination: { page: 0, size: 100, totalElements: 2, totalPages: 1 },
};

describe('GET /api/public/[tenantSlug]/services', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: BACKEND_ORIGIN };
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('proxies the public catalog with a server-derived tenant header', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(backendPayload), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const response = await GET(servicesRequest(), routeContext('pk-alpha'));

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe(
      `${BACKEND_ORIGIN}/api/v1/public/services?page=0&size=100&sort=serviceCode,asc`
    );
    expect(init?.method).toBe('GET');
    expect(init?.cache).toBe('no-store');
    expect(init?.credentials).toBe('omit');

    const headers = readHeaders(init);
    expect(headers.get('accept')).toBe('application/json');
    expect(headers.get('x-tenant-code')).toBe('pk-alpha');
    expect(headers.get('authorization')).toBeNull();
    expect(headers.get('cookie')).toBeNull();

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('filters INACTIVE services and strips any service point assignment fields', async () => {
    const payloadWithAssignments = {
      ...backendPayload,
      data: [
        {
          ...activeService,
          providerId: 'provider-1',
          specialists: [{ id: 'specialist-1', fullName: 'Bác sĩ Lan' }],
          servicePoints: [{ id: 'point-1', name: 'Phòng 201' }],
        },
        inactiveService,
      ],
    };
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify(payloadWithAssignments), { status: 200 }));

    const response = await GET(servicesRequest(), routeContext('pk-alpha'));
    const body = (await response.json()) as {
      success: boolean;
      data: Array<Record<string, unknown>>;
    };

    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({
      id: 'svc-1',
      serviceCode: 'SVC-0001',
      serviceName: 'Tư vấn trực tiếp',
      standardDuration: 15,
      price: 150000,
      status: 'ACTIVE',
    });
    const keys = Object.keys(body.data[0] ?? {});
    expect(keys).not.toContain('providerId');
    expect(keys).not.toContain('specialists');
    expect(keys).not.toContain('servicePoints');
    expect(JSON.stringify(body)).not.toContain('Phòng 201');
    expect(JSON.stringify(body)).not.toContain('Bác sĩ Lan');
  });

  it.each(['', 'AB', 'PK-ALPHA', 'pk alpha', 'pk_alpha'])(
    'rejects the invalid tenant slug %p before any backend call',
    async (tenantSlug) => {
      const fetchSpy = jest.spyOn(global, 'fetch');

      const response = await GET(servicesRequest(tenantSlug), routeContext(tenantSlug));

      expect(response.status).toBe(400);
      expect(fetchSpy).not.toHaveBeenCalled();
      await expect(response.json()).resolves.toMatchObject({
        success: false,
        errorCode: 'SYS_002',
      });
    }
  );

  it('returns 503 when the backend URL is not configured', async () => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: '' };
    const fetchSpy = jest.spyOn(global, 'fetch');

    const response = await GET(servicesRequest(), routeContext('pk-alpha'));

    expect(response.status).toBe(503);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns 503 when the backend is unreachable', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('connect ECONNREFUSED'));

    const response = await GET(servicesRequest(), routeContext('pk-alpha'));

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      errorCode: 'SYS_001',
    });
  });

  it('maps an upstream failure without echoing the raw backend message', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'SYS_001',
          message: 'Raw backend detail that must not surface verbatim.',
        }),
        { status: 500, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await GET(servicesRequest(), routeContext('pk-alpha'));

    expect(response.status).toBe(500);
    const body = (await response.json()) as { message: string };
    expect(body.message).toBe('Hệ thống đang gặp sự cố. Vui lòng thử lại sau.');
    expect(body.message).not.toContain('Raw backend');
  });

  it('returns 502 when the upstream body is not JSON', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response('<html>bad gateway</html>', { status: 200 }));

    const response = await GET(servicesRequest(), routeContext('pk-alpha'));

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      errorCode: 'SYS_001',
    });
  });

  it('returns 502 when the upstream catalog does not match the contract', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { items: [] } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const response = await GET(servicesRequest(), routeContext('pk-alpha'));

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      errorCode: 'SYS_001',
      message: 'Phản hồi danh mục dịch vụ không hợp lệ. Vui lòng thử lại sau.',
    });
  });
});
