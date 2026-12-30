/** @jest-environment node */

import { resetServicePointDirectoryCache } from '@/features/booking/service-point-directory-service';

import { GET } from './route';

const BACKEND_ORIGIN = 'http://backend.internal:8080';
const LOCAL_ORIGIN = 'http://localhost:3000';

function routeContext(tenantSlug: string): { params: Promise<{ tenantSlug: string }> } {
  return { params: Promise.resolve({ tenantSlug }) };
}

function makeRequest(query: string, tenantSlug = 'pk-alpha'): Request {
  return new Request(`${LOCAL_ORIGIN}/api/public/${tenantSlug}/service-points${query}`);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function settingsPayload(
  specialistSelectionMode: 'NONE' | 'OPTIONAL',
  maxAdvanceBookingDays = 3,
  timeZone?: string
) {
  return {
    success: true,
    data: {
      id: 'settings-1',
      minLeadTimeHours: 2,
      maxAdvanceBookingDays,
      cancellationDeadlineHours: 12,
      specialistSelectionMode,
      ...(timeZone ? { timeZone } : {}),
    },
  };
}

describe('GET /api/public/[tenantSlug]/service-points', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: BACKEND_ORIGIN };
    resetServicePointDirectoryCache();
  });

  afterEach(() => {
    process.env = originalEnv;
    resetServicePointDirectoryCache();
    jest.restoreAllMocks();
  });

  it('returns empty servicePoints without fanning out when upstream specialistSelectionMode is NONE', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse(settingsPayload('NONE', 5)));

    const response = await GET(
      makeRequest('?serviceId=svc-1&fromDate=2026-12-11'),
      routeContext('pk-alpha')
    );

    expect(response.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const body = await response.json();
    expect(body).toEqual({
      success: true,
      data: {
        servicePointSelectionMode: 'NONE',
        minLeadTimeHours: 2,
        maxAdvanceBookingDays: 5,
        cancellationDeadlineHours: 12,
        timeZone: 'UTC',
        windowDates: [
          '2026-12-11',
          '2026-12-12',
          '2026-12-13',
          '2026-12-14',
          '2026-12-15',
          '2026-12-16',
        ],
        servicePoints: [],
      },
    });
  });

  it('fans out once per date with bounded concurrency, deduplicates by id, and caches by Service and date', async () => {
    let activeRequests = 0;
    let maxConcurrent = 0;
    let upstreamCalls = 0;

    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/public/calendar/settings')) {
        return jsonResponse(settingsPayload('OPTIONAL', 5));
      }

      expect(url).toContain('/api/v1/public/specialists');
      upstreamCalls += 1;
      activeRequests += 1;
      maxConcurrent = Math.max(maxConcurrent, activeRequests);
      await new Promise((resolve) => setTimeout(resolve, 10));
      activeRequests -= 1;

      const parsedUrl = new URL(url);
      const date = parsedUrl.searchParams.get('date');
      if (date === '2026-12-11') {
        return jsonResponse({
          success: true,
          data: [{ id: 'sp-1', staffCode: 'STF-1', fullName: 'Bác sĩ Lan', phone: '0999999999' }],
        });
      }
      if (date === '2026-12-13') {
        return jsonResponse({
          success: true,
          data: [
            { id: 'sp-1', staffCode: 'STF-1', fullName: 'Bác sĩ Lan', email: 'secret@clinic.vn' },
            { id: 'sp-2', staffCode: 'STF-2', fullName: 'Phòng C302' },
          ],
        });
      }
      return jsonResponse({ success: true, data: [] });
    });

    const first = await GET(
      makeRequest('?serviceId=svc-1&fromDate=2026-12-11'),
      routeContext('pk-alpha')
    );
    expect(first.status).toBe(200);
    expect(upstreamCalls).toBe(6);
    expect(maxConcurrent).toBeLessThanOrEqual(4);

    const body = await first.json();
    expect(body.data.servicePointSelectionMode).toBe('OPTIONAL');
    expect(body.data.servicePoints).toEqual([
      {
        id: 'sp-1',
        staffCode: 'STF-1',
        fullName: 'Bác sĩ Lan',
        availableDates: ['2026-12-11', '2026-12-13'],
      },
      {
        id: 'sp-2',
        staffCode: 'STF-2',
        fullName: 'Phòng C302',
        availableDates: ['2026-12-13'],
      },
    ]);
    expect(JSON.stringify(body)).not.toContain('0999999999');
    expect(JSON.stringify(body)).not.toContain('secret@clinic.vn');

    // Second call for the same service + dates hits the per-(service, date) cache.
    const second = await GET(
      makeRequest('?serviceId=svc-1&fromDate=2026-12-11'),
      routeContext('pk-alpha')
    );
    expect(second.status).toBe(200);
    expect(upstreamCalls).toBe(6);

    // Different serviceId misses cache and queries upstream again.
    const otherService = await GET(
      makeRequest('?serviceId=svc-2&fromDate=2026-12-11'),
      routeContext('pk-alpha')
    );
    expect(otherService.status).toBe(200);
    expect(upstreamCalls).toBe(12);
  });

  it('rejects invalid tenant slug or missing serviceId with 400 SYS_002', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const badTenant = await GET(makeRequest('?serviceId=svc-1', 'BAD'), routeContext('BAD'));
    expect(badTenant.status).toBe(400);

    const missingService = await GET(makeRequest(''), routeContext('pk-alpha'));
    expect(missingService.status).toBe(400);
    await expect(missingService.json()).resolves.toMatchObject({
      success: false,
      errorCode: 'SYS_002',
      data: { serviceId: expect.any(String) },
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rejects invalid fromDate/date format, supports single date query, and handles missing backendUrl', async () => {
    const badFrom = await GET(
      makeRequest('?serviceId=svc-1&fromDate=11-12-2026'),
      routeContext('pk-alpha')
    );
    expect(badFrom.status).toBe(400);

    const badSingleDate = await GET(
      makeRequest('?serviceId=svc-1&date=bad'),
      routeContext('pk-alpha')
    );
    expect(badSingleDate.status).toBe(400);

    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: '' };
    const noBackend = await GET(makeRequest('?serviceId=svc-1'), routeContext('pk-alpha'));
    expect(noBackend.status).toBe(503);

    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: BACKEND_ORIGIN };
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse(settingsPayload('OPTIONAL', 5)))
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: [{ id: 'sp-9', staffCode: 'STF-9', fullName: 'Bác sĩ Tâm' }],
        })
      );

    const singleDateRes = await GET(
      makeRequest('?serviceId=svc-1&date=2026-12-15'),
      routeContext('pk-alpha')
    );
    expect(singleDateRes.status).toBe(200);
    const body = await singleDateRes.json();
    expect(body.data.windowDates).toEqual(['2026-12-15']);
    expect(body.data.servicePoints[0].availableDates).toEqual(['2026-12-15']);
  });

  it('defaults startDate to Tenant timeZone today when fromDate is omitted during 00:00-06:59 ICT across month boundaries', async () => {
    // 2026-11-30T18:00:00Z is 2026-12-01 01:00:00 ICT.
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-11-30T18:00:00Z'));

    try {
      const queriedDates: string[] = [];
      jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes('/api/v1/public/calendar/settings')) {
          return jsonResponse(settingsPayload('OPTIONAL', 2, 'Asia/Ho_Chi_Minh'));
        }

        const date = new URL(url).searchParams.get('date') ?? '';
        queriedDates.push(date);
        if (date === '2026-12-03') {
          return jsonResponse({
            success: true,
            data: [{ id: 'sp-last', staffCode: 'STF-3', fullName: 'Bác sĩ Minh' }],
          });
        }
        return jsonResponse({ success: true, data: [] });
      });

      const response = await GET(makeRequest('?serviceId=svc-1'), routeContext('pk-alpha'));

      expect(response.status).toBe(200);
      expect(queriedDates.sort()).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
      const body = await response.json();
      expect(body.data.timeZone).toBe('Asia/Ho_Chi_Minh');
      expect(body.data.windowDates).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
      expect(body.data.servicePoints).toEqual([
        {
          id: 'sp-last',
          staffCode: 'STF-3',
          fullName: 'Bác sĩ Minh',
          availableDates: ['2026-12-03'],
        },
      ]);
    } finally {
      jest.useRealTimers();
    }
  });

  it('includes today in windowDates between 17:00Z and 23:59Z for UTC and America/Los_Angeles Tenants', async () => {
    // 2026-11-30T18:00:00Z is 2026-11-30 in both UTC and America/Los_Angeles (10:00 PST).
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-11-30T18:00:00Z'));

    try {
      for (const [tenantSlug, timeZone] of [
        ['pk-utc', 'UTC'],
        ['pk-la', 'America/Los_Angeles'],
      ] as const) {
        jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
          const url = String(input);
          if (url.includes('/api/v1/public/calendar/settings')) {
            return jsonResponse(settingsPayload('NONE', 2, timeZone));
          }
          return jsonResponse({ success: true, data: [] });
        });

        const response = await GET(
          makeRequest('?serviceId=svc-1', tenantSlug),
          routeContext(tenantSlug)
        );
        expect(response.status).toBe(200);
        const body = await response.json();
        expect(body.data.timeZone).toBe(timeZone);
        expect(body.data.windowDates).toEqual(['2026-11-30', '2026-12-01', '2026-12-02']);
      }
    } finally {
      jest.useRealTimers();
    }
  });
});
