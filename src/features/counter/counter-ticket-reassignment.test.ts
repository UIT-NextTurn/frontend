import type { CounterReservationEvaluation } from './counter-appointment-reservation';
import type { CounterServicePointLoad } from './counter-snapshot.schema';
import {
  buildReassignmentServicePointOptions,
  evaluateTicketReassignmentBlock,
} from './counter-ticket-reassignment';

function makeServicePoint(
  overrides: Partial<CounterServicePointLoad> = {}
): CounterServicePointLoad {
  return {
    staffId: 'sp-lan',
    staffCode: 'SP-01',
    fullName: 'Bác sĩ Lan',
    busyServingCount: 0,
    servedCountToday: 3,
    available: true,
    ...overrides,
  };
}

function emptyEvaluation(): CounterReservationEvaluation {
  return {
    todayWorkDate: '2026-12-20',
    reservationsByProviderId: {},
    commitmentsByProviderId: {},
  };
}

describe('evaluateTicketReassignmentBlock', () => {
  it('returns unblocked for walk-in tickets and non-recoverable statuses', () => {
    const base = {
      id: 't-1',
      status: 'WAITING' as const,
      providerId: null,
      providerName: null,
      callEligible: false,
      callIneligibilityReason: 'Hết chỗ',
    };
    expect(
      evaluateTicketReassignmentBlock({
        ticket: base,
        servicePoints: [makeServicePoint({ available: false })],
        evaluation: emptyEvaluation(),
        conflictTicketId: 't-1',
      })
    ).toEqual({ isBlocked: false, reason: null });

    expect(
      evaluateTicketReassignmentBlock({
        ticket: { ...base, providerId: 'sp-lan', status: 'SERVING' },
        servicePoints: [makeServicePoint({ available: false })],
        evaluation: emptyEvaluation(),
        conflictTicketId: 't-1',
      })
    ).toEqual({ isBlocked: false, reason: null });
  });

  it('blocks appointed WAITING ticket when backend sets callEligible=false', () => {
    const result = evaluateTicketReassignmentBlock({
      ticket: {
        id: 't-wait',
        status: 'WAITING',
        providerId: 'sp-lan',
        providerName: 'Bác sĩ Lan',
        callEligible: false,
        callIneligibilityReason: 'Điểm phục vụ đặt hẹn đang bận',
      },
      servicePoints: [makeServicePoint()],
      evaluation: emptyEvaluation(),
      conflictTicketId: null,
    });

    expect(result).toEqual({
      isBlocked: true,
      reason: 'Điểm phục vụ đặt hẹn đang bận',
    });
  });

  it('does not treat a ticket own commitment as blocking when its Service Point is available', () => {
    const evaluation: CounterReservationEvaluation = {
      todayWorkDate: '2026-12-20',
      reservationsByProviderId: {},
      commitmentsByProviderId: {
        'sp-lan': { ticketId: 't-wait', providerId: 'sp-lan', status: 'WAITING' },
      },
    };

    const result = evaluateTicketReassignmentBlock({
      ticket: {
        id: 't-wait',
        status: 'WAITING',
        providerId: 'sp-lan',
        providerName: 'Bác sĩ Lan',
        callEligible: true,
        callIneligibilityReason: null,
      },
      servicePoints: [makeServicePoint({ available: true })],
      evaluation,
      conflictTicketId: null,
    });

    expect(result).toEqual({ isBlocked: false, reason: null });
  });

  it('blocks when appointed Service Point is committed to another ticket, reserved, unavailable, or conflicted', () => {
    const baseTicket = {
      id: 't-call',
      status: 'CALLING' as const,
      providerId: 'sp-lan',
      providerName: 'Bác sĩ Lan',
      callEligible: null,
      callIneligibilityReason: null,
    };

    expect(
      evaluateTicketReassignmentBlock({
        ticket: baseTicket,
        servicePoints: [makeServicePoint({ available: true })],
        evaluation: {
          todayWorkDate: '2026-12-20',
          reservationsByProviderId: {},
          commitmentsByProviderId: {
            'sp-lan': { ticketId: 't-other', providerId: 'sp-lan', status: 'SERVING' },
          },
        },
        conflictTicketId: null,
      })
    ).toEqual({
      isBlocked: true,
      reason: 'Điểm phục vụ đặt hẹn đang giữ chỗ cho lịch hẹn khác.',
    });

    expect(
      evaluateTicketReassignmentBlock({
        ticket: baseTicket,
        servicePoints: [makeServicePoint({ available: true })],
        evaluation: {
          todayWorkDate: '2026-12-20',
          reservationsByProviderId: {
            'sp-lan': {
              appointmentId: 'apt-2',
              providerId: 'sp-lan',
              slotStartMs: 1_000,
              slotStartLabel: '10:30',
              windowStartMs: 0,
              windowEndMs: 2_000,
            },
          },
          commitmentsByProviderId: {},
        },
        conflictTicketId: null,
      })
    ).toEqual({
      isBlocked: true,
      reason: 'Điểm phục vụ đặt hẹn sắp có lịch hẹn 10:30.',
    });

    expect(
      evaluateTicketReassignmentBlock({
        ticket: baseTicket,
        servicePoints: [makeServicePoint({ available: false })],
        evaluation: emptyEvaluation(),
        conflictTicketId: null,
      })
    ).toEqual({
      isBlocked: true,
      reason: 'Điểm phục vụ đặt hẹn hiện đang bận hoặc không khả dụng.',
    });

    expect(
      evaluateTicketReassignmentBlock({
        ticket: baseTicket,
        servicePoints: [makeServicePoint({ available: true })],
        evaluation: emptyEvaluation(),
        conflictTicketId: 't-call',
        conflictReason: 'Điểm phục vụ không khả dụng từ máy chủ.',
      })
    ).toEqual({
      isBlocked: true,
      reason: 'Điểm phục vụ không khả dụng từ máy chủ.',
    });
  });

  it('returns unblocked when servicePoints is empty and there is no lock or conflict', () => {
    expect(
      evaluateTicketReassignmentBlock({
        ticket: {
          id: 't-wait',
          status: 'WAITING',
          providerId: 'sp-lan',
          providerName: 'Bác sĩ Lan',
          callEligible: null,
          callIneligibilityReason: null,
        },
        servicePoints: [],
        evaluation: emptyEvaluation(),
        conflictTicketId: null,
      })
    ).toEqual({ isBlocked: false, reason: null });
  });

  it('blocks an appointed CALLING ticket when its Service Point is absent from a non-empty roster', () => {
    expect(
      evaluateTicketReassignmentBlock({
        ticket: {
          id: 't-call',
          status: 'CALLING',
          providerId: 'sp-off-shift',
          providerName: 'Bác sĩ Mai',
          callEligible: null,
          callIneligibilityReason: null,
        },
        servicePoints: [makeServicePoint({ staffId: 'sp-lan', available: true })],
        evaluation: emptyEvaluation(),
        conflictTicketId: null,
      })
    ).toEqual({
      isBlocked: true,
      reason: 'Không tìm thấy Điểm phục vụ đặt hẹn trong ca trực hiện tại.',
    });
  });
});

describe('buildReassignmentServicePointOptions', () => {
  it('excludes the current appointed Service Point and marks only available alternatives eligible', () => {
    const evaluation: CounterReservationEvaluation = {
      todayWorkDate: '2026-12-20',
      reservationsByProviderId: {
        'sp-hoa': {
          appointmentId: 'apt-9',
          providerId: 'sp-hoa',
          slotStartMs: 1_000,
          slotStartLabel: '11:00',
          windowStartMs: 0,
          windowEndMs: 2_000,
        },
      },
      commitmentsByProviderId: {
        'sp-tuan': { ticketId: 't-9', providerId: 'sp-tuan', status: 'WAITING' },
      },
    };

    const result = buildReassignmentServicePointOptions({
      servicePoints: [
        makeServicePoint({ staffId: 'sp-lan', fullName: 'Bác sĩ Lan', available: false }),
        makeServicePoint({ staffId: 'sp-minh', fullName: 'Bác sĩ Minh', available: true }),
        makeServicePoint({ staffId: 'sp-hoa', fullName: 'Bác sĩ Hoa', available: true }),
        makeServicePoint({ staffId: 'sp-tuan', fullName: 'Bác sĩ Tuấn', available: true }),
        makeServicePoint({ staffId: 'sp-room', fullName: 'Phòng C302', available: false }),
      ],
      evaluation,
      currentProviderId: 'sp-lan',
    });

    expect(result.eligibleCount).toBe(1);
    expect(result.options.map((option) => option.providerId)).toEqual([
      'sp-minh',
      'sp-hoa',
      'sp-tuan',
      'sp-room',
    ]);
    expect(result.options.map((option) => option.eligible)).toEqual([true, false, false, false]);
    expect(result.options[0]?.fullName).toBe('Bác sĩ Minh');
    expect(result.options[1]?.reservationLabel).toBe('Sắp có lịch hẹn 11:00');
    expect(result.options[2]?.commitmentLabel).toBe('Đang giữ chỗ cho lịch hẹn');
    expect(result.options[3]?.availabilityLabel).toBe('Không khả dụng');
  });
});
