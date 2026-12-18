/** @jest-environment node */

import { MISSING_RECEPTION_POINT_MESSAGE } from '@/lib/bff/reception-guard';

import { POST } from './route';

const BACKEND_ORIGIN = 'http://backend.internal:8080';

function routeContext(tenantSlug: string): { params: Promise<{ tenantSlug: string }> } {
  return { params: Promise.resolve({ tenantSlug }) };
}

function makeRequest(body: unknown): Request {
  return new Request('http://localhost:3000/api/public/clinic-sai-gon/check-in/appointment', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost:3000',
    },
    body: JSON.stringify(body),
  });
}

describe('POST /api/public/[tenantSlug]/check-in/appointment', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: BACKEND_ORIGIN };
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('rejects blank receptionQrToken via Ticket 01 pre-flight guard before calling backend', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    const response = await POST(
      makeRequest({ appointmentId: 'APT-20261217-0001', receptionQrToken: '   ' }),
      routeContext('clinic-sai-gon')
    );

    expect(response.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
    const json = (await response.json()) as { message: string };
    expect(json.message).toBe(MISSING_RECEPTION_POINT_MESSAGE);
  });

  it('issues appointment ticket, strips PII, and logs telemetry if receptionPointId is null', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            ticketCode: 'A-101',
            status: 'WAITING',
            customerType: 'APPOINTMENT',
            serviceName: 'Khám tổng quát',
            receptionPointId: null,
            receptionPointName: null,
            customerName: 'Nguyễn Văn A',
            customerPhone: '0901234567',
            providerName: 'Bác sĩ Lan',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await POST(
      makeRequest({ appointmentId: 'APT-20261217-0001', receptionQrToken: 'rp-tok-1' }),
      routeContext('clinic-sai-gon')
    );

    expect(response.status).toBe(200);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(String(warnSpy.mock.calls[0]?.[0])).toContain('reception_point_missing');

    const json = (await response.json()) as { data: Record<string, unknown> };
    expect(json.data.ticketCode).toBe('A-101');
    expect(json.data).not.toHaveProperty('customerName');
    expect(json.data).not.toHaveProperty('customerPhone');
    expect(json.data).not.toHaveProperty('providerName');
  });

  it('maps TICKET_012, TICKET_013, and CHECKIN_005 without exposing raw error codes', async () => {
    for (const code of ['TICKET_012', 'TICKET_013', 'CHECKIN_005']) {
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: code, message: 'raw' }), {
          status: 400,
          headers: { 'content-type': 'application/json' },
        })
      );

      const res = await POST(
        makeRequest({ appointmentId: 'APT-20261217-0001', receptionQrToken: 'rp-tok-1' }),
        routeContext('clinic-sai-gon')
      );
      const json = (await res.json()) as { errorCode: string; message: string };
      expect(json.errorCode).toBe(code);
      expect(json.message).not.toContain(code);
    }
  });
});
