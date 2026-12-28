/** @jest-environment node */

import { PUBLIC_CHECKIN_ERROR_MESSAGES } from '@/lib/bff/public-check-in';

import { GET } from './route';

const BACKEND_ORIGIN = 'http://backend.internal:8080';

function routeContext(tenantSlug: string): { params: Promise<{ tenantSlug: string }> } {
  return { params: Promise.resolve({ tenantSlug }) };
}

describe('GET /api/public/[tenantSlug]/check-in/resolve', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: BACKEND_ORIGIN };
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('rejects missing token before calling backend', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    const response = await GET(
      new Request('http://localhost:3000/api/public/clinic-sai-gon/check-in/resolve'),
      routeContext('clinic-sai-gon')
    );

    expect(response.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('resolves reception QR token with X-Tenant-Code and filters INACTIVE services', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            tenantCode: 'clinic-sai-gon',
            tenantName: 'Phòng khám Sài Gòn',
            receptionPointId: 'rp-1',
            pointCode: 'RP-01',
            pointName: 'Quầy tiếp đón sảnh chính',
            locationLabel: 'Tầng 1 - Sảnh A',
            qrMode: 'DYNAMIC',
            scopedService: null,
            availableServices: [
              {
                id: 'svc-1',
                serviceCode: 'SVC-01',
                serviceName: 'Khám nội',
                standardDuration: 15,
                price: 150000,
                status: 'ACTIVE',
              },
              {
                id: 'svc-2',
                serviceCode: 'SVC-02',
                serviceName: 'Dịch vụ ngưng',
                standardDuration: 20,
                price: 200000,
                status: 'INACTIVE',
              },
            ],
            supportsAppointmentCheckIn: true,
            supportsWalkIn: true,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await GET(
      new Request(
        'http://localhost:3000/api/public/clinic-sai-gon/check-in/resolve?token=dyn-tok-1'
      ),
      routeContext('clinic-sai-gon')
    );

    expect(response.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledWith(
      `${BACKEND_ORIGIN}/api/v1/public/check-in/resolve?token=dyn-tok-1`,
      expect.objectContaining({
        headers: expect.objectContaining({ 'X-Tenant-Code': 'clinic-sai-gon' }),
      })
    );

    const json = (await response.json()) as {
      data: { availableServices: Array<{ id: string }> };
    };
    expect(json.data.availableServices.map((s) => s.id)).toEqual(['svc-1']);
  });

  it.each([
    ['CHECKIN_005', 400, PUBLIC_CHECKIN_ERROR_MESSAGES.CHECKIN_005],
    ['CHECKIN_003', 400, PUBLIC_CHECKIN_ERROR_MESSAGES.CHECKIN_003],
    ['CHECKIN_004', 400, PUBLIC_CHECKIN_ERROR_MESSAGES.CHECKIN_004],
    ['CHECKIN_001', 404, PUBLIC_CHECKIN_ERROR_MESSAGES.CHECKIN_001],
  ] as const)(
    'maps %s to canonical Vietnamese copy without raw error codes',
    async (code, status, expectedMessage) => {
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: code, message: 'raw msg' }), {
          status,
          headers: { 'content-type': 'application/json' },
        })
      );

      const response = await GET(
        new Request('http://localhost:3000/api/public/clinic-sai-gon/check-in/resolve?token=tok'),
        routeContext('clinic-sai-gon')
      );

      const json = (await response.json()) as { errorCode: string; message: string };
      expect(json.errorCode).toBe(code);
      expect(json.message).toBe(expectedMessage);
      expect(json.message).not.toContain(code);
    }
  );
});
