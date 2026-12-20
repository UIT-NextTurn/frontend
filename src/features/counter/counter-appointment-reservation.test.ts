import type { CounterAppointment, CounterService, CounterTicket } from './counter-snapshot.schema';
import { buildServicePointDockItems } from './counter-service-point-dispatch';
import {
  DEFAULT_SERVICE_STANDARD_DURATION_MINUTES,
  computeReservationWindow,
  createEmptyReservationEvaluation,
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

  it('formats UTC wall-clock slot labels to HH:mm', () => {
    expect(formatReservationSlotLabel(UTC_1000)).toBe('10:00');
    expect(formatReservationSlotLabel(Date.UTC(2026, 11, 20, 9, 5, 30))).toBe('09:05');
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

  it('commits Service Points held by CALLING or SERVING Tickets until terminal states', () => {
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
    });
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
      specialists: [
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

  it('creates an empty evaluation placeholder', () => {
    expect(createEmptyReservationEvaluation()).toEqual({
      todayWorkDate: '',
      reservationsByProviderId: {},
      commitmentsByProviderId: {},
    });
  });

  it('exposes the 16-minute lead for the 15-minute standard duration default', () => {
    expect(computeReservationWindow(UTC_1000, 15).windowStartMs).toBe(UTC_1000 - 16 * MINUTE);
  });
});
