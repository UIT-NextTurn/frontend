/** @jest-environment node */

import { PUBLIC_CHECKIN_ERROR_MESSAGES } from '@/lib/bff/public-check-in';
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

  it.each([
    ['TICKET_010', 400, 'tạm ngưng tiếp nhận'],
    ['TICKET_016', 409, 'xử lý nhiều yêu cầu cùng lúc'],
  ] as const)(
    'maps %s (%i) to specific Vietnamese recovery copy without exposing raw codes',
    async (code, status, expectedFragment) => {
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: code, message: `raw ${code}` }), {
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
      expect(res.status).toBe(status);
      const json = (await res.json()) as { errorCode: string; message: string };
      expect(json.errorCode).toBe(code);
      expect(json.message).toContain(expectedFragment);
      expect(json.message).not.toContain(code);
      expect(json.message).not.toMatch(/\b[A-Z][A-Z0-9]*_\d{3}\b/);
    }
  );

  it('maps 429 TICKET_017 with Retry-After: 5 to daily quota copy without a 5-second retry prompt', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'TICKET_017',
          message: 'Cơ sở đã đạt hạn ngạch cấp vé hàng ngày theo gói thuê bao.',
        }),
        {
          status: 429,
          headers: {
            'content-type': 'application/json',
            'retry-after': '5',
          },
        }
      )
    );

    const res = await POST(
      makeRequest({
        serviceId: 'svc-1',
        customerPhone: '0901234567',
        receptionQrToken: 'rp-tok-1',
      }),
      routeContext('clinic-sai-gon')
    );
    expect(res.status).toBe(429);
    const json = (await res.json()) as { errorCode: string; message: string };
    expect(json.errorCode).toBe('TICKET_017');
    expect(json.message).toContain('hạn ngạch');
    expect(json.message).not.toContain('5 giây');
    expect(json.message).not.toContain('TICKET_017');
  });

  it.each([
    ['CHECKIN_005', 400, PUBLIC_CHECKIN_ERROR_MESSAGES.CHECKIN_005],
    ['CHECKIN_003', 400, PUBLIC_CHECKIN_ERROR_MESSAGES.CHECKIN_003],
    ['CHECKIN_004', 400, PUBLIC_CHECKIN_ERROR_MESSAGES.CHECKIN_004],
    ['CHECKIN_001', 404, PUBLIC_CHECKIN_ERROR_MESSAGES.CHECKIN_001],
  ] as const)('maps %s to canonical Vietnamese copy', async (code, status, expectedMessage) => {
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
    expect(res.status).toBe(status);
    const json = (await res.json()) as { errorCode: string; message: string };
    expect(json.errorCode).toBe(code);
    expect(json.message).toBe(expectedMessage);
  });
});
