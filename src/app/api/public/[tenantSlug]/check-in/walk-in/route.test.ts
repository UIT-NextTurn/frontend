/** @jest-environment node */

import { MISSING_RECEPTION_POINT_MESSAGE } from '@/lib/bff/reception-guard';

import { POST } from './route';

const BACKEND_ORIGIN = 'http://backend.internal:8080';

function routeContext(tenantSlug: string): { params: Promise<{ tenantSlug: string }> } {
  return { params: Promise.resolve({ tenantSlug }) };
}

function makeRequest(body: unknown): Request {
  return new Request('http://localhost:3000/api/public/clinic-sai-gon/check-in/walk-in', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost:3000',
    },
    body: JSON.stringify(body),
  });
}

describe('POST /api/public/[tenantSlug]/check-in/walk-in', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: BACKEND_ORIGIN };
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('rejects missing receptionQrToken before calling backend', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    const response = await POST(
      makeRequest({ serviceId: 'svc-1', customerPhone: '0901234567' }),
      routeContext('clinic-sai-gon')
    );

    expect(response.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
    const json = (await response.json()) as { message: string };
    expect(json.message).toBe(MISSING_RECEPTION_POINT_MESSAGE);
  });

  it('rejects placeholder phone 0000000000 before calling backend', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    const response = await POST(
      makeRequest({
        serviceId: 'svc-1',
        customerPhone: '0000000000',
        receptionQrToken: 'rp-tok-1',
      }),
      routeContext('clinic-sai-gon')
    );

    expect(response.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('issues walk-in ticket and strips PII', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            ticketCode: 'W-005',
            status: 'WAITING',
            customerType: 'WALK_IN',
            serviceName: 'Khám nội',
            receptionPointId: 'rp-1',
            receptionPointName: 'Quầy 1',
            customerName: 'Trần Văn B',
            customerPhone: '0901234567',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await POST(
      makeRequest({
        serviceId: 'svc-1',
        customerPhone: '0901234567',
        receptionQrToken: 'rp-tok-1',
      }),
      routeContext('clinic-sai-gon')
    );

    expect(response.status).toBe(200);
    const json = (await response.json()) as { data: Record<string, unknown> };
    expect(json.data.ticketCode).toBe('W-005');
    expect(json.data).not.toHaveProperty('customerPhone');
    expect(json.data).not.toHaveProperty('customerName');
  });

  it('maps TICKET_015, TICKET_011, and CHECKIN_005 without exposing raw error codes', async () => {
    for (const [code, status] of [
      ['TICKET_015', 409],
      ['TICKET_011', 400],
      ['CHECKIN_005', 400],
    ] as const) {
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: code, message: 'raw' }), {
          status,
          headers: { 'content-type': 'application/json' },
        })
      );

      const res = await POST(
        makeRequest({
          serviceId: 'svc-1',
          customerPhone: '0901234567',
          receptionQrToken: 'rp-tok-1',
        }),
        routeContext('clinic-sai-gon')
      );
      const json = (await res.json()) as { errorCode: string; message: string };
      expect(json.errorCode).toBe(code);
      expect(json.message).not.toContain(code);
    }
  });
});
