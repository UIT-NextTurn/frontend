import {
  buildBookingWindowDates,
  filterEligibleTimeSlots,
  findNearestAlternativeSlots,
  formatSlotTimeRange,
  isSlotLeadTimeEligible,
} from './slot-filtering';
import type { TimeSlot } from './booking.schema';

function makeSlot(overrides: Partial<TimeSlot> = {}): TimeSlot {
  return {
    id: 'slot-1',
    serviceId: 'svc-1',
    serviceName: 'Khám tổng quát',
    workDate: '2026-12-12',
    slotStart: '09:00:00',
    slotEnd: '09:30:00',
    capacityPerSlot: 2,
    bookedCount: 0,
    availableCount: 2,
    status: 'AVAILABLE',
    ...overrides,
  };
}

describe('slot-filtering', () => {
  it('builds inclusive booking window dates from startDate through maxAdvanceBookingDays', () => {
    expect(buildBookingWindowDates('2026-12-11', 2)).toEqual([
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
    ]);
    expect(buildBookingWindowDates('2026-12-30', 3)).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
  });

  it('checks minLeadTimeHours against UTC wall-clock slot start', () => {
    const now = new Date('2026-12-12T07:00:00.000Z');
    expect(
      isSlotLeadTimeEligible(makeSlot({ workDate: '2026-12-12', slotStart: '08:30:00' }), 2, now)
    ).toBe(false);
    expect(
      isSlotLeadTimeEligible(makeSlot({ workDate: '2026-12-12', slotStart: '09:00:00' }), 2, now)
    ).toBe(true);
    expect(
      isSlotLeadTimeEligible(makeSlot({ workDate: '2026-12-12', slotStart: '09:00:00' }), 0, now)
    ).toBe(true);
  });

  it('filters pooled slots by availableCount > 0 and AVAILABLE status without requiring availableServicePointIds', () => {
    const now = new Date('2026-12-12T05:00:00.000Z');
    const slots = [
      makeSlot({ id: 's1', availableCount: 1, status: 'AVAILABLE' }),
      makeSlot({ id: 's2', availableCount: 0, status: 'AVAILABLE' }),
      makeSlot({ id: 's3', availableCount: 1, status: 'HOLDING' }),
      makeSlot({ id: 's4', availableCount: 1, status: 'BOOKED' }),
    ];

    const result = filterEligibleTimeSlots(slots, {
      selectedServicePointId: null,
      minLeadTimeHours: 2,
      now,
    });

    expect(result.eligible.map((item) => item.id)).toEqual(['s1']);
  });

  it('for an explicit Service Point, filters by availableServicePointIds when present and ignores the check when absent', () => {
    const now = new Date('2026-12-12T05:00:00.000Z');
    const slots = [
      makeSlot({
        id: 'match',
        availableCount: 1,
        availableServicePointIds: ['sp-1', 'sp-2'],
      }),
      makeSlot({
        id: 'other-sp',
        availableCount: 2,
        availableServicePointIds: ['sp-2'],
      }),
      makeSlot({
        id: 'missing-field',
        availableCount: 2,
        availableServicePointIds: undefined,
      }),
      makeSlot({
        id: 'empty-list',
        availableCount: 2,
        availableServicePointIds: [],
      }),
      makeSlot({
        id: 'zero-avail',
        availableCount: 0,
        availableServicePointIds: ['sp-1'],
      }),
    ];

    const result = filterEligibleTimeSlots(slots, {
      selectedServicePointId: 'sp-1',
      minLeadTimeHours: 2,
      now,
    });

    expect(result.eligible.map((item) => item.id)).toEqual(['match', 'missing-field']);
  });

  it('separates lead-time violated slots from eligible slots when requested', () => {
    const now = new Date('2026-12-12T07:30:00.000Z');
    const slots = [
      makeSlot({ id: 'too-soon', slotStart: '09:00:00', slotEnd: '09:30:00' }),
      makeSlot({ id: 'ok-1', slotStart: '09:30:00', slotEnd: '10:00:00' }),
      makeSlot({ id: 'ok-2', slotStart: '10:30:00', slotEnd: '11:00:00' }),
    ];

    const result = filterEligibleTimeSlots(slots, {
      selectedServicePointId: null,
      minLeadTimeHours: 2,
      now,
    });

    expect(result.eligible.map((item) => item.id)).toEqual(['ok-1', 'ok-2']);
    expect(result.leadTimeBlocked.map((item) => item.id)).toEqual(['too-soon']);
  });

  it('finds nearest alternative slots respecting Service Point selection and minLeadTimeHours', () => {
    const now = new Date('2026-12-12T05:00:00.000Z');
    const target = makeSlot({ id: 'target', slotStart: '10:00:00', slotEnd: '10:30:00' });
    const slots = [
      target,
      makeSlot({
        id: 's-0800',
        slotStart: '08:00:00',
        slotEnd: '08:30:00',
        availableServicePointIds: ['sp-1'],
      }),
      makeSlot({
        id: 's-0930-wrong-sp',
        slotStart: '09:30:00',
        slotEnd: '10:00:00',
        availableServicePointIds: ['sp-2'],
      }),
      makeSlot({
        id: 's-1030',
        slotStart: '10:30:00',
        slotEnd: '11:00:00',
        availableServicePointIds: ['sp-1'],
      }),
      makeSlot({
        id: 's-1100',
        slotStart: '11:00:00',
        slotEnd: '11:30:00',
        availableServicePointIds: ['sp-1'],
      }),
      makeSlot({
        id: 's-1300',
        slotStart: '13:00:00',
        slotEnd: '13:30:00',
        availableServicePointIds: ['sp-1'],
      }),
    ];

    const alternatives = findNearestAlternativeSlots(slots, target, {
      selectedServicePointId: 'sp-1',
      minLeadTimeHours: 2,
      now,
      limit: 3,
    });

    expect(alternatives.map((item) => item.id)).toEqual(['s-1030', 's-1100', 's-0800']);
  });

  it('formats HH:mm:ss slot times cleanly', () => {
    expect(formatSlotTimeRange('08:00:00', '08:30:00')).toBe('08:00 - 08:30');
    expect(formatSlotTimeRange('14:15', '14:45')).toBe('14:15 - 14:45');
  });

  it('prefers backend UTC slotStartAt over workDate + slotStart regardless of timeZone', () => {
    // 10:00 America/Los_Angeles (PST, UTC-8) = 18:00Z.
    // At 16:00Z, lead time is exactly 2h -> eligible.
    const now = new Date('2026-12-12T16:00:00.000Z');
    const laSlot = makeSlot({
      id: 'la-1000',
      workDate: '2026-12-12',
      slotStart: '10:00:00',
      slotStartAt: '2026-12-12T18:00:00Z',
    });
    expect(isSlotLeadTimeEligible(laSlot, 2, now, 'UTC')).toBe(true);
    expect(isSlotLeadTimeEligible(laSlot, 2, now, 'Asia/Ho_Chi_Minh')).toBe(true);

    // 10:00 Asia/Ho_Chi_Minh (+07:00) = 03:00Z.
    // At 02:00Z, only 1h remains -> blocked under 2h lead time.
    const ictSlot = makeSlot({
      id: 'ict-1000',
      workDate: '2026-12-12',
      slotStart: '10:00:00',
      slotStartAt: '2026-12-12T03:00:00Z',
    });
    expect(isSlotLeadTimeEligible(ictSlot, 2, new Date('2026-12-12T02:00:00.000Z'), 'UTC')).toBe(
      false
    );
  });

  it('falls back to Tenant timeZone (UTC, America/Los_Angeles, Asia/Ho_Chi_Minh) when slotStartAt is absent', () => {
    // At 2026-12-12T16:00:00Z:
    // - In America/Los_Angeles (-08:00): local time is 08:00, so 10:00 local is 18:00Z (2h away -> eligible)
    // - In UTC: 10:00 UTC is in the past -> leadTimeBlocked
    // - In Asia/Ho_Chi_Minh (+07:00): 10:00 ICT is 03:00Z (in the past -> leadTimeBlocked)
    const now = new Date('2026-12-12T16:00:00.000Z');
    const slot1000 = makeSlot({
      id: 'slot-1000',
      workDate: '2026-12-12',
      slotStart: '10:00:00',
      slotEnd: '10:30:00',
    });

    expect(
      filterEligibleTimeSlots([slot1000], {
        selectedServicePointId: null,
        minLeadTimeHours: 2,
        now,
        timeZone: 'America/Los_Angeles',
      }).eligible.map((s) => s.id)
    ).toEqual(['slot-1000']);

    expect(
      filterEligibleTimeSlots([slot1000], {
        selectedServicePointId: null,
        minLeadTimeHours: 2,
        now,
        timeZone: 'UTC',
      }).leadTimeBlocked.map((s) => s.id)
    ).toEqual(['slot-1000']);

    // At 2026-12-12T01:00:00Z (08:00 ICT), 10:00 ICT (03:00Z) is exactly 2h away -> eligible,
    // while 09:30 ICT (02:30Z) is 1.5h away -> leadTimeBlocked.
    const ictMorningNow = new Date('2026-12-12T01:00:00.000Z');
    const ictResult = filterEligibleTimeSlots(
      [
        makeSlot({ id: 'ict-0930', workDate: '2026-12-12', slotStart: '09:30:00' }),
        makeSlot({ id: 'ict-1000', workDate: '2026-12-12', slotStart: '10:00:00' }),
      ],
      {
        selectedServicePointId: null,
        minLeadTimeHours: 2,
        now: ictMorningNow,
        timeZone: 'Asia/Ho_Chi_Minh',
      }
    );
    expect(ictResult.eligible.map((s) => s.id)).toEqual(['ict-1000']);
    expect(ictResult.leadTimeBlocked.map((s) => s.id)).toEqual(['ict-0930']);
  });

  it('ranks nearest alternative slots using slotStartAt and Tenant timeZone fallback', () => {
    const now = new Date('2026-12-12T15:00:00.000Z');
    const target = makeSlot({
      id: 'target',
      workDate: '2026-12-12',
      slotStart: '10:00:00',
    });
    const alternatives = findNearestAlternativeSlots(
      [
        target,
        makeSlot({ id: 'la-0930', workDate: '2026-12-12', slotStart: '09:30:00' }),
        makeSlot({ id: 'la-1030', workDate: '2026-12-12', slotStart: '10:30:00' }),
        makeSlot({ id: 'la-0800', workDate: '2026-12-12', slotStart: '08:00:00' }),
      ],
      target,
      {
        selectedServicePointId: null,
        minLeadTimeHours: 2,
        now,
        timeZone: 'America/Los_Angeles',
        limit: 2,
      }
    );
    // At 15:00Z (07:00 PST), 08:00 PST (16:00Z) is < 2h lead time so excluded.
    // 09:30 PST (17:30Z) and 10:30 PST (18:30Z) are equidistant from 10:00 PST; later tie wins first.
    expect(alternatives.map((s) => s.id)).toEqual(['la-1030', 'la-0930']);
  });
});
