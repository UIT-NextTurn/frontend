/** @jest-environment node */

import { GET } from './route';

const BACKEND_ORIGIN = 'http://backend.internal:8080';
const LOCAL_ORIGIN = 'http://localhost:3000';

function routeContext(tenantSlug: string): { params: Promise<{ tenantSlug: string }> } {
  return { params: Promise.resolve({ tenantSlug }) };
}

function makeRequest(query: string, tenantSlug = 'pk-alpha'): Request {
  return new Request(`${LOCAL_ORIGIN}/api/public/${tenantSlug}/slots${query}`);
}

describe('GET /api/public/[tenantSlug]/slots', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: BACKEND_ORIGIN };
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('proxies available slots with server-derived X-Tenant-Code and preserves optional availableServicePointIds', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: [
            {
              id: 'slot-1',
              serviceId: 'svc-1',
              serviceName: 'Khám tổng quát',
              workDate: '2026-12-12',
              slotStart: '08:00:00',
              slotEnd: '08:30:00',
              slotStartAt: '2026-12-12T16:00:00Z',
              slotEndAt: '2026-12-12T16:30:00Z',
              capacityPerSlot: 2,
              bookedCount: 0,
              availableCount: 2,
              status: 'AVAILABLE',
              availableServicePointIds: ['sp-1'],
            },
            {
              id: 'slot-2',
              serviceId: 'svc-1',
              serviceName: 'Khám tổng quát',
              workDate: '2026-12-12',
              slotStart: '08:30:00',
              slotEnd: '09:00:00',
              capacityPerSlot: 1,
              bookedCount: 0,
              availableCount: 1,
              status: 'AVAILABLE',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await GET(
      makeRequest('?serviceId=svc-1&appointmentDate=2026-12-12'),
      routeContext('pk-alpha')
    );

    expect(response.status).toBe(200);
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe(
      `${BACKEND_ORIGIN}/api/v1/public/appointments/slots?serviceId=svc-1&appointmentDate=2026-12-12`
    );
    expect(new Headers(init?.headers).get('x-tenant-code')).toBe('pk-alpha');

    const body = await response.json();
    expect(body.data[0].availableServicePointIds).toEqual(['sp-1']);
    expect(body.data[0].slotStartAt).toBe('2026-12-12T16:00:00Z');
    expect(body.data[0].slotEndAt).toBe('2026-12-12T16:30:00Z');
    expect(body.data[1].availableServicePointIds).toBeUndefined();
    expect(body.data[1].slotStartAt).toBeUndefined();
    expect(body.data[1].slotEndAt).toBeUndefined();
  });

  it('maps 404 APPT_009 cleanly into Vietnamese copy without raw internal codes', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'APPT_009',
          message: 'No slots available (APPT_009)',
        }),
        { status: 404, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await GET(
      makeRequest('?serviceId=svc-1&appointmentDate=2026-12-12'),
      routeContext('pk-alpha')
    );

    expect(response.status).toBe(404);
    const body = await response.json();
    expect(body.errorCode).toBe('APPT_009');
    expect(body.message).toContain('không còn khung giờ trống');
    expect(body.message).not.toContain('APPT_009');
  });

  it('rejects missing serviceId or malformed appointmentDate before calling backend', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const badDate = await GET(
      makeRequest('?serviceId=svc-1&appointmentDate=12-12-2026'),
      routeContext('pk-alpha')
    );
    expect(badDate.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
