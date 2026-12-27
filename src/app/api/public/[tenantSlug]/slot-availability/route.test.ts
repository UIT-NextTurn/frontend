/** @jest-environment node */

import {
  getSlotAvailabilityCacheSize,
  loadMonthSlotAvailability,
  resetSlotAvailabilityCache,
  SLOT_AVAILABILITY_CACHE_TTL_MS,
} from '@/features/booking/slot-availability-service';
import {
  loadSpecialistDirectory,
  resetSpecialistDirectoryCache,
} from '@/features/booking/specialist-directory-service';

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
    resetSpecialistDirectoryCache();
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

  it('makes one bulk availability call per cold month and reuses both settings and availability caches', async () => {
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
      if (url.includes('/api/v1/public/appointments/slots/availability')) {
        const parsedUrl = new URL(url);
        expect(parsedUrl.searchParams.get('serviceId')).toBe('svc-1');
        expect(parsedUrl.searchParams.get('fromDate')).toBe('2026-12-12');
        expect(parsedUrl.searchParams.get('toDate')).toBe('2026-12-14');
        return makeJsonResponse(200, {
          success: true,
          data: ['2026-12-13'],
        });
      }
      throw new Error(`Unexpected upstream URL: ${url}`);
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
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Second request within TTL reuses both cached calendar settings and cached month availability.
    const secondRes = await GET(
      new Request(
        'http://localhost:3000/api/public/shop-b/slot-availability?serviceId=svc-1&month=2026-12'
      ),
      { params: Promise.resolve({ tenantSlug: 'shop-b' }) }
    );
    expect(secondRes.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('deduplicates concurrent cold 30-day calendar settings fetches across specialist directory and slot availability (3 upstream calls total for both BFF routes)', async () => {
    const requestedPaths: string[] = [];
    const fetchMock = jest.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const parsed = new URL(url);
      requestedPaths.push(parsed.pathname);

      if (parsed.pathname === '/api/v1/public/calendar/settings') {
        return makeJsonResponse(200, {
          success: true,
          data: {
            minLeadTimeHours: 2,
            maxAdvanceBookingDays: 30,
            cancellationDeadlineHours: 12,
            specialistSelectionMode: 'OPTIONAL',
          },
        });
      }
      if (parsed.pathname === '/api/v1/public/specialists/availability') {
        return makeJsonResponse(200, {
          success: true,
          data: [
            {
              id: 'sp-1',
              staffCode: 'STF-1',
              fullName: 'Bác sĩ Lan',
              availableDates: ['2026-12-13'],
            },
          ],
        });
      }
      if (parsed.pathname === '/api/v1/public/appointments/slots/availability') {
        return makeJsonResponse(200, {
          success: true,
          data: ['2026-12-13'],
        });
      }
      throw new Error(`Unexpected upstream URL: ${url}`);
    });
    global.fetch = fetchMock as typeof fetch;

    const [dirResult, availResponse] = await Promise.all([
      loadSpecialistDirectory({
        backendUrl: 'http://backend.test',
        tenantCode: 'shop-b',
        serviceId: 'svc-1',
        now: new Date('2026-12-12T00:00:00Z'),
      }),
      GET(
        new Request(
          'http://localhost:3000/api/public/shop-b/slot-availability?serviceId=svc-1&month=2026-12'
        ),
        { params: Promise.resolve({ tenantSlug: 'shop-b' }) }
      ),
    ]);

    expect(dirResult.ok).toBe(true);
    expect(availResponse.status).toBe(200);
    // 1 shared settings call + 1 bulk specialists call + 1 bulk slot availability call
    // (+ 1 /api/v1/public/services call on page load = 4 upstream calls across 2 waves).
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(requestedPaths.filter((p) => p === '/api/v1/public/calendar/settings')).toHaveLength(1);
    expect(
      requestedPaths.filter((p) => p === '/api/v1/public/specialists/availability')
    ).toHaveLength(1);
    expect(
      requestedPaths.filter((p) => p === '/api/v1/public/appointments/slots/availability')
    ).toHaveLength(1);
  });

  it('evicts oldest entries when availabilityCache reaches its size cap and cleans up expired entries on read', async () => {
    const fetchMock = jest.fn(async () =>
      makeJsonResponse(200, {
        success: true,
        data: ['2026-12-13'],
      })
    );
    global.fetch = fetchMock as typeof fetch;

    const baseNow = new Date('2026-12-12T00:00:00Z');
    await loadMonthSlotAvailability({
      backendUrl: 'http://backend.test',
      tenantCode: 'shop-b',
      serviceId: 'svc-1',
      month: '2026-12',
      minLeadTimeHours: 2,
      maxAdvanceBookingDays: 10,
      now: baseNow,
      maxCacheEntries: 2,
    });
    await loadMonthSlotAvailability({
      backendUrl: 'http://backend.test',
      tenantCode: 'shop-b',
      serviceId: 'svc-2',
      month: '2026-12',
      minLeadTimeHours: 2,
      maxAdvanceBookingDays: 10,
      now: baseNow,
      maxCacheEntries: 2,
    });
    await loadMonthSlotAvailability({
      backendUrl: 'http://backend.test',
      tenantCode: 'shop-b',
      serviceId: 'svc-3',
      month: '2026-12',
      minLeadTimeHours: 2,
      maxAdvanceBookingDays: 10,
      now: baseNow,
      maxCacheEntries: 2,
    });

    expect(getSlotAvailabilityCacheSize()).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // svc-1 was evicted (oldest), so requesting it again misses cache.
    await loadMonthSlotAvailability({
      backendUrl: 'http://backend.test',
      tenantCode: 'shop-b',
      serviceId: 'svc-1',
      month: '2026-12',
      minLeadTimeHours: 2,
      maxAdvanceBookingDays: 10,
      now: baseNow,
      maxCacheEntries: 2,
    });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(getSlotAvailabilityCacheSize()).toBe(2);

    // Advancing past TTL triggers expired-entry cleanup on read and refetches.
    const expiredNow = new Date(baseNow.getTime() + SLOT_AVAILABILITY_CACHE_TTL_MS + 1);
    await loadMonthSlotAvailability({
      backendUrl: 'http://backend.test',
      tenantCode: 'shop-b',
      serviceId: 'svc-1',
      month: '2026-12',
      minLeadTimeHours: 2,
      maxAdvanceBookingDays: 10,
      now: expiredNow,
      maxCacheEntries: 2,
    });
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });
});
