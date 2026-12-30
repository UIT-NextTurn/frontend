/** @jest-environment node */

import { resetSlotAvailabilityCache } from '@/features/booking/slot-availability-service';

import { GET } from './route';

function makeJsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('GET /api/public/[tenantSlug]/slot-availability', () => {
  const originalFetch = global.fetch;
  const originalBackendUrl = process.env.NEXTTURN_BACKEND_URL;

  beforeEach(() => {
    process.env.NEXTTURN_BACKEND_URL = 'http://backend.test';
    resetSlotAvailabilityCache();
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-12T00:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
    global.fetch = originalFetch;
    if (originalBackendUrl === undefined) {
      delete process.env.NEXTTURN_BACKEND_URL;
    } else {
      process.env.NEXTTURN_BACKEND_URL = originalBackendUrl;
    }
  });

  it('rejects invalid month or missing serviceId with 400 SYS_002', async () => {
    const missingServiceRes = await GET(
      new Request('http://localhost:3000/api/public/shop-b/slot-availability?month=2026-12'),
      { params: Promise.resolve({ tenantSlug: 'shop-b' }) }
    );
    expect(missingServiceRes.status).toBe(400);

    const badMonthRes = await GET(
      new Request(
        'http://localhost:3000/api/public/shop-b/slot-availability?serviceId=svc-1&month=2026-13'
      ),
      { params: Promise.resolve({ tenantSlug: 'shop-b' }) }
    );
    expect(badMonthRes.status).toBe(400);
  });

  it('returns only dates in the requested month that have eligible slots and caches results', async () => {
    const fetchMock = jest.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/api/v1/public/calendar/settings')) {
        return makeJsonResponse(200, {
          success: true,
          data: {
            minLeadTimeHours: 2,
            maxAdvanceBookingDays: 2,
          },
        });
      }
      if (url.includes('appointmentDate=2026-12-13')) {
        return makeJsonResponse(200, {
          success: true,
          data: [
            {
              id: 'slot-1',
              serviceId: 'svc-1',
              serviceName: 'General Consultation',
              workDate: '2026-12-13',
              slotStart: '09:00:00',
              slotEnd: '09:15:00',
              capacityPerSlot: 1,
              bookedCount: 0,
              availableCount: 1,
              status: 'AVAILABLE',
            },
          ],
        });
      }
      return makeJsonResponse(404, {
        success: false,
        errorCode: 'APPT_009',
        message: 'No slots',
      });
    });
    global.fetch = fetchMock as typeof fetch;

    const firstRes = await GET(
      new Request(
        'http://localhost:3000/api/public/shop-b/slot-availability?serviceId=svc-1&month=2026-12'
      ),
      { params: Promise.resolve({ tenantSlug: 'shop-b' }) }
    );

    expect(firstRes.status).toBe(200);
    const firstBody = await firstRes.json();
    expect(firstBody).toEqual({
      success: true,
      data: {
        month: '2026-12',
        checkedDates: ['2026-12-12', '2026-12-13', '2026-12-14'],
        availableDates: ['2026-12-13'],
      },
    });
    expect(fetchMock).toHaveBeenCalledTimes(4);

    // Second request within cache TTL hits settings once and reuses cached per-date checks.
    const secondRes = await GET(
      new Request(
        'http://localhost:3000/api/public/shop-b/slot-availability?serviceId=svc-1&month=2026-12'
      ),
      { params: Promise.resolve({ tenantSlug: 'shop-b' }) }
    );
    expect(secondRes.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('starts the booking window from Tenant timeZone (Asia/Ho_Chi_Minh) during 00:00-06:59 ICT across month boundaries', async () => {
    // 2026-11-30T17:30:00Z is 2026-12-01 00:30:00 ICT.
    jest.setSystemTime(new Date('2026-11-30T17:30:00Z'));

    const queriedDates: string[] = [];
    const fetchMock = jest.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/api/v1/public/calendar/settings')) {
        return makeJsonResponse(200, {
          success: true,
          data: {
            minLeadTimeHours: 2,
            maxAdvanceBookingDays: 2,
            timeZone: 'Asia/Ho_Chi_Minh',
          },
        });
      }

      const appointmentDate = new URL(url).searchParams.get('appointmentDate') ?? '';
      queriedDates.push(appointmentDate);
      if (appointmentDate === '2026-12-03') {
        return makeJsonResponse(200, {
          success: true,
          data: [
            {
              id: 'slot-last-day',
              serviceId: 'svc-1',
              serviceName: 'General Consultation',
              workDate: '2026-12-03',
              slotStart: '09:00:00',
              slotEnd: '09:15:00',
              slotStartAt: '2026-12-03T02:00:00Z',
              slotEndAt: '2026-12-03T02:15:00Z',
              capacityPerSlot: 1,
              bookedCount: 0,
              availableCount: 1,
              status: 'AVAILABLE',
            },
          ],
        });
      }
      return makeJsonResponse(404, {
        success: false,
        errorCode: 'APPT_009',
        message: 'No slots',
      });
    });
    global.fetch = fetchMock as typeof fetch;

    const res = await GET(
      new Request(
        'http://localhost:3000/api/public/shop-b/slot-availability?serviceId=svc-1&month=2026-12'
      ),
      { params: Promise.resolve({ tenantSlug: 'shop-b' }) }
    );

    expect(res.status).toBe(200);
    expect(queriedDates.sort()).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
    await expect(res.json()).resolves.toEqual({
      success: true,
      data: {
        month: '2026-12',
        checkedDates: ['2026-12-01', '2026-12-02', '2026-12-03'],
        availableDates: ['2026-12-03'],
      },
    });
  });

  it('keeps today in checkedDates between 17:00Z and 23:59Z for UTC and America/Los_Angeles Tenants', async () => {
    // 2026-12-12T18:00:00Z is:
    // - 2026-12-12 in UTC
    // - 2026-12-12 10:00 in America/Los_Angeles (-08:00)
    jest.setSystemTime(new Date('2026-12-12T18:00:00Z'));

    const fetchMock = jest.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/api/v1/public/calendar/settings')) {
        return makeJsonResponse(200, {
          success: true,
          data: {
            minLeadTimeHours: 2,
            maxAdvanceBookingDays: 1,
            timeZone: 'America/Los_Angeles',
          },
        });
      }
      const appointmentDate = new URL(url).searchParams.get('appointmentDate') ?? '';
      if (appointmentDate === '2026-12-12') {
        return makeJsonResponse(200, {
          success: true,
          data: [
            {
              id: 'slot-la-afternoon',
              serviceId: 'svc-1',
              serviceName: 'General Consultation',
              workDate: '2026-12-12',
              slotStart: '13:00:00',
              slotEnd: '13:30:00',
              slotStartAt: '2026-12-12T21:00:00Z',
              slotEndAt: '2026-12-12T21:30:00Z',
              capacityPerSlot: 1,
              bookedCount: 0,
              availableCount: 1,
              status: 'AVAILABLE',
            },
          ],
        });
      }
      return makeJsonResponse(404, { success: false, errorCode: 'APPT_009', message: 'No slots' });
    });
    global.fetch = fetchMock as typeof fetch;

    const res = await GET(
      new Request(
        'http://localhost:3000/api/public/shop-la/slot-availability?serviceId=svc-1&month=2026-12'
      ),
      { params: Promise.resolve({ tenantSlug: 'shop-la' }) }
    );

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      success: true,
      data: {
        month: '2026-12',
        checkedDates: ['2026-12-12', '2026-12-13'],
        availableDates: ['2026-12-12'],
      },
    });
  });
});
