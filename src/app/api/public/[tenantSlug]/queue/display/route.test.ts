/** @jest-environment node */

import { GET } from './route';

const BACKEND_ORIGIN = 'http://backend.internal:8080';

function routeContext(tenantSlug: string): { params: Promise<{ tenantSlug: string }> } {
  return { params: Promise.resolve({ tenantSlug }) };
}

describe('GET /api/public/[tenantSlug]/queue/display', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: BACKEND_ORIGIN };
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('derives X-Tenant-Code from tenantSlug and strips PII from Lobby Display cards', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            tenantCode: 'clinic-sai-gon',
            workDate: '2026-12-17',
            generatedAt: '2026-12-17T08:00:00',
            callingTickets: [
              {
                ticketCode: 'A-010',
                serviceName: 'Khám nội',
                counterLabel: 'Phòng 201',
                status: 'CALLING',
                recallCount: 0,
                calledAt: '2026-12-17T07:59:00',
                servedAt: null,
                customerName: 'Nguyễn Văn A',
                customerPhone: '0901234567',
                providerName: 'Bác sĩ Lan',
                counterStaffName: 'Lễ tân An',
              },
            ],
            servingTickets: [],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await GET(
      new Request('http://localhost:3000/api/public/clinic-sai-gon/queue/display'),
      routeContext('clinic-sai-gon')
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(fetchSpy).toHaveBeenCalledWith(
      `${BACKEND_ORIGIN}/api/v1/public/queue/display`,
      expect.objectContaining({
        method: 'GET',
        cache: 'no-store',
        credentials: 'omit',
        headers: expect.objectContaining({
          'X-Tenant-Code': 'clinic-sai-gon',
        }),
      })
    );

    const body = (await response.json()) as {
      success: boolean;
      data: { callingTickets: Array<Record<string, unknown>> };
    };
    expect(body.success).toBe(true);
    expect(body.data.callingTickets).toHaveLength(1);
    expect(body.data.callingTickets[0]).toEqual({
      ticketCode: 'A-010',
      serviceName: 'Khám nội',
      counterLabel: 'Phòng 201',
      status: 'CALLING',
      recallCount: 0,
      calledAt: '2026-12-17T07:59:00',
      servedAt: null,
    });
  });

  it('rejects invalid tenantSlug before calling backend', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    const response = await GET(
      new Request('http://localhost:3000/api/public/INVALID/queue/display'),
      routeContext('INVALID')
    );

    expect(response.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns 503 on network failure and 502 on invalid JSON', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('offline'));
    const offlineResponse = await GET(
      new Request('http://localhost:3000/api/public/clinic-sai-gon/queue/display'),
      routeContext('clinic-sai-gon')
    );
    expect(offlineResponse.status).toBe(503);

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(new Response('not-json', { status: 200 }));
    const badJsonResponse = await GET(
      new Request('http://localhost:3000/api/public/clinic-sai-gon/queue/display'),
      routeContext('clinic-sai-gon')
    );
    expect(badJsonResponse.status).toBe(502);
  });
});
