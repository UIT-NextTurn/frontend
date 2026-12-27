import {
  backendCounterQueueBoardSchema,
  counterAppointmentSchema,
  counterQueueBoardSchema,
  counterServiceSchema,
  counterSnapshotSchema,
  counterTicketSchema,
  resolveBoardAutoCompletionEnabled,
} from './counter-snapshot.schema';

const boardTicket = {
  id: 't-1',
  ticketCode: 'A-001',
  sequenceNumber: 1,
  serviceId: 'svc-1',
  serviceCode: 'SVC-0001',
  serviceName: 'Khám tổng quát',
  customerType: 'APPOINTMENT',
  customerName: 'Nguyễn Văn A',
  customerPhone: '0901234567',
  status: 'WAITING',
  priorityScore: 100,
  waitingMinutes: 4,
  recallCount: 0,
  version: 2,
  autoCompleted: false,
  actualDuration: null,
  counterStaffId: null,
  counterStaffName: null,
  counterLabel: null,
  providerId: null,
  providerName: null,
  issuedAt: '2026-12-20T08:00:00',
  calledAt: null,
  servedAt: null,
  completedAt: null,
};

const appointment = {
  id: 'apt-1',
  appointmentCode: 'APT-20261220-0001',
  tenantCode: 'pk-alpha',
  tenantName: 'Cơ sở Alpha',
  userId: 'user-1',
  serviceId: 'svc-1',
  serviceCode: 'SVC-0001',
  serviceName: 'Khám tổng quát',
  slotId: 'slot-1',
  workDate: '2026-12-20',
  slotStart: '09:00:00',
  slotEnd: '09:15:00',
  customerName: 'Trần Thị B',
  customerPhone: '0912345678',
  customerEmail: null,
  notes: null,
  cancellationReason: null,
  requestedProviderId: 'staff-1',
  requestedProviderCode: 'SP-01',
  requestedProviderName: 'Phòng 201',
  qrToken: 'signed-token',
  status: 'CONFIRMED',
  canModify: true,
  createdAt: '2026-12-19T02:00:00Z',
  updatedAt: '2026-12-19T02:00:00Z',
};

const ticket = {
  id: 't-1',
  ticketCode: 'A-001',
  sequenceNumber: 1,
  workDate: '2026-12-20',
  serviceId: 'svc-1',
  serviceCode: 'SVC-0001',
  serviceName: 'Khám tổng quát',
  serviceStandardDuration: 15,
  appointmentId: 'apt-1',
  appointmentCode: 'APT-20261220-0001',
  receptionPointId: 'rp-1',
  receptionPointName: 'Sảnh chính',
  counterStaffId: 'cs-1',
  counterStaffName: 'Lê Minh',
  counterLabel: 'Quầy 02',
  providerId: null,
  providerName: null,
  recallCount: 1,
  version: 3,
  autoCompleted: false,
  actualDuration: null,
  customerType: 'APPOINTMENT',
  customerName: 'Nguyễn Văn A',
  customerPhone: '0901234567',
  status: 'CALLING',
  currentServingNumber: 'A-001',
  queuePosition: null,
  peopleAheadCount: 0,
  estimatedWaitMinutes: 0,
  approachingTurnAlert: false,
  feedbackToken: null,
  feedbackExpiresAt: null,
  issuedAt: '2026-12-20T08:00:00',
  calledAt: '2026-12-20T08:10:00',
  servedAt: null,
  completedAt: null,
};

describe('counter snapshot schemas', () => {
  it('normalizes a complete snapshot payload', () => {
    const parsed = counterSnapshotSchema.parse({
      board: {
        workDate: '2026-12-20',
        serviceId: 'svc-1',
        waitingTickets: [boardTicket],
        callingTickets: [],
        servingTickets: [],
        completedTickets: [],
        servicePoints: [
          {
            staffId: 'staff-1',
            staffCode: 'SP-01',
            fullName: 'Bác sĩ Lan',
            busyServingCount: 1,
            servedCountToday: 5,
            available: true,
          },
        ],
      },
      appointments: [appointment],
      tickets: [ticket],
      serverTimeUtc: '2026-12-20T10:00:00.000Z',
    });

    expect(parsed.board.waitingTickets[0]).toMatchObject({
      id: 't-1',
      ticketCode: 'A-001',
      customerType: 'APPOINTMENT',
      status: 'WAITING',
    });
    expect(parsed.board.servicePoints[0]?.available).toBe(true);
    expect(parsed.appointments[0]?.requestedProviderId).toBe('staff-1');
    expect(parsed.tickets[0]?.status).toBe('CALLING');
    expect(parsed.serverTimeUtc).toBe('2026-12-20T10:00:00.000Z');
  });

  it('translates backend board.specialists to canonical board.servicePoints', () => {
    const parsed = backendCounterQueueBoardSchema.parse({
      workDate: '2026-12-20',
      serviceId: 'svc-1',
      specialists: [
        {
          staffId: 'staff-1',
          staffCode: 'SP-01',
          fullName: 'Bác sĩ Lan',
          busyServingCount: 1,
          servedCountToday: 5,
          available: true,
        },
      ],
    });

    expect(parsed.servicePoints).toHaveLength(1);
    expect(parsed.servicePoints[0]?.staffId).toBe('staff-1');
    expect('specialists' in parsed).toBe(false);
  });

  it('fills null and empty defaults for sparse backend payloads', () => {
    const board = counterQueueBoardSchema.parse({
      waitingTickets: [],
      callingTickets: [],
      servingTickets: [],
      completedTickets: [],
      servicePoints: [],
    });
    expect(board.workDate).toBeNull();
    expect(board.serviceId).toBeNull();
    expect(board.waitingTickets).toEqual([]);

    const sparseTicket = counterTicketSchema.parse({
      id: 't-2',
      ticketCode: 'B-001',
      status: 'WAITING',
    });
    expect(sparseTicket.customerType).toBeNull();
    expect(sparseTicket.counterLabel).toBeNull();
    expect(sparseTicket.serviceStandardDuration).toBeNull();

    const sparseAppointment = counterAppointmentSchema.parse({
      id: 'apt-2',
      appointmentCode: 'APT-2',
      status: 'PENDING',
    });
    expect(sparseAppointment.requestedProviderId).toBeNull();
    expect(sparseAppointment.canModify).toBeNull();

    const sparseService = counterServiceSchema.parse({
      id: 'svc-2',
      serviceCode: 'SVC-0002',
      serviceName: 'Tư vấn',
      status: 'ACTIVE',
    });
    expect(sparseService.standardDuration).toBeNull();
    expect(sparseService.price).toBeNull();
  });

  it('parses optional backend waiting-ticket eligibility lock fields', () => {
    const locked = counterQueueBoardSchema.parse({
      waitingTickets: [
        {
          ...boardTicket,
          callEligible: false,
          callIneligibilityReason: 'Điểm phục vụ đặt hẹn đang bận',
        },
        {
          ...boardTicket,
          id: 't-2',
          ticketCode: 'A-002',
          callEligible: true,
          callIneligibilityReason: null,
        },
      ],
    });

    expect(locked.waitingTickets[0]?.callEligible).toBe(false);
    expect(locked.waitingTickets[0]?.callIneligibilityReason).toBe('Điểm phục vụ đặt hẹn đang bận');
    expect(locked.waitingTickets[1]?.callEligible).toBe(true);
    expect(locked.waitingTickets[1]?.callIneligibilityReason).toBeNull();
  });

  it('parses optional Tenant auto-completion flags and defaults enabled', () => {
    const disabled = counterQueueBoardSchema.parse({
      autoCompleteEnabled: false,
      autoCompletionEnabled: false,
    });
    expect(disabled.autoCompleteEnabled).toBe(false);
    expect(disabled.autoCompletionEnabled).toBe(false);
    expect(resolveBoardAutoCompletionEnabled(disabled)).toBe(false);

    const aliasDisabled = counterQueueBoardSchema.parse({ autoCompletionEnabled: false });
    expect(resolveBoardAutoCompletionEnabled(aliasDisabled)).toBe(false);

    const enabled = counterQueueBoardSchema.parse({ autoCompleteEnabled: true });
    expect(resolveBoardAutoCompletionEnabled(enabled)).toBe(true);

    const sparse = counterQueueBoardSchema.parse({});
    expect(sparse.autoCompleteEnabled).toBeUndefined();
    expect(resolveBoardAutoCompletionEnabled(sparse)).toBe(true);
    expect(resolveBoardAutoCompletionEnabled(null)).toBe(true);
  });

  it('rejects malformed required identities and enum values', () => {
    expect(
      counterQueueBoardSchema.safeParse({
        waitingTickets: [{ id: '', ticketCode: 'A-1', status: 'WAITING' }],
      }).success
    ).toBe(false);
    expect(
      counterTicketSchema.safeParse({ id: 't-1', ticketCode: 'A-1', status: 'UNKNOWN' }).success
    ).toBe(false);
    expect(
      counterAppointmentSchema.safeParse({
        id: 'apt-1',
        appointmentCode: 'APT-1',
        status: 'BOGUS',
      }).success
    ).toBe(false);
    expect(
      counterServiceSchema.safeParse({
        id: 'svc-1',
        serviceCode: 'SVC-0001',
        serviceName: 'Tư vấn',
        status: 'ARCHIVED',
      }).success
    ).toBe(false);
  });
});
