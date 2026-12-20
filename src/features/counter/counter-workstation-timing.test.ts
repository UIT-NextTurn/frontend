import { computeServerClockOffsetMs, resolveServerAdjustedNowMs } from '@/lib/bff/server-clock';

import type { CounterBoardTicket, CounterService, CounterTicket } from './counter-snapshot.schema';
import {
  AUTO_COMPLETE_IMMINENT_LABEL,
  AUTO_COMPLETE_NOTE,
  MULTI_SERVING_COMPLETE_MESSAGE,
  NO_SHOW_GATE_DURATION_MS,
  NO_SHOW_GATE_RECALL_COUNT,
  NO_SHOW_LOCKED_MESSAGE,
  OVERTIME_STATUS_LABEL,
  evaluateServingTimer,
  formatElapsedMmSs,
  isNoShowUnlocked,
  parseCounterTimestampMs,
  resolveTicketStandardDuration,
} from './counter-workstation-timing';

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

function makeFullTicket(overrides: Partial<CounterTicket> = {}): CounterTicket {
  return {
    id: 't-1',
    ticketCode: 'A-001',
    sequenceNumber: 1,
    workDate: '2026-12-20',
    serviceId: 'svc-1',
    serviceCode: 'SVC-0001',
    serviceName: 'Khám tổng quát',
    serviceStandardDuration: 15,
    appointmentId: null,
    appointmentCode: null,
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
    customerType: 'WALK_IN',
    customerName: null,
    customerPhone: null,
    status: 'SERVING',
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

function makeBoardTicket(overrides: Partial<CounterBoardTicket> = {}): CounterBoardTicket {
  return {
    id: 't-1',
    ticketCode: 'A-001',
    sequenceNumber: 1,
    serviceId: 'svc-1',
    serviceCode: 'SVC-0001',
    serviceName: 'Khám tổng quát',
    customerType: 'WALK_IN',
    customerName: null,
    customerPhone: null,
    status: 'CALLING',
    priorityScore: 0,
    waitingMinutes: 0,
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

describe('counter workstation timing', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('exposes the canonical domain messages and thresholds', () => {
    expect(NO_SHOW_GATE_DURATION_MS).toBe(180_000);
    expect(NO_SHOW_GATE_RECALL_COUNT).toBe(3);
    expect(NO_SHOW_LOCKED_MESSAGE).toBe('Chưa đủ điều kiện vắng mặt');
    expect(OVERTIME_STATUS_LABEL).toBe('Quá thời lượng chuẩn');
    expect(AUTO_COMPLETE_IMMINENT_LABEL).toBe('Sắp tự động hoàn thành');
    expect(AUTO_COMPLETE_NOTE).toBe('tối đa 60 giây');
    expect(MULTI_SERVING_COMPLETE_MESSAGE).toBe('Chọn một thẻ đang phục vụ để hoàn thành');
  });

  it('parses all TRK-01 UTC timestamp shapes and rejects invalid values', () => {
    expect(parseCounterTimestampMs('2026-12-20T09:57:00.123456789')).toBe(
      Date.UTC(2026, 11, 20, 9, 57, 0, 123)
    );
    expect(parseCounterTimestampMs('2026-12-20T09:57:00')).toBe(Date.UTC(2026, 11, 20, 9, 57, 0));
    expect(parseCounterTimestampMs('2026-12-20 09:57:00')).toBe(Date.UTC(2026, 11, 20, 9, 57, 0));
    expect(parseCounterTimestampMs('2026-12-20T09:57:00Z')).toBe(Date.UTC(2026, 11, 20, 9, 57, 0));
    expect(parseCounterTimestampMs('  2026-12-20 09:57:00  ')).toBe(
      Date.UTC(2026, 11, 20, 9, 57, 0)
    );
    expect(parseCounterTimestampMs(null)).toBeNull();
    expect(parseCounterTimestampMs(undefined)).toBeNull();
    expect(parseCounterTimestampMs('')).toBeNull();
    expect(parseCounterTimestampMs('not-a-timestamp')).toBeNull();
  });

  it('unlocks no-show at three recalls or three server-clock minutes', () => {
    const calledAtMs = Date.UTC(2026, 11, 20, 9, 57, 0);
    const ticket = makeBoardTicket({ calledAt: '2026-12-20 09:57:00', recallCount: 2 });

    expect(isNoShowUnlocked(ticket, calledAtMs + 180_000 - 1)).toBe(false);
    expect(isNoShowUnlocked(ticket, calledAtMs + 180_000)).toBe(true);
    expect(isNoShowUnlocked(ticket, calledAtMs - 1_000)).toBe(false);
    expect(isNoShowUnlocked(makeBoardTicket({ recallCount: 3, calledAt: null }), 0)).toBe(true);
    expect(isNoShowUnlocked(makeBoardTicket({ recallCount: 4, calledAt: null }), 0)).toBe(true);
    expect(isNoShowUnlocked(makeBoardTicket({ recallCount: null, calledAt: null }), 0)).toBe(false);
    expect(isNoShowUnlocked(makeBoardTicket({ calledAt: null }), 0)).toBe(false);
    expect(isNoShowUnlocked(makeBoardTicket({ calledAt: 'not-a-timestamp' }), 0)).toBe(false);
  });

  it('uses the server-adjusted clock instead of a skewed client clock', () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-20T09:55:00.000Z'));
    const fastOffset = computeServerClockOffsetMs('2026-12-20T10:00:00Z', Date.now());
    expect(fastOffset).toBe(300_000);
    const serverNowMs = resolveServerAdjustedNowMs(fastOffset, Date.now());
    const ticket = makeBoardTicket({ calledAt: '2026-12-20 09:57:00', recallCount: 0 });
    expect(isNoShowUnlocked(ticket, serverNowMs)).toBe(true);
    expect(isNoShowUnlocked(ticket, Date.now())).toBe(false);

    jest.setSystemTime(new Date('2026-12-20T10:05:00.000Z'));
    const behindOffset = computeServerClockOffsetMs('2026-12-20T10:00:00Z', Date.now());
    expect(behindOffset).toBe(-300_000);
    const behindServerNowMs = resolveServerAdjustedNowMs(behindOffset, Date.now());
    const earlyTicket = makeBoardTicket({ calledAt: '2026-12-20 09:58:00', recallCount: 0 });
    expect(isNoShowUnlocked(earlyTicket, behindServerNowMs)).toBe(false);
    expect(isNoShowUnlocked(earlyTicket, Date.now())).toBe(true);
  });

  it('formats elapsed durations as zero-padded mm:ss', () => {
    expect(formatElapsedMmSs(-1_000)).toBe('00:00');
    expect(formatElapsedMmSs(999)).toBe('00:00');
    expect(formatElapsedMmSs(0)).toBe('00:00');
    expect(formatElapsedMmSs(65_000)).toBe('01:05');
    expect(formatElapsedMmSs(3_599_000)).toBe('59:59');
    expect(formatElapsedMmSs(3_600_000)).toBe('60:00');
    expect(formatElapsedMmSs(22.5 * 60_000)).toBe('22:30');
  });

  it('evaluates normal, overtime, and imminent auto-completion timer states', () => {
    const servedAt = '2026-12-20T10:00:00Z';
    const baseInput = {
      servedAt,
      serviceStandardDuration: 15,
      autoCompletionEnabled: true,
    };

    expect(
      evaluateServingTimer({ ...baseInput, serverNowMs: Date.UTC(2026, 11, 20, 10, 14, 59) })
    ).toMatchObject({
      elapsedMs: 899_000,
      elapsedLabel: '14:59',
      tone: 'normal',
      statusLabel: null,
      autoCompleteNote: null,
    });

    expect(
      evaluateServingTimer({ ...baseInput, serverNowMs: Date.UTC(2026, 11, 20, 10, 15, 0) })
    ).toMatchObject({
      elapsedMs: 900_000,
      elapsedLabel: '15:00',
      tone: 'overtime',
      statusLabel: 'Quá thời lượng chuẩn',
      autoCompleteNote: null,
    });

    expect(
      evaluateServingTimer({ ...baseInput, serverNowMs: Date.UTC(2026, 11, 20, 10, 22, 29) })
    ).toMatchObject({ tone: 'overtime', statusLabel: 'Quá thời lượng chuẩn' });

    expect(
      evaluateServingTimer({ ...baseInput, serverNowMs: Date.UTC(2026, 11, 20, 10, 22, 30) })
    ).toMatchObject({
      elapsedMs: 1_350_000,
      elapsedLabel: '22:30',
      tone: 'auto_complete_imminent',
      statusLabel: 'Sắp tự động hoàn thành',
      autoCompleteNote: 'tối đa 60 giây',
    });

    expect(
      evaluateServingTimer({
        ...baseInput,
        autoCompletionEnabled: false,
        serverNowMs: Date.UTC(2026, 11, 20, 10, 22, 30),
      })
    ).toMatchObject({
      tone: 'overtime',
      statusLabel: 'Quá thời lượng chuẩn',
      autoCompleteNote: null,
    });

    expect(
      evaluateServingTimer({ ...baseInput, serverNowMs: Date.UTC(2026, 11, 20, 9, 59, 30) })
    ).toMatchObject({
      elapsedMs: 0,
      elapsedLabel: '00:00',
      tone: 'normal',
    });
  });

  it('returns a placeholder when servedAt or the standard duration is unavailable', () => {
    expect(
      evaluateServingTimer({
        servedAt: null,
        serviceStandardDuration: 15,
        serverNowMs: Date.UTC(2026, 11, 20, 10, 0, 0),
        autoCompletionEnabled: true,
      })
    ).toEqual({
      elapsedMs: null,
      elapsedLabel: '--:--',
      tone: 'normal',
      statusLabel: null,
      autoCompleteNote: null,
    });

    expect(
      evaluateServingTimer({
        servedAt: '2026-12-20 10:00:00',
        serviceStandardDuration: null,
        serverNowMs: Date.UTC(2026, 11, 20, 10, 30, 0),
        autoCompletionEnabled: true,
      })
    ).toMatchObject({
      elapsedMs: 1_800_000,
      elapsedLabel: '30:00',
      tone: 'normal',
      statusLabel: null,
    });

    expect(
      evaluateServingTimer({
        servedAt: '2026-12-20 10:00:00',
        serviceStandardDuration: 0,
        serverNowMs: Date.UTC(2026, 11, 20, 10, 30, 0),
        autoCompletionEnabled: true,
      })
    ).toMatchObject({ tone: 'normal', statusLabel: null });
  });

  it('resolves serviceStandardDuration from the full ticket then the cached Service catalog', () => {
    const boardTicket = makeBoardTicket({ id: 't-serve-1', serviceId: 'svc-1' });
    expect(
      resolveTicketStandardDuration(
        boardTicket,
        [makeFullTicket({ id: 't-serve-1', serviceStandardDuration: 20 })],
        [makeService({ standardDuration: 15 })]
      )
    ).toBe(20);

    expect(
      resolveTicketStandardDuration(
        boardTicket,
        [makeFullTicket({ id: 't-serve-1', serviceStandardDuration: null })],
        [makeService({ standardDuration: 15 })]
      )
    ).toBe(15);

    expect(
      resolveTicketStandardDuration(
        boardTicket,
        [makeFullTicket({ id: 't-serve-1', serviceStandardDuration: 0 })],
        [makeService({ standardDuration: 30 })]
      )
    ).toBe(30);

    expect(
      resolveTicketStandardDuration(
        boardTicket,
        [],
        [makeService({ id: 'svc-other', standardDuration: 15 })]
      )
    ).toBeNull();

    expect(
      resolveTicketStandardDuration(boardTicket, [], [makeService({ standardDuration: null })])
    ).toBeNull();

    expect(
      resolveTicketStandardDuration(boardTicket, [], [makeService({ standardDuration: 0 })])
    ).toBeNull();
  });
});
