import {
  TICKET_LEDGER_MAX_ENTRIES,
  TICKET_LEDGER_STORAGE_KEY,
  readTicketLedger,
  recordTicketLedgerEntry,
} from './ticket-ledger';

describe('ticket-ledger (nt.tickets.v1)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('partitions entries strictly by tenantCode and workDate', () => {
    recordTicketLedgerEntry({
      ticketCode: 'A-001',
      tenantCode: 'clinic-a',
      workDate: '2026-12-17',
      serviceName: 'Khám tổng quát',
      customerType: 'WALK_IN',
      recordedAt: '2026-12-17T08:00:00Z',
    });

    recordTicketLedgerEntry({
      ticketCode: 'B-001',
      tenantCode: 'clinic-b',
      workDate: '2026-12-17',
      serviceName: 'Xét nghiệm',
      customerType: 'APPOINTMENT',
      recordedAt: '2026-12-17T08:05:00Z',
    });

    expect(
      readTicketLedger('clinic-a', { todayWorkDate: '2026-12-17' }).map((e) => e.ticketCode)
    ).toEqual(['A-001']);
    expect(
      readTicketLedger('clinic-b', { todayWorkDate: '2026-12-17' }).map((e) => e.ticketCode)
    ).toEqual(['B-001']);
    expect(readTicketLedger('clinic-a', { todayWorkDate: '2026-12-18' })).toEqual([]);
  });

  it('caps same-day entries at 10 per tenant and prunes prior-day partitions for the same tenant', () => {
    recordTicketLedgerEntry({
      ticketCode: 'OLD-001',
      tenantCode: 'clinic-a',
      workDate: '2026-12-16',
      serviceName: 'Khám cũ',
      customerType: 'WALK_IN',
      recordedAt: '2026-12-16T08:00:00Z',
    });

    for (let i = 1; i <= 12; i += 1) {
      recordTicketLedgerEntry({
        ticketCode: `A-${String(i).padStart(3, '0')}`,
        tenantCode: 'clinic-a',
        workDate: '2026-12-17',
        serviceName: 'Khám tổng quát',
        customerType: 'WALK_IN',
        recordedAt: `2026-12-17T08:${String(i).padStart(2, '0')}:00Z`,
      });
    }

    const entries = readTicketLedger('clinic-a', { todayWorkDate: '2026-12-17' });
    expect(entries).toHaveLength(TICKET_LEDGER_MAX_ENTRIES);
    expect(entries[0]?.ticketCode).toBe('A-012');
    expect(entries[9]?.ticketCode).toBe('A-003');

    const raw = window.localStorage.getItem(TICKET_LEDGER_STORAGE_KEY) ?? '';
    expect(raw).not.toContain('OLD-001');
  });

  it('handles corrupt JSON, quota failures, and unavailable localStorage safely', () => {
    window.localStorage.setItem(TICKET_LEDGER_STORAGE_KEY, '{corrupt json');
    expect(readTicketLedger('clinic-a', { todayWorkDate: '2026-12-17' })).toEqual([]);

    const getItemSpy = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    const setItemSpy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });

    expect(readTicketLedger('clinic-a', { todayWorkDate: '2026-12-17' })).toEqual([]);
    expect(() =>
      recordTicketLedgerEntry({
        ticketCode: 'A-001',
        tenantCode: 'clinic-a',
        workDate: '2026-12-17',
        serviceName: 'Khám tổng quát',
        customerType: 'WALK_IN',
        recordedAt: '2026-12-17T08:00:00Z',
      })
    ).not.toThrow();

    getItemSpy.mockRestore();
    setItemSpy.mockRestore();

    jest.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    expect(readTicketLedger('clinic-a', { todayWorkDate: '2026-12-17' })).toEqual([]);
    expect(() =>
      recordTicketLedgerEntry({
        ticketCode: 'A-001',
        tenantCode: 'clinic-a',
        workDate: '2026-12-17',
        serviceName: 'Khám tổng quát',
        customerType: 'WALK_IN',
        recordedAt: '2026-12-17T08:00:00Z',
      })
    ).not.toThrow();
  });
});
