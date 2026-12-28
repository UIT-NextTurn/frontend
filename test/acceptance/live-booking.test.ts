import {
  analyzeProviderAwareSlots,
  buildLiveSearchDates,
  extractEnvelopeData,
  extractListFromEnvelope,
  filterSlotsForServicePoint,
  findProviderSlotPair,
  parseLiveTimeSlot,
  parseLiveTimeSlots,
  shiftDateIso,
  type LiveTimeSlot,
} from '../../live-e2e/support/live-booking';

function slot(overrides: Partial<LiveTimeSlot> = {}): LiveTimeSlot {
  return {
    id: 'slot-1',
    serviceId: 'svc-1',
    serviceName: 'Consultation',
    workDate: '2026-12-22',
    slotStart: '09:00:00',
    slotEnd: '09:30:00',
    capacityPerSlot: 2,
    bookedCount: 0,
    availableCount: 2,
    status: 'AVAILABLE',
    ...overrides,
  };
}

describe('envelope extraction', () => {
  it('returns the data field of a backend envelope or the payload itself', () => {
    expect(extractEnvelopeData({ success: true, data: { id: 'x' } })).toEqual({ id: 'x' });
    expect(extractEnvelopeData({ id: 'x' })).toEqual({ id: 'x' });
    expect(extractEnvelopeData(null)).toBeNull();
  });

  it('extracts arrays from direct data, paged data.content, or missing shapes', () => {
    expect(extractListFromEnvelope({ data: [{ id: 1 }] })).toEqual([{ id: 1 }]);
    expect(extractListFromEnvelope([{ id: 1 }])).toEqual([{ id: 1 }]);
    expect(extractListFromEnvelope({ data: { content: [{ id: 2 }] } })).toEqual([{ id: 2 }]);
    expect(extractListFromEnvelope({ data: { other: [] } })).toEqual([]);
    expect(extractListFromEnvelope({ data: 'nope' })).toEqual([]);
    expect(extractListFromEnvelope(null)).toEqual([]);
  });
});

describe('parseLiveTimeSlot', () => {
  it('parses a valid Time Slot and preserves trimmed availableServicePointIds', () => {
    const parsed = parseLiveTimeSlot({
      id: ' slot-1 ',
      serviceId: 'svc-1',
      serviceName: 'Consultation',
      workDate: '2026-12-22',
      slotStart: '09:00:00',
      slotEnd: '09:30:00',
      capacityPerSlot: 2,
      bookedCount: 1,
      availableCount: 1,
      status: 'AVAILABLE',
      availableServicePointIds: [' sp-1 ', '', 'sp-2', 42],
    });

    expect(parsed).toEqual({
      id: 'slot-1',
      serviceId: 'svc-1',
      serviceName: 'Consultation',
      workDate: '2026-12-22',
      slotStart: '09:00:00',
      slotEnd: '09:30:00',
      capacityPerSlot: 2,
      bookedCount: 1,
      availableCount: 1,
      status: 'AVAILABLE',
      availableServicePointIds: ['sp-1', 'sp-2'],
    });
  });

  it('omits availableServicePointIds when the backend field is absent or not an array', () => {
    const parsed = parseLiveTimeSlot({
      id: 'slot-1',
      serviceId: 'svc-1',
      workDate: '2026-12-22',
      slotStart: '09:00:00',
      slotEnd: '09:30:00',
      capacityPerSlot: 1,
      bookedCount: 0,
      availableCount: 1,
      status: 'AVAILABLE',
      availableServicePointIds: 'sp-1',
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.serviceName).toBe('');
    expect(parsed?.availableServicePointIds).toBeUndefined();
  });

  it('rejects malformed slot rows', () => {
    expect(parseLiveTimeSlot(null)).toBeNull();
    expect(parseLiveTimeSlot({ id: 'slot-1' })).toBeNull();
    expect(
      parseLiveTimeSlot({
        id: 'slot-1',
        serviceId: 'svc-1',
        workDate: '2026-12-22',
        slotStart: '09:00:00',
        slotEnd: '09:30:00',
        capacityPerSlot: 1,
        bookedCount: 0,
        status: 'AVAILABLE',
      })
    ).toBeNull();
  });

  it('parses a slots envelope and drops invalid rows', () => {
    const slots = parseLiveTimeSlots({
      success: true,
      data: [
        slot({ id: 'slot-1' }),
        { id: 'bad' },
        slot({ id: 'slot-2', availableServicePointIds: ['sp-1'] }),
      ],
    });

    expect(slots.map((entry) => entry.id)).toEqual(['slot-1', 'slot-2']);
    expect(parseLiveTimeSlots({ data: 'nope' })).toEqual([]);
  });
});

describe('provider-aware slot analysis and filtering', () => {
  it('reports missing provider fields and empty provider ids', () => {
    expect(analyzeProviderAwareSlots([slot()])).toEqual({
      hasProviderField: false,
      providerIds: [],
      eligibleSlotCount: 0,
    });
    expect(analyzeProviderAwareSlots([slot({ availableServicePointIds: [] })])).toEqual({
      hasProviderField: true,
      providerIds: [],
      eligibleSlotCount: 1,
    });
  });

  it('collects provider ids only from AVAILABLE slots with capacity', () => {
    const analysis = analyzeProviderAwareSlots([
      slot({ availableServicePointIds: ['sp-1', 'sp-2'] }),
      slot({ id: 'slot-2', status: 'BOOKED', availableServicePointIds: ['sp-3'] }),
      slot({ id: 'slot-3', availableCount: 0, availableServicePointIds: ['sp-4'] }),
      slot({ id: 'slot-4', availableServicePointIds: ['sp-2'] }),
    ]);

    expect(analysis.hasProviderField).toBe(true);
    expect(analysis.providerIds).toEqual(['sp-1', 'sp-2']);
    expect(analysis.eligibleSlotCount).toBe(2);
  });

  it('filters slots by explicit Service Point membership, capacity, and status', () => {
    const slots = [
      slot({ id: 'slot-1', availableServicePointIds: ['sp-1', 'sp-2'] }),
      slot({ id: 'slot-2', availableServicePointIds: ['sp-2'] }),
      slot({ id: 'slot-3', availableServicePointIds: undefined }),
      slot({
        id: 'slot-4',
        status: 'HOLDING',
        availableServicePointIds: ['sp-1'],
      }),
      slot({
        id: 'slot-5',
        availableCount: 0,
        availableServicePointIds: ['sp-1'],
      }),
    ];

    expect(filterSlotsForServicePoint(slots, 'sp-1').map((entry) => entry.id)).toEqual(['slot-1']);
    expect(filterSlotsForServicePoint(slots, 'sp-2').map((entry) => entry.id)).toEqual([
      'slot-1',
      'slot-2',
    ]);
  });

  it('finds one Service Point with two distinct eligible slots deterministically', () => {
    const pair = findProviderSlotPair([
      slot({ id: 'slot-a', availableServicePointIds: ['sp-b'] }),
      slot({ id: 'slot-b', availableServicePointIds: ['sp-a'] }),
      slot({ id: 'slot-c', availableServicePointIds: ['sp-a'] }),
      slot({ id: 'slot-d', availableServicePointIds: ['sp-b'] }),
    ]);

    expect(pair?.servicePointId).toBe('sp-a');
    expect(pair?.firstSlot.id).toBe('slot-b');
    expect(pair?.secondSlot.id).toBe('slot-c');
  });

  it('returns null when no Service Point has two eligible slots', () => {
    expect(findProviderSlotPair([])).toBeNull();
    expect(
      findProviderSlotPair([slot({ id: 'slot-a', availableServicePointIds: ['sp-a'] })])
    ).toBeNull();
    expect(findProviderSlotPair([slot()])).toBeNull();
  });
});

describe('live booking date window helpers', () => {
  it('shifts ISO dates across month and year boundaries', () => {
    expect(shiftDateIso('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDateIso('2026-02-28', 1)).toBe('2026-03-01');
    expect(shiftDateIso('invalid', 1)).toBeNull();
    expect(shiftDateIso('2026-12', 1)).toBeNull();
  });

  it('builds an inclusive bounded search window', () => {
    expect(buildLiveSearchDates('2026-12-21', 2)).toEqual([
      '2026-12-21',
      '2026-12-22',
      '2026-12-23',
    ]);
    expect(buildLiveSearchDates('2026-12-21', 90, 3)).toEqual([
      '2026-12-21',
      '2026-12-22',
      '2026-12-23',
    ]);
    expect(buildLiveSearchDates('2026-12-21', -5)).toEqual(['2026-12-21']);
    expect(buildLiveSearchDates('2026-12-21', 5, 0)).toEqual(['2026-12-21']);
    expect(buildLiveSearchDates('bad', 5)).toEqual([]);
  });
});
