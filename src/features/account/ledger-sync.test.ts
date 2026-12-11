import {
  AppointmentApiError,
  fetchAppointmentConfirmation,
} from '@/features/appointments/appointment-api';
import type { AppointmentConfirmationData } from '@/features/appointments/appointment.schema';
import type { CustomerLedgerEntry } from '@/lib/ledger/customer-ledger';

import { mapWithConcurrency, syncLedgerEntry } from './ledger-sync';

jest.mock('@/features/appointments/appointment-api', () => {
  const actual = jest.requireActual('@/features/appointments/appointment-api');
  return {
    ...actual,
    fetchAppointmentConfirmation: jest.fn(),
  };
});

const mockFetchConfirmation = jest.mocked(fetchAppointmentConfirmation);

const ledgerEntry: CustomerLedgerEntry = {
  appointmentCode: 'APT-20261211-0001',
  tenantCode: 'pk-alpha',
  serviceName: 'Khám tổng quát',
  workDate: '2026-12-12',
  slotStart: '08:00',
  slotEnd: '08:30',
  createdAt: '2026-12-01T10:00:00.000Z',
  bookedFor: 'self',
};

const confirmationData: AppointmentConfirmationData = {
  appointment: {
    appointmentCode: 'APT-20261211-0001',
    status: 'CONFIRMED',
    tenantName: 'Phòng khám Alpha',
    serviceId: 'svc-1',
    serviceName: 'Khám tổng quát',
    workDate: '2026-12-12',
    slotStart: '08:00',
    slotEnd: '08:30',
    customerPhoneMasked: '**** 5678',
    hasCustomerEmail: true,
    canModify: true,
    checkInWindow: { opensAt: '07:45', closesAt: '08:10' },
  },
  qrReveal: { immediate: true },
};

describe('mapWithConcurrency', () => {
  it('never runs more workers than the limit and preserves input order', async () => {
    let active = 0;
    let maxActive = 0;

    const results = await mapWithConcurrency([1, 2, 3, 4, 5, 6, 7], 3, async (item) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, item % 2 === 0 ? 0 : 1));
      active -= 1;
      return item * 2;
    });

    expect(maxActive).toBe(3);
    expect(results).toEqual([2, 4, 6, 8, 10, 12, 14]);
  });

  it('clamps a non-positive limit to one worker', async () => {
    let active = 0;
    let maxActive = 0;

    await mapWithConcurrency([1, 2, 3], 0, async (item) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 0));
      active -= 1;
      return item;
    });

    expect(maxActive).toBe(1);
  });

  it('returns an empty result without invoking the worker', async () => {
    const worker = jest.fn();
    await expect(mapWithConcurrency([], 3, worker)).resolves.toEqual([]);
    expect(worker).not.toHaveBeenCalled();
  });
});

describe('syncLedgerEntry', () => {
  beforeEach(() => {
    mockFetchConfirmation.mockReset();
  });

  it('maps a resolved confirmation to a live state', async () => {
    mockFetchConfirmation.mockResolvedValue(confirmationData);

    await expect(syncLedgerEntry('pk-alpha', ledgerEntry)).resolves.toEqual({
      status: 'live',
      appointment: confirmationData.appointment,
    });
    expect(mockFetchConfirmation).toHaveBeenCalledWith({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0001',
    });
  });

  it('maps a failed confirmation to a neutral stale state', async () => {
    mockFetchConfirmation.mockRejectedValue(
      new AppointmentApiError({
        status: 503,
        errorCode: 'SYS_001',
        message: 'Không thể kết nối đến hệ thống tra cứu lịch hẹn. Vui lòng thử lại sau.',
      })
    );

    const state = await syncLedgerEntry('pk-alpha', ledgerEntry);

    expect(state.status).toBe('stale');
    if (state.status === 'stale') {
      expect(state.message).toBe(
        'Không thể kết nối đến hệ thống tra cứu lịch hẹn. Vui lòng thử lại sau.'
      );
    }
  });
});
