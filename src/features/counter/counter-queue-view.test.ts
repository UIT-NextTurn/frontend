import type {
  CounterBoardTicket,
  CounterService,
  CounterSnapshot,
} from './counter-snapshot.schema';
import { normalizeCounterCallLabel } from './counter-queue-storage';
import {
  CALL_NEXT_ERROR_FALLBACK,
  COUNTER_BUSY_MESSAGE,
  findSnapshotTicketState,
  getCallLabelDiffNote,
  getCallingColumnTickets,
  getStatusColumnTickets,
  isCallingTicketClaimed,
  isWaitingTicketLocked,
  MISSING_CALL_LABEL_MESSAGE,
  readCounterErrorInfo,
  resolveAutoCompletedToast,
  resolveCounterErrorMessage,
  resolveStaleTicketToast,
  selectActiveServices,
  TRANSITION_ERROR_FALLBACK,
} from './counter-queue-view';

function makeTicket(overrides: Partial<CounterBoardTicket> = {}): CounterBoardTicket {
  return {
    id: 't-1',
    ticketCode: 'A-001',
    sequenceNumber: 1,
    serviceId: 'svc-1',
    serviceCode: 'SVC-0001',
    serviceName: 'Khám tổng quát',
    customerType: 'WALK_IN',
    customerName: 'Nguyễn Văn A',
    customerPhone: '0901234567',
    status: 'WAITING',
    priorityScore: 0,
    waitingMinutes: 4,
    recallCount: 0,
    version: 1,
    autoCompleted: false,
    actualDuration: null,
    counterStaffId: null,
    counterStaffName: null,
    counterLabel: null,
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

function makeService(overrides: Partial<CounterService> = {}): CounterService {
  return {
    id: 'svc-1',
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

function makeSnapshot(overrides: Partial<CounterSnapshot> = {}): CounterSnapshot {
  return {
    board: {
      workDate: '2026-12-20',
      serviceId: 'svc-1',
      waitingTickets: [],
      callingTickets: [],
      servingTickets: [],
      completedTickets: [],
      servicePoints: [],
    },
    appointments: [],
    tickets: [],
    serverTimeUtc: '2026-12-20T10:00:00.000Z',
    tenantTimeZone: 'UTC',
    ...overrides,
  };
}

describe('counter queue view helpers', () => {
  it('filters active services and preserves backend order', () => {
    const services = [
      makeService({ id: 'svc-2', serviceName: 'Dịch vụ 2' }),
      makeService({ id: 'svc-1', status: 'INACTIVE' }),
      makeService({ id: 'svc-3', serviceName: 'Dịch vụ 3' }),
    ];

    expect(selectActiveServices(services).map((service) => service.id)).toEqual(['svc-2', 'svc-3']);
  });

  it('matches claims strictly by ticket id and counterStaffId', () => {
    const ticket = makeTicket({ counterStaffId: 'cs-1', counterStaffName: 'Lê Minh' });
    const claim = { ticketId: 't-1', counterStaffId: 'cs-1' };

    expect(isCallingTicketClaimed(ticket, claim)).toBe(true);
    expect(isCallingTicketClaimed(ticket, { ...claim, ticketId: 't-2' })).toBe(false);
    expect(isCallingTicketClaimed(ticket, { ...claim, counterStaffId: 'cs-2' })).toBe(false);
    expect(isCallingTicketClaimed(makeTicket({ counterStaffId: null }), claim)).toBe(false);
    expect(isCallingTicketClaimed(ticket, null)).toBe(false);
  });

  it('pins the claimed CALLING card at the top without reordering the rest', () => {
    const first = makeTicket({
      id: 't-1',
      ticketCode: 'A-001',
      status: 'CALLING',
      counterStaffId: 'cs-1',
    });
    const second = makeTicket({
      id: 't-2',
      ticketCode: 'A-002',
      status: 'CALLING',
      counterStaffId: 'cs-2',
    });
    const third = makeTicket({
      id: 't-3',
      ticketCode: 'A-003',
      status: 'CALLING',
      counterStaffId: 'cs-3',
    });
    const waiting = makeTicket({ id: 't-4', status: 'WAITING' });

    expect(
      getCallingColumnTickets([first, second, third, waiting], {
        ticketId: 't-3',
        counterStaffId: 'cs-3',
      }).map((ticket) => ticket.id)
    ).toEqual(['t-3', 't-1', 't-2']);

    expect(getCallingColumnTickets([first, second], null).map((ticket) => ticket.id)).toEqual([
      't-1',
      't-2',
    ]);

    expect(
      getCallingColumnTickets([first, second], { ticketId: 't-1', counterStaffId: 'cs-1' }).map(
        (ticket) => ticket.id
      )
    ).toEqual(['t-1', 't-2']);
  });

  it('filters board arrays by their expected status so stale cards are removed', () => {
    const waiting = makeTicket({ id: 't-1', status: 'WAITING' });
    const stale = makeTicket({ id: 't-2', status: 'SERVING' });

    expect(getStatusColumnTickets([waiting, stale], 'WAITING').map((ticket) => ticket.id)).toEqual([
      't-1',
    ]);
    expect(getStatusColumnTickets([stale], 'SERVING').map((ticket) => ticket.id)).toEqual(['t-2']);
  });

  it('disables waiting cards only when backend supplies callEligible=false', () => {
    expect(isWaitingTicketLocked(makeTicket({ callEligible: false }))).toBe(true);
    expect(isWaitingTicketLocked(makeTicket({ callEligible: true }))).toBe(false);
    expect(isWaitingTicketLocked(makeTicket({ callEligible: null }))).toBe(false);
  });

  it('computes the CALLING card diff note against the desk input', () => {
    const ticket = makeTicket({ status: 'CALLING', counterLabel: 'Quầy 02' });

    expect(getCallLabelDiffNote(ticket, '  Quầy 02  ')).toBeNull();
    expect(getCallLabelDiffNote(ticket, 'Phòng 201')).toBe(
      'Gọi lại sẽ cập nhật quầy phục vụ thành: Phòng 201.'
    );
    expect(getCallLabelDiffNote(ticket, '   ')).toBe(
      'Nhập quầy phục vụ rồi bấm Gọi lại để cập nhật.'
    );
    expect(getCallLabelDiffNote(makeTicket({ counterLabel: null }), '')).toBeNull();
  });

  it('finds the latest ticket state from board columns and full ticket payloads', () => {
    const calling = makeTicket({ id: 't-1', status: 'CALLING' });
    const completed = makeTicket({ id: 't-2', status: 'COMPLETED', autoCompleted: true });
    const snapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        callingTickets: [calling],
        completedTickets: [completed],
      },
      tickets: [
        {
          id: 't-1',
          ticketCode: 'A-001',
          status: 'CALLING',
          version: 2,
          recallCount: 0,
          autoCompleted: false,
          serviceId: 'svc-1',
          counterStaffId: 'cs-1',
          counterLabel: 'Quầy 02',
        } as CounterSnapshot['tickets'][number],
        {
          id: 't-2',
          ticketCode: 'A-002',
          status: 'COMPLETED',
          version: 3,
          recallCount: 0,
          autoCompleted: true,
          serviceId: 'svc-1',
          counterStaffId: 'cs-1',
          counterLabel: 'Quầy 02',
        } as CounterSnapshot['tickets'][number],
      ],
    });

    expect(findSnapshotTicketState(snapshot, 't-1')).toEqual({
      status: 'CALLING',
      autoCompleted: false,
    });
    expect(findSnapshotTicketState(snapshot, 't-2')).toEqual({
      status: 'COMPLETED',
      autoCompleted: true,
    });

    const ticketOnly = makeSnapshot({
      tickets: [
        {
          id: 't-3',
          ticketCode: 'A-003',
          status: 'NO_SHOW',
          version: 4,
          recallCount: 3,
          autoCompleted: false,
          serviceId: 'svc-1',
          counterStaffId: 'cs-1',
          counterLabel: 'Quầy 02',
        } as CounterSnapshot['tickets'][number],
      ],
    });
    expect(findSnapshotTicketState(ticketOnly, 't-3')).toEqual({
      status: 'NO_SHOW',
      autoCompleted: false,
    });
    expect(findSnapshotTicketState(ticketOnly, 'missing')).toEqual({
      status: null,
      autoCompleted: false,
    });

    const boardOnly = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        servingTickets: [makeTicket({ id: 't-4', status: 'SERVING', autoCompleted: true })],
      },
    });
    expect(findSnapshotTicketState(boardOnly, 't-4')).toEqual({
      status: 'SERVING',
      autoCompleted: true,
    });
  });

  it('builds explanatory stale-card toasts for every departure state', () => {
    expect(resolveStaleTicketToast('A-001', { status: null, autoCompleted: false })).toBe(
      'Phiếu A-001 không còn trong hàng đợi hiện tại.'
    );
    expect(resolveStaleTicketToast('A-001', { status: 'COMPLETED', autoCompleted: false })).toBe(
      'Phiếu A-001 đã được hoàn thành bởi thao tác khác.'
    );
    expect(resolveStaleTicketToast('A-001', { status: 'COMPLETED', autoCompleted: true })).toBe(
      'Nền tảng đã tự động hoàn thành phiếu thứ tự A-001 (vượt 150% định mức).'
    );
    expect(resolveStaleTicketToast('A-001', { status: 'NO_SHOW', autoCompleted: false })).toBe(
      'Phiếu A-001 đã được đánh dấu vắng mặt bởi thao tác khác.'
    );
    expect(resolveStaleTicketToast('A-001', { status: 'SERVING', autoCompleted: false })).toBe(
      'Phiếu A-001 đã được tiếp nhận phục vụ bởi thao tác khác.'
    );
    expect(resolveStaleTicketToast('A-001', { status: 'CALLING', autoCompleted: false })).toBe(
      'Phiếu A-001 đang được gọi bởi thao tác khác.'
    );
    expect(resolveStaleTicketToast('A-001', { status: 'WAITING', autoCompleted: false })).toBe(
      'Phiếu A-001 đã trở lại hàng chờ.'
    );
    expect(resolveAutoCompletedToast('A-001')).toBe(
      'Nền tảng đã tự động hoàn thành phiếu thứ tự A-001 (vượt 150% định mức).'
    );
  });

  it('extracts structured API error info and sanitizes Vietnamese messages', () => {
    expect(readCounterErrorInfo(null)).toBeNull();
    expect(readCounterErrorInfo(new Error('plain'))).toBeNull();
    expect(
      readCounterErrorInfo({ errorCode: 'QUEUE_012', status: 409, message: 'Xung đột' })
    ).toEqual({
      status: 409,
      errorCode: 'QUEUE_012',
      message: 'Xung đột',
    });
    expect(readCounterErrorInfo({ errorCode: 'COUNTER_007' })).toEqual({
      status: undefined,
      errorCode: 'COUNTER_007',
      message: undefined,
    });
    expect(readCounterErrorInfo({ status: 409 })).toEqual({
      status: 409,
      errorCode: undefined,
      message: undefined,
    });

    expect(
      readCounterErrorInfo({
        status: 400,
        errorCode: 'SYS_002',
        message: 'Dữ liệu không hợp lệ',
        fieldErrors: { counterLabel: 'Sai nhãn', ignored: 5 },
      })
    ).toEqual({
      status: 400,
      errorCode: 'SYS_002',
      message: 'Dữ liệu không hợp lệ',
      fieldErrors: { counterLabel: 'Sai nhãn' },
    });
    expect(readCounterErrorInfo({ status: 400, errorCode: 'SYS_002', fieldErrors: [] })).toEqual({
      status: 400,
      errorCode: 'SYS_002',
      message: undefined,
    });

    expect(
      resolveCounterErrorMessage(
        { status: 409, errorCode: 'QUEUE_010', message: 'Chuyên viên bận (QUEUE_010)' },
        TRANSITION_ERROR_FALLBACK
      )
    ).toBe('Điểm phục vụ bận ()');
    expect(resolveCounterErrorMessage(new Error('  '), CALL_NEXT_ERROR_FALLBACK)).toBe(
      CALL_NEXT_ERROR_FALLBACK
    );
    expect(resolveCounterErrorMessage({ status: 500, message: '   ' }, COUNTER_BUSY_MESSAGE)).toBe(
      COUNTER_BUSY_MESSAGE
    );
    expect(MISSING_CALL_LABEL_MESSAGE).toBe('Nhập quầy phục vụ trước khi gọi số');
    expect(normalizeCounterCallLabel(' Quầy 02 ')).toBe('Quầy 02');
  });
});
