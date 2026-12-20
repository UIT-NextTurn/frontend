import {
  TICKET_LEDGER_MAX_ENTRIES,
  TICKET_LEDGER_STORAGE_KEY,
  readTicketLedger,
  recordTicketLedgerEntry,
} from './ticket-ledger';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('ticket-ledger (nt.tickets.v1)', () => {
  it('partitions entries strictly by tenantCode and workDate', () => {
    const storage = createMemoryStorage();

    recordTicketLedgerEntry(
      {
        ticketCode: 'A-001',
        tenantCode: 'clinic-a',
        workDate: '2026-12-17',
        serviceName: 'Khám tổng quát',
        customerType: 'WALK_IN',
        recordedAt: '2026-12-17T08:00:00Z',
      },
      { storage }
    );

    recordTicketLedgerEntry(
      {
        ticketCode: 'B-001',
        tenantCode: 'clinic-b',
        workDate: '2026-12-17',
        serviceName: 'Xét nghiệm',
        customerType: 'APPOINTMENT',
        recordedAt: '2026-12-17T08:05:00Z',
      },
      { storage }
    );

    expect(
      readTicketLedger('clinic-a', { storage, todayWorkDate: '2026-12-17' }).map(
        (e) => e.ticketCode
      )
    ).toEqual(['A-001']);
    expect(
      readTicketLedger('clinic-b', { storage, todayWorkDate: '2026-12-17' }).map(
        (e) => e.ticketCode
      )
    ).toEqual(['B-001']);
    expect(readTicketLedger('clinic-a', { storage, todayWorkDate: '2026-12-18' })).toEqual([]);
  });

  it('caps same-day entries at 10 per tenant and prunes prior-day partitions for the same tenant', () => {
    const storage = createMemoryStorage();

    recordTicketLedgerEntry(
      {
        ticketCode: 'OLD-001',
        tenantCode: 'clinic-a',
        workDate: '2026-12-16',
        serviceName: 'Khám cũ',
        customerType: 'WALK_IN',
        recordedAt: '2026-12-16T08:00:00Z',
      },
      { storage }
    );

    for (let i = 1; i <= 12; i += 1) {
      recordTicketLedgerEntry(
        {
          ticketCode: `A-${String(i).padStart(3, '0')}`,
          tenantCode: 'clinic-a',
          workDate: '2026-12-17',
          serviceName: 'Khám tổng quát',
          customerType: 'WALK_IN',
          recordedAt: `2026-12-17T08:${String(i).padStart(2, '0')}:00Z`,
        },
        { storage }
      );
    }

    const entries = readTicketLedger('clinic-a', { storage, todayWorkDate: '2026-12-17' });
    expect(entries).toHaveLength(TICKET_LEDGER_MAX_ENTRIES);
    expect(entries[0]?.ticketCode).toBe('A-012');
    expect(entries[9]?.ticketCode).toBe('A-003');

    const raw = storage.getItem(TICKET_LEDGER_STORAGE_KEY) ?? '';
    expect(raw).not.toContain('OLD-001');
  });
});
