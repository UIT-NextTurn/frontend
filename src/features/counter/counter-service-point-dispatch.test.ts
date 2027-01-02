import type { CounterReservationEvaluation } from './counter-appointment-reservation';
import {
  APPOINTED_SERVICE_POINT_LOCK_MESSAGE,
  AUTO_BALANCE_LABEL,
  NO_AVAILABLE_SERVICE_POINT_MESSAGE,
  SELECTED_SERVICE_POINT_UNAVAILABLE_MESSAGE,
  SERVICE_POINT_DOCK_TITLE,
  buildReservationBlockedMessage,
  buildServicePointDockItems,
  describeSelectedServicePointIssue,
  findAppointedCallingTicket,
  resolveActiveCallingTicket,
  resolveExplicitServicePoint,
  resolveServeDispatch,
} from './counter-service-point-dispatch';
import type {
  CounterAppointedCommitment,
  CounterAppointmentReservationLock,
} from './counter-appointment-reservation';
import type { CounterBoardTicket, CounterServicePointLoad } from './counter-snapshot.schema';

function makeServicePoint(
  overrides: Partial<CounterServicePointLoad> = {}
): CounterServicePointLoad {
  return {
    staffId: 'sp-lan',
    staffCode: 'SP-01',
    fullName: 'Bác sĩ Lan',
    busyServingCount: 1,
    servedCountToday: 4,
    available: true,
    ...overrides,
  };
}

function makeEvaluation(
  overrides: Partial<CounterReservationEvaluation> = {}
): CounterReservationEvaluation {
  return {
    todayWorkDate: '2026-12-20',
    reservationsByProviderId: {},
    commitmentsByProviderId: {},
    ...overrides,
  };
}

function makeReservation(
  overrides: Partial<CounterAppointmentReservationLock> = {}
): CounterAppointmentReservationLock {
  return {
    appointmentId: 'apt-1',
    providerId: 'sp-lan',
    slotStartMs: Date.UTC(2026, 11, 20, 10, 0, 0),
    slotStartLabel: '10:00',
    windowStartMs: Date.UTC(2026, 11, 20, 9, 44, 0),
    windowEndMs: Date.UTC(2026, 11, 20, 10, 10, 0),
    ...overrides,
  };
}

function makeCommitment(
  overrides: Partial<CounterAppointedCommitment> = {}
): CounterAppointedCommitment {
  return {
    ticketId: 't-1',
    providerId: 'sp-lan',
    status: 'CALLING',
    ...overrides,
  };
}

function makeBoardTicket(overrides: Partial<CounterBoardTicket> = {}): CounterBoardTicket {
  return {
    id: 't-1',
    ticketCode: 'A-001',
    sequenceNumber: 1,
    serviceId: 'svc-15',
    serviceCode: 'SVC-0001',
    serviceName: 'Khám tổng quát',
    customerType: 'WALK_IN',
    customerName: 'Nguyễn Văn A',
    customerPhone: '0901234567',
    status: 'CALLING',
    priorityScore: 0,
    waitingMinutes: 1,
    recallCount: 0,
    version: 1,
    autoCompleted: false,
    actualDuration: null,
    counterStaffId: 'cs-1',
    counterStaffName: 'Lê Minh',
    counterLabel: 'Quầy 02',
    providerId: null,
    providerName: null,
    issuedAt: null,
    calledAt: null,
    servedAt: null,
    completedAt: null,
    callEligible: null,
    callIneligibilityReason: null,
    ...overrides,
  };
}

describe('counter service point dispatch helpers', () => {
  it('exposes canonical labels and messages', () => {
    expect(AUTO_BALANCE_LABEL).toBe('Tự động cân bằng');
    expect(SERVICE_POINT_DOCK_TITLE).toBe('Điểm phục vụ khả dụng');
    expect(APPOINTED_SERVICE_POINT_LOCK_MESSAGE).toBe('Phiếu đặt hẹn khóa chọn Điểm phục vụ.');
    expect(SELECTED_SERVICE_POINT_UNAVAILABLE_MESSAGE).toContain('Điểm phục vụ đang chọn');
    expect(NO_AVAILABLE_SERVICE_POINT_MESSAGE).toBe(
      'Hiện không có Điểm phục vụ khả dụng để tiếp nhận khách. Vui lòng đợi một lượt phục vụ hoàn tất hoặc thử lại sau.'
    );
    expect(buildReservationBlockedMessage('10:00')).toBe(
      'Điểm phục vụ sắp có lịch hẹn 10:00 - chọn người khác hoặc Tự động cân bằng'
    );
  });

  it('builds available, unavailable, reserved, and committed dock items', () => {
    const evaluation = makeEvaluation({
      reservationsByProviderId: { 'sp-reserved': makeReservation({ providerId: 'sp-reserved' }) },
      commitmentsByProviderId: {
        'sp-committed': makeCommitment({ providerId: 'sp-committed' }),
      },
    });
    const items = buildServicePointDockItems({
      servicePoints: [
        makeServicePoint({ staffId: 'sp-available', fullName: '  Bác sĩ An  ' }),
        makeServicePoint({ staffId: 'sp-unavailable', fullName: 'Bác sĩ Bình', available: false }),
        makeServicePoint({ staffId: 'sp-null-available', fullName: 'Bác sĩ Chi', available: null }),
        makeServicePoint({
          staffId: 'sp-reserved',
          fullName: 'Bác sĩ Dũng',
          busyServingCount: null,
          servedCountToday: null,
        }),
        makeServicePoint({ staffId: 'sp-committed', fullName: 'Bác sĩ Em' }),
        makeServicePoint({ staffId: null, staffCode: 'SP-06', fullName: '  ' }),
        makeServicePoint({ staffId: '  ', staffCode: '  ', fullName: null }),
      ],
      evaluation,
      selectedProviderId: 'sp-available',
      isOverrideLocked: false,
    });

    expect(items).toHaveLength(7);
    expect(items[0]).toMatchObject({
      providerId: 'sp-available',
      fullName: 'Bác sĩ An',
      available: true,
      state: 'available',
      selectable: true,
      selected: true,
      availabilityLabel: 'Khả dụng',
      reservationLabel: null,
      commitmentLabel: null,
      busyServingCount: 1,
      servedCountToday: 4,
    });
    expect(items[1]).toMatchObject({
      state: 'unavailable',
      available: false,
      selectable: false,
      availabilityLabel: 'Không khả dụng',
    });
    expect(items[2]).toMatchObject({
      state: 'unavailable',
      available: false,
      selectable: false,
    });
    expect(items[3]).toMatchObject({
      state: 'reserved',
      available: false,
      selectable: false,
      availabilityLabel: 'Không khả dụng',
      reservationLabel: 'Sắp có lịch hẹn 10:00',
      busyServingCount: 0,
      servedCountToday: 0,
    });
    expect(items[4]).toMatchObject({
      state: 'committed',
      available: false,
      selectable: false,
      availabilityLabel: 'Không khả dụng',
      commitmentLabel: 'Đang giữ chỗ cho lịch hẹn',
    });
    expect(items[5]).toMatchObject({
      providerId: null,
      key: 'SP-06',
      fullName: 'SP-06',
      selectable: false,
      selected: false,
    });
    expect(items[6]).toMatchObject({
      key: 'service-point-6',
      fullName: 'Chưa ghi nhận',
      selectable: false,
    });
  });

  it('prefers the appointed commitment state when a reservation and commitment share a Service Point', () => {
    const evaluation = makeEvaluation({
      reservationsByProviderId: { 'sp-lan': makeReservation({ providerId: 'sp-lan' }) },
      commitmentsByProviderId: {
        'sp-lan': makeCommitment({ providerId: 'sp-lan', status: 'WAITING' }),
      },
    });
    const items = buildServicePointDockItems({
      servicePoints: [makeServicePoint()],
      evaluation,
      selectedProviderId: null,
      isOverrideLocked: false,
    });

    expect(items[0]).toMatchObject({
      state: 'committed',
      available: false,
      selectable: false,
      reservationLabel: null,
      commitmentLabel: 'Đang giữ chỗ cho lịch hẹn',
    });
    expect(
      resolveExplicitServicePoint({
        providerId: 'sp-lan',
        servicePoints: [makeServicePoint()],
        evaluation,
      })
    ).toEqual({
      ok: false,
      reason: 'unavailable',
      providerId: 'sp-lan',
      message: SELECTED_SERVICE_POINT_UNAVAILABLE_MESSAGE,
    });
  });

  it('disables every dock selection when override is locked', () => {
    const items = buildServicePointDockItems({
      servicePoints: [makeServicePoint()],
      evaluation: makeEvaluation(),
      selectedProviderId: null,
      isOverrideLocked: true,
    });

    expect(items[0]).toMatchObject({ state: 'available', selectable: false });
  });

  it('validates explicit Service Point selections against reservations and availability', () => {
    const servicePoints = [
      makeServicePoint({ staffId: 'sp-lan' }),
      makeServicePoint({ staffId: 'sp-off', available: false }),
    ];

    expect(
      resolveExplicitServicePoint({
        providerId: 'sp-lan',
        servicePoints,
        evaluation: makeEvaluation(),
      })
    ).toEqual({ ok: true });

    expect(
      resolveExplicitServicePoint({
        providerId: 'sp-lan',
        servicePoints,
        evaluation: makeEvaluation({
          reservationsByProviderId: { 'sp-lan': makeReservation() },
        }),
      })
    ).toEqual({
      ok: false,
      reason: 'reserved',
      providerId: 'sp-lan',
      timeLabel: '10:00',
      message: 'Điểm phục vụ sắp có lịch hẹn 10:00 - chọn người khác hoặc Tự động cân bằng',
    });

    expect(
      resolveExplicitServicePoint({
        providerId: 'sp-off',
        servicePoints,
        evaluation: makeEvaluation(),
      })
    ).toEqual({
      ok: false,
      reason: 'unavailable',
      providerId: 'sp-off',
      message: SELECTED_SERVICE_POINT_UNAVAILABLE_MESSAGE,
    });

    expect(
      resolveExplicitServicePoint({
        providerId: 'sp-missing',
        servicePoints,
        evaluation: makeEvaluation(),
      })
    ).toMatchObject({ ok: false, reason: 'unavailable' });

    expect(
      resolveExplicitServicePoint({
        providerId: 'sp-lan',
        servicePoints,
        evaluation: makeEvaluation({
          commitmentsByProviderId: { 'sp-lan': makeCommitment() },
        }),
      })
    ).toMatchObject({ ok: false, reason: 'unavailable' });
  });

  it('resolves appointed, explicit, auto, and blocked serve dispatch', () => {
    const servicePoints = [
      makeServicePoint({ staffId: 'sp-lan' }),
      makeServicePoint({ staffId: 'sp-off', available: false }),
    ];
    const reservedEvaluation = makeEvaluation({
      reservationsByProviderId: { 'sp-lan': makeReservation() },
    });

    expect(
      resolveServeDispatch({
        ticket: { providerId: 'sp-appointed' },
        selectedProviderId: 'sp-off',
        servicePoints,
        evaluation: reservedEvaluation,
      })
    ).toEqual({ kind: 'appointed', providerId: 'sp-appointed' });

    expect(
      resolveServeDispatch({
        ticket: { providerId: '  sp-appointed  ' },
        selectedProviderId: null,
        servicePoints,
        evaluation: reservedEvaluation,
      })
    ).toEqual({ kind: 'appointed', providerId: 'sp-appointed' });

    expect(
      resolveServeDispatch({
        ticket: { providerId: null },
        selectedProviderId: null,
        servicePoints,
        evaluation: makeEvaluation(),
      })
    ).toEqual({ kind: 'auto' });

    expect(
      resolveServeDispatch({
        ticket: { providerId: '   ' },
        selectedProviderId: '  sp-lan  ',
        servicePoints,
        evaluation: makeEvaluation(),
      })
    ).toEqual({ kind: 'explicit', providerId: 'sp-lan' });

    expect(
      resolveServeDispatch({
        ticket: { providerId: null },
        selectedProviderId: 'sp-lan',
        servicePoints,
        evaluation: reservedEvaluation,
      })
    ).toEqual({
      kind: 'blocked',
      reason: 'reserved',
      providerId: 'sp-lan',
      timeLabel: '10:00',
      message: 'Điểm phục vụ sắp có lịch hẹn 10:00 - chọn người khác hoặc Tự động cân bằng',
    });

    expect(
      resolveServeDispatch({
        ticket: { providerId: null },
        selectedProviderId: 'sp-off',
        servicePoints,
        evaluation: makeEvaluation(),
      })
    ).toEqual({
      kind: 'blocked',
      reason: 'unavailable',
      providerId: 'sp-off',
      message: SELECTED_SERVICE_POINT_UNAVAILABLE_MESSAGE,
    });
  });

  it('blocks auto-balanced Walk-in serve when no Service Point is effectively available', () => {
    const evaluation = makeEvaluation({
      reservationsByProviderId: {
        'sp-reserved': makeReservation({ providerId: 'sp-reserved' }),
      },
      commitmentsByProviderId: {
        'sp-committed': makeCommitment({ providerId: 'sp-committed', status: 'WAITING' }),
      },
    });
    const unavailableServicePoints = [
      makeServicePoint({ staffId: 'sp-off', available: false }),
      makeServicePoint({ staffId: 'sp-reserved' }),
      makeServicePoint({ staffId: 'sp-committed' }),
    ];

    expect(
      resolveServeDispatch({
        ticket: { providerId: null },
        selectedProviderId: null,
        servicePoints: unavailableServicePoints,
        evaluation,
      })
    ).toEqual({
      kind: 'blocked',
      reason: 'unavailable',
      providerId: null,
      message: NO_AVAILABLE_SERVICE_POINT_MESSAGE,
    });

    expect(
      resolveServeDispatch({
        ticket: { providerId: null },
        selectedProviderId: null,
        servicePoints: [],
        evaluation: makeEvaluation(),
      })
    ).toEqual({
      kind: 'blocked',
      reason: 'unavailable',
      providerId: null,
      message: NO_AVAILABLE_SERVICE_POINT_MESSAGE,
    });

    expect(
      resolveServeDispatch({
        ticket: { providerId: null },
        selectedProviderId: null,
        servicePoints: [
          ...unavailableServicePoints,
          makeServicePoint({ staffId: 'sp-free', available: true }),
        ],
        evaluation,
      })
    ).toEqual({ kind: 'auto' });
  });

  it('describes the selected Service Point issue only when blocked', () => {
    const servicePoints = [makeServicePoint({ staffId: 'sp-lan' })];
    expect(
      describeSelectedServicePointIssue({
        selectedProviderId: null,
        servicePoints,
        evaluation: makeEvaluation(),
      })
    ).toBeNull();
    expect(
      describeSelectedServicePointIssue({
        selectedProviderId: 'sp-lan',
        servicePoints,
        evaluation: makeEvaluation(),
      })
    ).toBeNull();
    expect(
      describeSelectedServicePointIssue({
        selectedProviderId: 'sp-lan',
        servicePoints,
        evaluation: makeEvaluation({
          reservationsByProviderId: { 'sp-lan': makeReservation() },
        }),
      })
    ).toBe('Điểm phục vụ sắp có lịch hẹn 10:00 - chọn người khác hoặc Tự động cân bằng');
    expect(
      describeSelectedServicePointIssue({
        selectedProviderId: 'sp-missing',
        servicePoints,
        evaluation: makeEvaluation(),
      })
    ).toBe(SELECTED_SERVICE_POINT_UNAVAILABLE_MESSAGE);
  });

  it('resolves the active CALLING ticket by claim or sole CALLING card', () => {
    const claimed = makeBoardTicket({
      id: 't-claimed',
      ticketCode: 'B-001',
      counterStaffId: 'cs-1',
    });
    const other = makeBoardTicket({
      id: 't-other',
      ticketCode: 'B-002',
      counterStaffId: 'cs-2',
    });
    const waiting = makeBoardTicket({ id: 't-wait', status: 'WAITING' });

    expect(
      resolveActiveCallingTicket([other, claimed, waiting], {
        ticketId: 't-claimed',
        counterStaffId: 'cs-1',
      })?.id
    ).toBe('t-claimed');
    expect(resolveActiveCallingTicket([other, waiting], null)?.id).toBe('t-other');
    expect(resolveActiveCallingTicket([other, claimed], null)).toBeNull();
    expect(resolveActiveCallingTicket([waiting], null)).toBeNull();
    expect(
      resolveActiveCallingTicket([claimed], { ticketId: 't-claimed', counterStaffId: 'cs-2' })?.id
    ).toBe('t-claimed');
  });

  it('finds only an appointed active CALLING ticket', () => {
    const appointed = makeBoardTicket({
      id: 't-appointed',
      providerId: 'sp-lan',
      providerName: 'Bác sĩ Lan',
    });
    const walkIn = makeBoardTicket({ id: 't-walkin' });

    expect(findAppointedCallingTicket([appointed], null)?.id).toBe('t-appointed');
    expect(findAppointedCallingTicket([walkIn], null)).toBeNull();
    expect(findAppointedCallingTicket([appointed, walkIn], null)).toBeNull();
  });
});
