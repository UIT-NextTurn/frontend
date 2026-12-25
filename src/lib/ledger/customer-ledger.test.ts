import type { AppointmentPublic } from '@/features/appointments/appointment.schema';
import { inspectCustomerSession } from '@/features/customer-auth/customer-otp-client';

import {
  CUSTOMER_LEDGER_MAX_AGE_DAYS,
  CUSTOMER_LEDGER_MAX_ENTRIES,
  CUSTOMER_LEDGER_STORAGE_KEY,
  clearAllCustomerLedger,
  clearLedgerScope,
  readLedgerEntries,
  recordLedgerEntry,
  removeLedgerEntry,
  syncVerifiedAppointmentToLedger,
  type CustomerLedgerEntry,
} from './customer-ledger';

jest.mock('@/features/customer-auth/customer-otp-client', () => {
  const actual = jest.requireActual('@/features/customer-auth/customer-otp-client');
  return {
    ...actual,
    inspectCustomerSession: jest.fn(),
  };
});

const mockInspectCustomerSession = jest.mocked(inspectCustomerSession);

function makeEntry(overrides: Partial<CustomerLedgerEntry> = {}): CustomerLedgerEntry {
  return {
    appointmentCode: 'APT-20261211-0001',
    tenantCode: 'pk-alpha',
    serviceName: 'Khám tổng quát',
    workDate: '2026-12-12',
    slotStart: '09:00:00',
    slotEnd: '09:30:00',
    createdAt: '2026-12-11T10:00:00.000Z',
    bookedFor: 'self',
    ...overrides,
  };
}

describe('customer-ledger (nt.ledger.v1)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockInspectCustomerSession.mockReset();
  });

  afterEach(() => {
    window.localStorage.clear();
    jest.restoreAllMocks();
  });

  it('stores entries under nt.ledger.v1 partitioned by ledgerScope with strictly 8 allowed fields', () => {
    const now = new Date('2026-12-11T12:00:00.000Z');
    const dirtyEntry = {
      ...makeEntry(),
      appointmentId: 'secret-uuid-123',
      id: 'secret-uuid-123',
      qrToken: 'qr-secret-token',
      customerPhone: '0912345678',
      customerEmail: 'secret@example.vn',
    } as CustomerLedgerEntry;

    recordLedgerEntry('scope-alpha', dirtyEntry, { now });
    recordLedgerEntry(
      'scope-beta',
      makeEntry({
        appointmentCode: 'APT-20261211-0002',
        tenantCode: 'pk-beta',
      }),
      { now }
    );

    const alphaEntries = readLedgerEntries('scope-alpha', { now });
    const betaEntries = readLedgerEntries('scope-beta', { now });

    expect(alphaEntries).toHaveLength(1);
    expect(betaEntries).toHaveLength(1);
    expect(Object.keys(alphaEntries[0]).sort()).toEqual([
      'appointmentCode',
      'bookedFor',
      'createdAt',
      'serviceName',
      'slotEnd',
      'slotStart',
      'tenantCode',
      'workDate',
    ]);

    const rawStored = window.localStorage.getItem(CUSTOMER_LEDGER_STORAGE_KEY);
    expect(rawStored).toBeTruthy();
    expect(rawStored).not.toContain('secret-uuid-123');
    expect(rawStored).not.toContain('qr-secret-token');
    expect(rawStored).not.toContain('0912345678');
    expect(rawStored).not.toContain('secret@example.vn');
  });

  it('caps each ledgerScope partition at 20 entries keeping the newest createdAt entries', () => {
    const now = new Date('2026-12-20T12:00:00.000Z');

    for (let index = 1; index <= 25; index += 1) {
      const day = String(index).padStart(2, '0');
      recordLedgerEntry(
        'scope-cap',
        makeEntry({
          appointmentCode: `APT-202612-${day}`,
          createdAt: `2026-12-${day}T08:00:00.000Z`,
        }),
        { now }
      );
    }

    const entries = readLedgerEntries('scope-cap', { now });
    expect(CUSTOMER_LEDGER_MAX_ENTRIES).toBe(20);
    expect(entries).toHaveLength(20);
    expect(entries[0]?.appointmentCode).toBe('APT-202612-25');
    expect(entries[19]?.appointmentCode).toBe('APT-202612-06');
  });

  it('prunes entries older than 90 days relative to now', () => {
    const now = new Date('2026-12-11T12:00:00.000Z');
    const expiredDate = new Date(
      now.getTime() - (CUSTOMER_LEDGER_MAX_AGE_DAYS + 1) * 24 * 60 * 60 * 1000
    ).toISOString();
    const recentDate = new Date(
      now.getTime() - (CUSTOMER_LEDGER_MAX_AGE_DAYS - 1) * 24 * 60 * 60 * 1000
    ).toISOString();

    recordLedgerEntry(
      'scope-ttl',
      makeEntry({ appointmentCode: 'APT-OLD', createdAt: expiredDate }),
      { now }
    );
    recordLedgerEntry(
      'scope-ttl',
      makeEntry({ appointmentCode: 'APT-RECENT', createdAt: recentDate }),
      { now }
    );

    const entries = readLedgerEntries('scope-ttl', { now });
    expect(entries.map((entry) => entry.appointmentCode)).toEqual(['APT-RECENT']);
  });

  it('deduplicates entries by tenantCode and appointmentCode', () => {
    const now = new Date('2026-12-11T12:00:00.000Z');

    recordLedgerEntry(
      'scope-dedup',
      makeEntry({
        appointmentCode: 'APT-20261211-0001',
        slotStart: '09:00:00',
        createdAt: '2026-12-11T08:00:00.000Z',
      }),
      { now }
    );
    recordLedgerEntry(
      'scope-dedup',
      makeEntry({
        appointmentCode: 'APT-20261211-0001',
        slotStart: '10:00:00',
        createdAt: '2026-12-11T09:00:00.000Z',
      }),
      { now }
    );

    const entries = readLedgerEntries('scope-dedup', { now });
    expect(entries).toHaveLength(1);
    expect(entries[0]?.slotStart).toBe('10:00:00');
  });

  it('supports removing a single entry, clearing one scope, clearing all scopes, and handling corrupt JSON', () => {
    const now = new Date('2026-12-11T12:00:00.000Z');
    recordLedgerEntry('scope-a', makeEntry({ appointmentCode: 'APT-A1' }), { now });
    recordLedgerEntry('scope-a', makeEntry({ appointmentCode: 'APT-A2' }), { now });
    recordLedgerEntry('scope-b', makeEntry({ appointmentCode: 'APT-B1' }), { now });

    removeLedgerEntry('scope-a', 'APT-A1');
    expect(readLedgerEntries('scope-a', { now }).map((e) => e.appointmentCode)).toEqual(['APT-A2']);

    clearLedgerScope('scope-a');
    expect(readLedgerEntries('scope-a', { now })).toEqual([]);
    expect(readLedgerEntries('scope-b', { now })).toHaveLength(1);

    clearAllCustomerLedger();
    expect(window.localStorage.getItem(CUSTOMER_LEDGER_STORAGE_KEY)).toBeNull();

    window.localStorage.setItem(CUSTOMER_LEDGER_STORAGE_KEY, '{corrupt json');
    expect(readLedgerEntries('scope-b', { now })).toEqual([]);
  });

  it('returns empty safely when ledgerScope is blank or storage throws', () => {
    expect(readLedgerEntries('')).toEqual([]);
    expect(recordLedgerEntry('', makeEntry())).toEqual([]);

    const throwingStorage: Storage = {
      length: 0,
      clear: () => {},
      getItem: () => {
        throw new Error('blocked');
      },
      key: () => null,
      removeItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota exceeded');
      },
    };

    expect(readLedgerEntries('scope-a', { storage: throwingStorage })).toEqual([]);
    expect(recordLedgerEntry('scope-a', makeEntry(), { storage: throwingStorage })).toEqual([]);
    expect(() => clearLedgerScope('scope-a', { storage: throwingStorage })).not.toThrow();
    expect(() => clearAllCustomerLedger({ storage: throwingStorage })).not.toThrow();
  });

  describe('syncVerifiedAppointmentToLedger', () => {
    function makeAppointment(overrides: Partial<AppointmentPublic> = {}): AppointmentPublic {
      return {
        appointmentCode: 'APT-20261211-0007',
        status: 'CONFIRMED',
        tenantName: 'Phòng khám Alpha',
        serviceId: 'svc-1',
        serviceName: 'Khám tổng quát',
        workDate: '2026-12-15',
        slotStart: '09:00',
        slotEnd: '09:30',
        customerPhoneMasked: '**** 5678',
        hasCustomerEmail: true,
        canModify: true,
        checkInWindow: { opensAt: '08:45', closesAt: '09:10' },
        ...overrides,
      };
    }

    it('records a verified Appointment for an authenticated Customer and defaults createdAt and bookedFor', async () => {
      const now = new Date('2026-12-11T12:00:00.000Z');
      mockInspectCustomerSession.mockResolvedValue({
        status: 'authenticated',
        tenantCode: 'pk-alpha',
        session: {
          tenantCode: 'pk-alpha',
          ledgerScope: 'scope-alpha',
          verifiedEmail: 'guest@example.vn',
          claimedPhone: '0912345678',
          source: 'otp',
          issuedAt: '2026-12-11T10:00:00.000Z',
          expiresAt: '2099-01-15T10:00:00.000Z',
        },
      });

      const result = await syncVerifiedAppointmentToLedger('pk-alpha', makeAppointment(), { now });

      expect(result).toHaveLength(1);
      expect(readLedgerEntries('scope-alpha', { now })).toEqual([
        {
          appointmentCode: 'APT-20261211-0007',
          tenantCode: 'pk-alpha',
          serviceName: 'Khám tổng quát',
          workDate: '2026-12-15',
          slotStart: '09:00',
          slotEnd: '09:30',
          createdAt: now.toISOString(),
          bookedFor: 'self',
        },
      ]);
    });

    it('preserves existing createdAt and bookedFor when updating an already recorded Appointment', async () => {
      const now = new Date('2026-12-12T12:00:00.000Z');
      recordLedgerEntry(
        'scope-alpha',
        makeEntry({
          appointmentCode: 'APT-20261211-0007',
          workDate: '2026-12-15',
          slotStart: '09:00',
          slotEnd: '09:30',
          createdAt: '2026-12-10T08:00:00.000Z',
          bookedFor: 'other',
        }),
        { now }
      );
      mockInspectCustomerSession.mockResolvedValue({
        status: 'authenticated',
        tenantCode: 'pk-alpha',
        session: {
          tenantCode: 'pk-alpha',
          ledgerScope: 'scope-alpha',
          verifiedEmail: 'guest@example.vn',
          source: 'otp',
          issuedAt: '2026-12-11T10:00:00.000Z',
          expiresAt: '2099-01-15T10:00:00.000Z',
        },
      });

      await syncVerifiedAppointmentToLedger(
        'pk-alpha',
        makeAppointment({
          workDate: '2026-12-18',
          slotStart: '14:00',
          slotEnd: '14:30',
        }),
        { now }
      );

      expect(readLedgerEntries('scope-alpha', { now })).toEqual([
        {
          appointmentCode: 'APT-20261211-0007',
          tenantCode: 'pk-alpha',
          serviceName: 'Khám tổng quát',
          workDate: '2026-12-18',
          slotStart: '14:00',
          slotEnd: '14:30',
          createdAt: '2026-12-10T08:00:00.000Z',
          bookedFor: 'other',
        },
      ]);
    });

    it('skips writing when session is unauthenticated, expired, fails, or has a claimedPhone mismatch', async () => {
      const now = new Date('2026-12-11T12:00:00.000Z');

      mockInspectCustomerSession.mockResolvedValueOnce({
        status: 'unauthenticated',
        tenantCode: 'pk-alpha',
        session: null,
      });
      expect(
        await syncVerifiedAppointmentToLedger('pk-alpha', makeAppointment(), { now })
      ).toBeNull();

      mockInspectCustomerSession.mockResolvedValueOnce({
        status: 'expired',
        tenantCode: 'pk-alpha',
        session: null,
      });
      expect(
        await syncVerifiedAppointmentToLedger('pk-alpha', makeAppointment(), { now })
      ).toBeNull();

      mockInspectCustomerSession.mockRejectedValueOnce(new Error('network error'));
      expect(
        await syncVerifiedAppointmentToLedger('pk-alpha', makeAppointment(), { now })
      ).toBeNull();

      mockInspectCustomerSession.mockResolvedValueOnce({
        status: 'authenticated',
        tenantCode: 'pk-alpha',
        session: {
          tenantCode: 'pk-alpha',
          ledgerScope: 'scope-alpha',
          verifiedEmail: 'guest@example.vn',
          claimedPhone: '0909999999',
          source: 'otp',
          issuedAt: '2026-12-11T10:00:00.000Z',
          expiresAt: '2099-01-15T10:00:00.000Z',
        },
      });
      expect(
        await syncVerifiedAppointmentToLedger('pk-alpha', makeAppointment(), { now })
      ).toBeNull();

      expect(window.localStorage.getItem(CUSTOMER_LEDGER_STORAGE_KEY)).toBeNull();
    });
  });
});
