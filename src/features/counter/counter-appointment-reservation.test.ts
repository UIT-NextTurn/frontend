import type { CounterAppointment, CounterService, CounterTicket } from './counter-snapshot.schema';
import { buildServicePointDockItems } from './counter-service-point-dispatch';
import {
  DEFAULT_SERVICE_STANDARD_DURATION_MINUTES,
  computeReservationWindow,
  evaluateCounterReservations,
  formatReservationSlotLabel,
  parseAppointmentSlotStartMs,
  resolveStandardDurationMinutes,
} from './counter-appointment-reservation';

function makeAppointment(overrides: Partial<CounterAppointment> = {}): CounterAppointment {
  return {
    id: 'apt-1',
    appointmentCode: 'APT-20261220-0001',
    tenantCode: 'pk-alpha',
    tenantName: 'Cơ sở Alpha',
    userId: 'cust-1',
    serviceId: 'svc-15',
    serviceCode: 'SVC-0001',
    serviceName: 'Khám tổng quát',
    slotId: 'slot-1',
    workDate: '2026-12-20',
    slotStart: '10:00:00',
    slotEnd: '10:15:00',
    customerName: 'Nguyễn Văn A',
    customerPhone: '0901234567',
    customerEmail: null,
    notes: null,
    cancellationReason: null,
    requestedProviderId: 'sp-lan',
    requestedProviderCode: 'SP-01',
    requestedProviderName: 'Bác sĩ Lan',
    qrToken: null,
    status: 'CONFIRMED',
    canModify: false,
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

function makeService(overrides: Partial<CounterService> = {}): CounterService {
  return {
    id: 'svc-15',
    serviceCode: 'SVC-0001',
    serviceName: 'Khám tổng quát',
    standardDuration: 15,
    price: 150000,
    status: 'ACTIVE',
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

function makeTicket(overrides: Partial<CounterTicket> = {}): CounterTicket {
  return {
    id: 't-1',
    ticketCode: 'A-001',
    sequenceNumber: 1,
    workDate: '2026-12-20',
    serviceId: 'svc-15',
    serviceCode: 'SVC-0001',
    serviceName: 'Khám tổng quát',
    serviceStandardDuration: 15,
    appointmentId: 'apt-1',
    appointmentCode: 'APT-20261220-0001',
    receptionPointId: null,
    receptionPointName: null,
    counterStaffId: null,
    counterStaffName: null,
    counterLabel: null,
    providerId: null,
    providerName: null,
    recallCount: 0,
    version: 1,
    autoCompleted: false,
    actualDuration: null,
    customerType: 'APPOINTMENT',
    customerName: 'Nguyễn Văn A',
    customerPhone: '0901234567',
    status: 'WAITING',
    currentServingNumber: null,
    queuePosition: null,
    peopleAheadCount: null,
    estimatedWaitMinutes: null,
    approachingTurnAlert: false,
    feedbackToken: null,
    feedbackExpiresAt: null,
    issuedAt: null,
    calledAt: null,
    servedAt: null,
    completedAt: null,
    ...overrides,
  };
}

const UTC_1000 = Date.UTC(2026, 11, 20, 10, 0, 0);
const MINUTE = 60_000;

describe('counter appointment reservation helpers', () => {
  it('parses the three slot shapes and rejects invalid workDate or slotStart values', () => {
    expect(parseAppointmentSlotStartMs('2026-12-20', '10:00:00')).toBe(UTC_1000);
    expect(parseAppointmentSlotStartMs('2026-12-20', '10:00')).toBe(UTC_1000);
    expect(parseAppointmentSlotStartMs('2026-12-20', '9:05:30')).toBe(
      Date.UTC(2026, 11, 20, 9, 5, 30)
    );
    expect(parseAppointmentSlotStartMs(null, '10:00:00')).toBeNull();
    expect(parseAppointmentSlotStartMs('2026-12-20', null)).toBeNull();
    expect(parseAppointmentSlotStartMs('20-12-2026', '10:00:00')).toBeNull();
    expect(parseAppointmentSlotStartMs('2026-13-20', '10:00:00')).toBeNull();
    expect(parseAppointmentSlotStartMs('2026-02-30', '10:00:00')).toBeNull();
    expect(parseAppointmentSlotStartMs('2026-12-20', '24:00:00')).toBeNull();
    expect(parseAppointmentSlotStartMs('2026-12-20', '10:60:00')).toBeNull();
    expect(parseAppointmentSlotStartMs('2026-12-20', '10:00:60')).toBeNull();
    expect(parseAppointmentSlotStartMs('2026-12-20', 'not-a-time')).toBeNull();
  });

  it('formats wall-clock slot labels to HH:mm in the specified Tenant timeZone', () => {
    expect(formatReservationSlotLabel(UTC_1000)).toBe('10:00');
    expect(formatReservationSlotLabel(Date.UTC(2026, 11, 20, 9, 5, 30))).toBe('09:05');
    expect(formatReservationSlotLabel(Date.UTC(2026, 11, 20, 3, 0, 0), 'Asia/Ho_Chi_Minh')).toBe(
      '10:00'
    );
    expect(
      formatReservationSlotLabel(Date.UTC(2026, 11, 20, 18, 0, 0), 'America/Los_Angeles')
    ).toBe('10:00');
  });

  it('parses Appointment slotStart in the specified Tenant timeZone', () => {
    expect(parseAppointmentSlotStartMs('2026-12-20', '10:00:00', 'Asia/Ho_Chi_Minh')).toBe(
      Date.UTC(2026, 11, 20, 3, 0, 0)
    );
    expect(parseAppointmentSlotStartMs('2026-12-20', '10:00:00', 'America/Los_Angeles')).toBe(
      Date.UTC(2026, 11, 20, 18, 0, 0)
    );
  });

  it('resolves standard duration and falls back to 15 minutes when missing or non-positive', () => {
    const services = [
      makeService({ id: 'svc-15', standardDuration: 15 }),
      makeService({ id: 'svc-30', standardDuration: 30 }),
      makeService({ id: 'svc-null', standardDuration: null }),
      makeService({ id: 'svc-zero', standardDuration: 0 }),
      makeService({ id: 'svc-negative', standardDuration: -5 }),
    ];

    expect(resolveStandardDurationMinutes(services, 'svc-15')).toBe(15);
    expect(resolveStandardDurationMinutes(services, 'svc-30')).toBe(30);
    expect(resolveStandardDurationMinutes(services, 'svc-null')).toBe(
      DEFAULT_SERVICE_STANDARD_DURATION_MINUTES
    );
    expect(resolveStandardDurationMinutes(services, 'svc-zero')).toBe(15);
    expect(resolveStandardDurationMinutes(services, 'svc-negative')).toBe(15);
    expect(resolveStandardDurationMinutes(services, 'missing')).toBe(15);
    expect(resolveStandardDurationMinutes(services, null)).toBe(15);
  });

  it('computes the reservation window with the 15-minute floor and slotStart + 10m release', () => {
    expect(computeReservationWindow(UTC_1000, 15)).toEqual({
      standardDurationMinutes: 15,
      leadMinutes: 16,
      windowStartMs: Date.UTC(2026, 11, 20, 9, 44, 0),
      windowEndMs: Date.UTC(2026, 11, 20, 10, 10, 0),
    });
    expect(computeReservationWindow(UTC_1000, 5)).toMatchObject({
      leadMinutes: 15,
      windowStartMs: Date.UTC(2026, 11, 20, 9, 45, 0),
    });
    expect(computeReservationWindow(UTC_1000, 30)).toMatchObject({
      leadMinutes: 31,
      windowStartMs: Date.UTC(2026, 11, 20, 9, 29, 0),
    });
  });

  it('locks boundaries [windowStart, windowEnd) for today\u2019s CONFIRMED appointed Appointment', () => {
    const appointment = makeAppointment();
    const services = [makeService()];

    const evaluateAt = (nowMs: number) =>
      evaluateCounterReservations({
        appointments: [appointment],
        services,
        tickets: [],
        nowMs,
      });

    expect(evaluateAt(Date.UTC(2026, 11, 20, 9, 43, 59, 999)).reservationsByProviderId).toEqual({});
    expect(evaluateAt(Date.UTC(2026, 11, 20, 9, 44, 0)).reservationsByProviderId['sp-lan']).toEqual(
      {
        appointmentId: 'apt-1',
        providerId: 'sp-lan',
        slotStartMs: UTC_1000,
        slotStartLabel: '10:00',
        windowStartMs: Date.UTC(2026, 11, 20, 9, 44, 0),
        windowEndMs: Date.UTC(2026, 11, 20, 10, 10, 0),
      }
    );
    expect(
      evaluateAt(Date.UTC(2026, 11, 20, 10, 9, 59, 999)).reservationsByProviderId
    ).toHaveProperty('sp-lan');
    expect(evaluateAt(Date.UTC(2026, 11, 20, 10, 10, 0)).reservationsByProviderId).toEqual({});
  });

  it('uses a 15-minute fallback duration when the Service duration is null or non-positive', () => {
    const services = [
      makeService({ id: 'svc-null', standardDuration: null }),
      makeService({ id: 'svc-zero', standardDuration: 0 }),
    ];
    const appointmentNull = makeAppointment({ id: 'apt-null', serviceId: 'svc-null' });
    const appointmentZero = makeAppointment({
      id: 'apt-zero',
      serviceId: 'svc-zero',
      requestedProviderId: 'sp-zero',
    });

    const evaluation = evaluateCounterReservations({
      appointments: [appointmentNull, appointmentZero],
      services,
      tickets: [],
      nowMs: Date.UTC(2026, 11, 20, 9, 44, 0),
    });

    expect(evaluation.reservationsByProviderId['sp-lan']?.windowStartMs).toBe(
      Date.UTC(2026, 11, 20, 9, 44, 0)
    );
    expect(evaluation.reservationsByProviderId['sp-zero']?.windowStartMs).toBe(
      Date.UTC(2026, 11, 20, 9, 44, 0)
    );
  });

  it('ignores non-CONFIRMED, other-day, unappointed, and malformed Appointments', () => {
    const appointments = [
      makeAppointment({ id: 'apt-checked', status: 'CHECKED_IN', requestedProviderId: 'sp-a' }),
      makeAppointment({ id: 'apt-completed', status: 'COMPLETED', requestedProviderId: 'sp-b' }),
      makeAppointment({ id: 'apt-other-day', workDate: '2026-12-21', requestedProviderId: 'sp-c' }),
      makeAppointment({ id: 'apt-none', requestedProviderId: null }),
      makeAppointment({ id: 'apt-blank', requestedProviderId: '   ' }),
      makeAppointment({ id: 'apt-bad-slot', slotStart: 'bad', requestedProviderId: 'sp-d' }),
    ];

    const evaluation = evaluateCounterReservations({
      appointments,
      services: [makeService()],
      tickets: [],
      nowMs: UTC_1000,
    });

    expect(evaluation.reservationsByProviderId).toEqual({});
    expect(evaluation.todayWorkDate).toBe('2026-12-20');
  });

  it('supports an explicit todayWorkDate override', () => {
    const evaluation = evaluateCounterReservations({
      appointments: [makeAppointment({ workDate: '2026-12-21', slotStart: '00:00:00' })],
      services: [makeService()],
      tickets: [],
      nowMs: Date.UTC(2026, 11, 20, 23, 50, 0),
      todayWorkDate: '2026-12-21',
    });

    expect(evaluation.todayWorkDate).toBe('2026-12-21');
    expect(evaluation.reservationsByProviderId['sp-lan']?.slotStartLabel).toBe('00:00');
  });

  it('defaults todayWorkDate to UTC and evaluates lock windows in the provided Tenant timeZone', () => {
    // 2026-11-30T17:00:00Z is 2026-11-30 in UTC, 2026-12-01 00:00 ICT, and 2026-11-30 09:00 PST.
    const defaultUtcEval = evaluateCounterReservations({
      appointments: [],
      services: [makeService()],
      tickets: [],
      nowMs: Date.UTC(2026, 10, 30, 17, 0, 0),
    });
    expect(defaultUtcEval.todayWorkDate).toBe('2026-11-30');

    const midnightIctEval = evaluateCounterReservations({
      appointments: [
        makeAppointment({
          id: 'apt-ict-today',
          workDate: '2026-12-01',
          slotStart: '00:00:00',
        }),
        makeAppointment({
          id: 'apt-utc-yesterday',
          workDate: '2026-11-30',
          slotStart: '23:50:00',
          requestedProviderId: 'sp-yesterday',
        }),
      ],
      services: [makeService()],
      tickets: [],
      nowMs: Date.UTC(2026, 10, 30, 17, 0, 0), // 2026-12-01 00:00:00 ICT
      timeZone: 'Asia/Ho_Chi_Minh',
    });

    expect(midnightIctEval.todayWorkDate).toBe('2026-12-01');
    expect(midnightIctEval.reservationsByProviderId['sp-lan']).toMatchObject({
      appointmentId: 'apt-ict-today',
      slotStartMs: Date.UTC(2026, 10, 30, 17, 0, 0),
      slotStartLabel: '00:00',
    });
    expect(midnightIctEval.reservationsByProviderId['sp-yesterday']).toBeUndefined();

    // America/Los_Angeles (UTC-8 in December): 10:00 PST is 18:00Z; lock window is [17:44Z, 18:10Z).
    const laAppointment = makeAppointment({
      id: 'apt-la',
      workDate: '2026-12-20',
      slotStart: '10:00:00',
    });
    const laInsideWindow = evaluateCounterReservations({
      appointments: [laAppointment],
      services: [makeService()],
      tickets: [],
      nowMs: Date.UTC(2026, 11, 20, 17, 45, 0),
      timeZone: 'America/Los_Angeles',
    });
    expect(laInsideWindow.todayWorkDate).toBe('2026-12-20');
    expect(laInsideWindow.reservationsByProviderId['sp-lan']).toMatchObject({
      appointmentId: 'apt-la',
      slotStartMs: Date.UTC(2026, 11, 20, 18, 0, 0),
      slotStartLabel: '10:00',
    });

    const laAtUtc1000 = evaluateCounterReservations({
      appointments: [laAppointment],
      services: [makeService()],
      tickets: [],
      nowMs: UTC_1000, // 02:00 PST — 8 hours before 10:00 PST
      timeZone: 'America/Los_Angeles',
    });
    expect(laAtUtc1000.reservationsByProviderId).toEqual({});
  });

  it('releases the reservation when a linked Queue Ticket reaches a releasing status', () => {
    const services = [makeService()];
    const appointment = makeAppointment();

    for (const status of ['CALLING', 'SERVING', 'COMPLETED', 'NO_SHOW'] as const) {
      const evaluation = evaluateCounterReservations({
        appointments: [appointment],
        services,
        tickets: [makeTicket({ status, appointmentId: 'apt-1' })],
        nowMs: UTC_1000,
      });
      expect(evaluation.reservationsByProviderId).toEqual({});
    }

    const waitingEvaluation = evaluateCounterReservations({
      appointments: [appointment],
      services,
      tickets: [makeTicket({ status: 'WAITING', appointmentId: 'apt-1' })],
      nowMs: UTC_1000,
    });
    expect(waitingEvaluation.reservationsByProviderId).toHaveProperty('sp-lan');

    const codeLinkedEvaluation = evaluateCounterReservations({
      appointments: [appointment],
      services,
      tickets: [
        makeTicket({
          status: 'CALLING',
          appointmentId: null,
          appointmentCode: 'APT-20261220-0001',
        }),
      ],
      nowMs: UTC_1000,
    });
    expect(codeLinkedEvaluation.reservationsByProviderId).toEqual({});
  });

  it('picks the earliest slotStart when multiple Appointments reserve the same Service Point', () => {
    const evaluation = evaluateCounterReservations({
      appointments: [
        makeAppointment({ id: 'apt-later', slotStart: '10:00:00' }),
        makeAppointment({ id: 'apt-earlier', slotStart: '09:50:00' }),
        makeAppointment({ id: 'apt-tie-b', slotStart: '09:50:00' }),
      ],
      services: [makeService()],
      tickets: [],
      nowMs: Date.UTC(2026, 11, 20, 9, 50, 0),
    });

    expect(evaluation.reservationsByProviderId['sp-lan']?.appointmentId).toBe('apt-earlier');
  });

  it('resolves same-slot ties by appointmentId', () => {
    const evaluation = evaluateCounterReservations({
      appointments: [
        makeAppointment({ id: 'apt-b', slotStart: '10:00:00' }),
        makeAppointment({ id: 'apt-a', slotStart: '10:00:00' }),
      ],
      services: [makeService()],
      tickets: [],
      nowMs: UTC_1000,
    });

    expect(evaluation.reservationsByProviderId['sp-lan']?.appointmentId).toBe('apt-a');
  });

  it('commits Service Points held by WAITING, CALLING, or SERVING Tickets until terminal states', () => {
    const evaluation = evaluateCounterReservations({
      appointments: [],
      services: [],
      tickets: [
        makeTicket({ id: 't-calling', providerId: 'sp-calling', status: 'CALLING' }),
        makeTicket({ id: 't-serving', providerId: 'sp-serving', status: 'SERVING' }),
        makeTicket({ id: 't-completed', providerId: 'sp-completed', status: 'COMPLETED' }),
        makeTicket({ id: 't-noshow', providerId: 'sp-noshow', status: 'NO_SHOW' }),
        makeTicket({ id: 't-waiting', providerId: 'sp-waiting', status: 'WAITING' }),
        makeTicket({ id: 't-unassigned', providerId: null, status: 'CALLING' }),
        makeTicket({ id: 't-blank', providerId: '  ', status: 'SERVING' }),
        makeTicket({ id: 't-dup', providerId: 'sp-calling', status: 'SERVING' }),
      ],
      nowMs: UTC_1000,
    });

    expect(evaluation.commitmentsByProviderId).toEqual({
      'sp-calling': { ticketId: 't-calling', providerId: 'sp-calling', status: 'CALLING' },
      'sp-serving': { ticketId: 't-serving', providerId: 'sp-serving', status: 'SERVING' },
      'sp-waiting': { ticketId: 't-waiting', providerId: 'sp-waiting', status: 'WAITING' },
    });
  });

  it('keeps an appointed WAITING ticket committed and the Service Point unselectable until COMPLETED or NO_SHOW', () => {
    const appointmentTicket = makeTicket({
      id: 't-wait-appointed',
      providerId: 'sp-lan',
      status: 'WAITING',
      customerType: 'APPOINTMENT',
    });
    const waitingEvaluation = evaluateCounterReservations({
      appointments: [],
      services: [],
      tickets: [appointmentTicket],
      nowMs: UTC_1000,
    });

    expect(waitingEvaluation.commitmentsByProviderId['sp-lan']).toEqual({
      ticketId: 't-wait-appointed',
      providerId: 'sp-lan',
      status: 'WAITING',
    });
    const items = buildServicePointDockItems({
      servicePoints: [
        {
          staffId: 'sp-lan',
          staffCode: 'SP-01',
          fullName: 'Bác sĩ Lan',
          busyServingCount: 0,
          servedCountToday: 0,
          available: true,
        },
      ],
      evaluation: waitingEvaluation,
      selectedProviderId: null,
      isOverrideLocked: false,
    });
    expect(items[0]).toMatchObject({
      providerId: 'sp-lan',
      state: 'committed',
      available: false,
      selectable: false,
      availabilityLabel: 'Không khả dụng',
      commitmentLabel: 'Đang giữ chỗ cho lịch hẹn',
    });

    for (const status of ['COMPLETED', 'NO_SHOW'] as const) {
      const terminalEvaluation = evaluateCounterReservations({
        appointments: [],
        services: [],
        tickets: [{ ...appointmentTicket, status }],
        nowMs: UTC_1000,
      });
      expect(terminalEvaluation.commitmentsByProviderId).toEqual({});
    }
  });

  it('does not label WALK_IN tickets as appointment holds even when they carry a providerId', () => {
    const evaluation = evaluateCounterReservations({
      appointments: [],
      services: [],
      tickets: [
        makeTicket({
          id: 't-walkin',
          providerId: 'sp-lan',
          status: 'SERVING',
          customerType: 'WALK_IN',
          appointmentId: null,
          appointmentCode: null,
        }),
        makeTicket({
          id: 't-walkin-linked',
          providerId: 'sp-linked',
          status: 'CALLING',
          customerType: 'WALK_IN',
          appointmentId: 'apt-linked',
        }),
      ],
      nowMs: UTC_1000,
    });

    expect(evaluation.commitmentsByProviderId).toEqual({
      'sp-linked': { ticketId: 't-walkin-linked', providerId: 'sp-linked', status: 'CALLING' },
    });
    const items = buildServicePointDockItems({
      servicePoints: [
        {
          staffId: 'sp-lan',
          staffCode: 'SP-01',
          fullName: 'Bác sĩ Lan',
          busyServingCount: 0,
          servedCountToday: 0,
          available: true,
        },
      ],
      evaluation,
      selectedProviderId: null,
      isOverrideLocked: false,
    });
    expect(items[0]).toMatchObject({
      state: 'available',
      available: true,
      commitmentLabel: null,
    });
    expect(items[0]?.commitmentLabel).not.toBe('Đang giữ chỗ cho lịch hẹn');
  });

  it('exposes the 16-minute lead for the 15-minute standard duration default', () => {
    expect(computeReservationWindow(UTC_1000, 15).windowStartMs).toBe(UTC_1000 - 16 * MINUTE);
  });

  it('resolves standard duration identically for ReadonlyMap and array inputs with first-match-wins', () => {
    const services = [
      makeService({ id: 'svc-dup', standardDuration: 25 }),
      makeService({ id: 'svc-dup', standardDuration: 45 }),
      makeService({ id: 'svc-null', standardDuration: null }),
      makeService({ id: 'svc-zero', standardDuration: 0 }),
      makeService({ id: 'svc-negative', standardDuration: -10 }),
      makeService({ id: 'svc-30', standardDuration: 30 }),
    ];
    const servicesById = new Map<string, CounterService>();
    for (const service of services) {
      if (!servicesById.has(service.id)) {
        servicesById.set(service.id, service);
      }
    }

    for (const serviceId of [
      'svc-dup',
      'svc-null',
      'svc-zero',
      'svc-negative',
      'svc-30',
      'missing',
      null,
    ]) {
      expect(resolveStandardDurationMinutes(servicesById, serviceId)).toBe(
        resolveStandardDurationMinutes(services, serviceId)
      );
    }
    expect(resolveStandardDurationMinutes(servicesById, 'svc-dup')).toBe(25);
  });

  it('preserves first-match-wins on duplicate service IDs and exact non-empty ticket linking rules', () => {
    const services = [
      makeService({ id: 'svc-dup', standardDuration: 30 }),
      makeService({ id: 'svc-dup', standardDuration: 5 }),
    ];

    // 30-minute standard duration yields a 31-minute lead (window starts at 09:29),
    // whereas the duplicate 5-minute entry would yield a 15-minute lead (09:45).
    const duplicateServiceEval = evaluateCounterReservations({
      appointments: [makeAppointment({ id: 'apt-dup-svc', serviceId: 'svc-dup' })],
      services,
      tickets: [],
      nowMs: Date.UTC(2026, 11, 20, 9, 30, 0),
    });
    expect(duplicateServiceEval.reservationsByProviderId['sp-lan']?.appointmentId).toBe(
      'apt-dup-svc'
    );

    // Multiple tickets linked to the same appointment: a later releasing ticket releases the lock.
    const multiTicketEval = evaluateCounterReservations({
      appointments: [makeAppointment({ id: 'apt-multi', appointmentCode: 'APT-MULTI' })],
      services,
      tickets: [
        makeTicket({ id: 't-wait', status: 'WAITING', appointmentId: 'apt-multi' }),
        makeTicket({
          id: 't-serve',
          status: 'SERVING',
          appointmentId: null,
          appointmentCode: 'APT-MULTI',
        }),
      ],
      nowMs: UTC_1000,
    });
    expect(multiTicketEval.reservationsByProviderId).toEqual({});

    // Empty appointmentCode and whitespace-padded appointmentCode must not link.
    const nonExactCodeEval = evaluateCounterReservations({
      appointments: [
        makeAppointment({
          id: 'apt-empty-code',
          appointmentCode: '',
          requestedProviderId: 'sp-empty',
        }),
        makeAppointment({
          id: 'apt-padded-code',
          appointmentCode: 'APT-20261220-0001',
          requestedProviderId: 'sp-padded',
        }),
      ],
      services,
      tickets: [
        makeTicket({
          id: 't-empty-code',
          status: 'COMPLETED',
          appointmentId: null,
          appointmentCode: '',
        }),
        makeTicket({
          id: 't-padded-code',
          status: 'COMPLETED',
          appointmentId: null,
          appointmentCode: ' APT-20261220-0001 ',
        }),
      ],
      nowMs: UTC_1000,
    });
    expect(nonExactCodeEval.reservationsByProviderId['sp-empty']?.appointmentId).toBe(
      'apt-empty-code'
    );
    expect(nonExactCodeEval.reservationsByProviderId['sp-padded']?.appointmentId).toBe(
      'apt-padded-code'
    );
  });

  it('evaluates a large synthetic snapshot (500 appointments, 500 tickets, 100 services) accurately', () => {
    const services: CounterService[] = Array.from(Array(100).keys(), (index) =>
      makeService({
        id: `svc-${index}`,
        serviceCode: `SVC-${String(index).padStart(4, '0')}`,
        standardDuration: index % 10 === 0 ? null : 15 + (index % 20),
      })
    );
    const appointments: CounterAppointment[] = Array.from(Array(500).keys(), (index) =>
      makeAppointment({
        id: `apt-${index}`,
        appointmentCode: `APT-20261220-${String(index).padStart(4, '0')}`,
        serviceId: `svc-${index % 100}`,
        requestedProviderId: `sp-${index}`,
      })
    );
    const tickets: CounterTicket[] = Array.from(Array(500).keys(), (index) =>
      makeTicket({
        id: `t-${index}`,
        serviceId: `svc-${index % 100}`,
        appointmentId: index % 2 === 0 ? `apt-${index}` : null,
        appointmentCode: index % 2 === 1 ? `APT-20261220-${String(index).padStart(4, '0')}` : null,
        providerId: index < 50 ? `sp-${index}` : null,
        status: index % 4 === 0 ? 'CALLING' : index % 4 === 1 ? 'SERVING' : 'WAITING',
      })
    );

    const evaluation = evaluateCounterReservations({
      appointments,
      services,
      tickets,
      nowMs: UTC_1000,
    });

    // Indices where index % 4 is 2 or 3 have WAITING tickets, so their 250 providers stay reserved.
    expect(Object.keys(evaluation.reservationsByProviderId)).toHaveLength(250);
    expect(evaluation.reservationsByProviderId['sp-0']).toBeUndefined();
    expect(evaluation.reservationsByProviderId['sp-1']).toBeUndefined();
    expect(evaluation.reservationsByProviderId['sp-2']?.appointmentId).toBe('apt-2');
    expect(evaluation.reservationsByProviderId['sp-3']?.appointmentId).toBe('apt-3');
    // First 50 tickets with CALLING, SERVING, or WAITING (appointment-linked) commit all 50 providers.
    expect(Object.keys(evaluation.commitmentsByProviderId)).toHaveLength(50);
  });
});
