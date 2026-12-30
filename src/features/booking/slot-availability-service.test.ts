/** @jest-environment node */

import { loadMonthSlotAvailability, resetSlotAvailabilityCache } from './slot-availability-service';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('slot-availability-service', () => {
  beforeEach(() => {
    resetSlotAvailabilityCache();
  });

  afterEach(() => {
    resetSlotAvailabilityCache();
    jest.restoreAllMocks();
  });

  it('partitions availabilityCache by timeZone and evaluates slots using slotStartAt or timeZone fallback', async () => {
    // At 2026-12-12T16:00:00Z:
    // - 10:00 local without slotStartAt is 18:00Z in America/Los_Angeles (2h lead -> available)
    // - 10:00 local without slotStartAt is 10:00Z in UTC (past -> unavailable)
    const now = new Date('2026-12-12T16:00:00.000Z');
    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async () =>
      jsonResponse({
        success: true,
        data: [
          {
            id: 'slot-1000',
            serviceId: 'svc-1',
            serviceName: 'General Consultation',
            workDate: '2026-12-12',
            slotStart: '10:00:00',
            slotEnd: '10:30:00',
            capacityPerSlot: 1,
            bookedCount: 0,
            availableCount: 1,
            status: 'AVAILABLE',
          },
        ],
      })
    );

    const laResult = await loadMonthSlotAvailability({
      backendUrl: 'http://backend.test',
      tenantCode: 'pk-shared',
      serviceId: 'svc-1',
      month: '2026-12',
      minLeadTimeHours: 2,
      maxAdvanceBookingDays: 0,
      timeZone: 'America/Los_Angeles',
      now,
    });
    expect(laResult).toEqual({
      month: '2026-12',
      checkedDates: ['2026-12-12'],
      availableDates: ['2026-12-12'],
    });

    // Calling again for the same tenant/service/date with a different timeZone must NOT reuse the LA cache entry.
    const utcResult = await loadMonthSlotAvailability({
      backendUrl: 'http://backend.test',
      tenantCode: 'pk-shared',
      serviceId: 'svc-1',
      month: '2026-12',
      minLeadTimeHours: 2,
      maxAdvanceBookingDays: 0,
      timeZone: 'UTC',
      now,
    });
    expect(utcResult).toEqual({
      month: '2026-12',
      checkedDates: ['2026-12-12'],
      availableDates: [],
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('uses slotStartAt when provided so positive-offset expired slots are excluded', async () => {
    // 2026-12-12T02:00:00Z = 09:00 Asia/Ho_Chi_Minh.
    // Slot 10:00 ICT has slotStartAt 03:00Z (only 1h away < 2h lead -> unavailable).
    const now = new Date('2026-12-12T02:00:00.000Z');
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse({
        success: true,
        data: [
          {
            id: 'slot-ict-1000',
            serviceId: 'svc-1',
            serviceName: 'General Consultation',
            workDate: '2026-12-12',
            slotStart: '10:00:00',
            slotEnd: '10:30:00',
            slotStartAt: '2026-12-12T03:00:00Z',
            slotEndAt: '2026-12-12T03:30:00Z',
            capacityPerSlot: 1,
            bookedCount: 0,
            availableCount: 1,
            status: 'AVAILABLE',
          },
        ],
      })
    );

    const result = await loadMonthSlotAvailability({
      backendUrl: 'http://backend.test',
      tenantCode: 'pk-vn',
      serviceId: 'svc-1',
      month: '2026-12',
      minLeadTimeHours: 2,
      maxAdvanceBookingDays: 0,
      timeZone: 'Asia/Ho_Chi_Minh',
      now,
    });

    expect(result.availableDates).toEqual([]);
  });
});
