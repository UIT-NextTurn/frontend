/** @jest-environment node */

import { resetSpecialistDirectoryCache } from '@/features/booking/specialist-directory-service';

import { GET } from './route';

const BACKEND_ORIGIN = 'http://backend.internal:8080';
const LOCAL_ORIGIN = 'http://localhost:3000';

function routeContext(tenantSlug: string): { params: Promise<{ tenantSlug: string }> } {
  return { params: Promise.resolve({ tenantSlug }) };
}

function makeRequest(query: string, tenantSlug = 'pk-alpha'): Request {
  return new Request(`${LOCAL_ORIGIN}/api/public/${tenantSlug}/specialists${query}`);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function settingsPayload(specialistSelectionMode: 'NONE' | 'OPTIONAL', maxAdvanceBookingDays = 3) {
  return {
    success: true,
    data: {
      id: 'settings-1',
      minLeadTimeHours: 2,
      maxAdvanceBookingDays,
      cancellationDeadlineHours: 12,
      specialistSelectionMode,
    },
  };
}

describe('GET /api/public/[tenantSlug]/specialists', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: BACKEND_ORIGIN };
    resetSpecialistDirectoryCache();
  });

  afterEach(() => {
    process.env = originalEnv;
    resetSpecialistDirectoryCache();
    jest.restoreAllMocks();
  });

  it('returns empty specialists without fanning out when specialistSelectionMode is NONE', async () => {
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
        specialistSelectionMode: 'NONE',
        minLeadTimeHours: 2,
        maxAdvanceBookingDays: 5,
        cancellationDeadlineHours: 12,
        windowDates: [
          '2026-12-11',
          '2026-12-12',
          '2026-12-13',
          '2026-12-14',
          '2026-12-15',
          '2026-12-16',
        ],
        specialists: [],
      },
    });
  });

  it('calls the bulk range endpoint once per cold window, strips PII, and caches by tenant/service/range', async () => {
    let specialistRangeCalls = 0;
    let settingsCalls = 0;
    const requestedUrls: string[] = [];

    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes('/api/v1/public/calendar/settings')) {
        settingsCalls += 1;
        return jsonResponse(settingsPayload('OPTIONAL', 5));
      }

      if (url.includes('/api/v1/public/specialists/availability')) {
        specialistRangeCalls += 1;
        const parsedUrl = new URL(url);
        expect(parsedUrl.searchParams.get('fromDate')).toBe('2026-12-11');
        expect(parsedUrl.searchParams.get('toDate')).toBe('2026-12-16');
        return jsonResponse({
          success: true,
          data: [
            {
              id: 'sp-1',
              staffCode: 'STF-1',
              fullName: 'Bác sĩ Lan',
              phone: '0999999999',
              email: 'secret@clinic.vn',
              availableDates: ['2026-12-13', '2026-12-11'],
            },
            {
              id: 'sp-2',
              staffCode: 'STF-2',
              fullName: 'Phòng C302',
              availableDates: ['2026-12-13'],
            },
          ],
        });
      }

      throw new Error(`Unexpected upstream URL: ${url}`);
    });

    const first = await GET(
      makeRequest('?serviceId=svc-1&fromDate=2026-12-11'),
      routeContext('pk-alpha')
    );
    expect(first.status).toBe(200);
    expect(settingsCalls).toBe(1);
    expect(specialistRangeCalls).toBe(1);

    const body = await first.json();
    expect(body.data.specialistSelectionMode).toBe('OPTIONAL');
    expect(body.data.specialists).toEqual([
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

    // Second call for the same service + window hits both settings and range caches.
    const second = await GET(
      makeRequest('?serviceId=svc-1&fromDate=2026-12-11'),
      routeContext('pk-alpha')
    );
    expect(second.status).toBe(200);
    expect(settingsCalls).toBe(1);
    expect(specialistRangeCalls).toBe(1);

    // Different serviceId reuses cached settings and makes 1 bulk range call.
    const otherService = await GET(
      makeRequest('?serviceId=svc-2&fromDate=2026-12-11'),
      routeContext('pk-alpha')
    );
    expect(otherService.status).toBe(200);
    expect(settingsCalls).toBe(1);
    expect(specialistRangeCalls).toBe(2);
    expect(requestedUrls.some((url) => url.includes('/api/v1/public/specialists?'))).toBe(false);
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
    expect(body.data.specialists[0].availableDates).toEqual(['2026-12-15']);
  });
});
