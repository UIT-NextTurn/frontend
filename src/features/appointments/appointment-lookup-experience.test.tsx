import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { inspectCustomerSession } from '@/features/customer-auth/customer-otp-client';
import { readLedgerEntries } from '@/lib/ledger/customer-ledger';

import { lookupAppointment } from './appointment-api';
import { AppointmentLookupExperience } from './appointment-lookup-experience';
import type { AppointmentConfirmationData } from './appointment.schema';

const mockPush = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('./appointment-api', () => {
  const actual = jest.requireActual('./appointment-api');
  return {
    ...actual,
    lookupAppointment: jest.fn(),
  };
});

jest.mock('@/features/customer-auth/customer-otp-client', () => {
  const actual = jest.requireActual('@/features/customer-auth/customer-otp-client');
  return {
    ...actual,
    inspectCustomerSession: jest.fn(),
  };
});

const mockLookup = jest.mocked(lookupAppointment);
const mockInspectSession = jest.mocked(inspectCustomerSession);

const confirmationData: AppointmentConfirmationData = {
  appointment: {
    appointmentCode: 'APT-20261211-0007',
    status: 'CONFIRMED',
    tenantName: 'Phòng khám Alpha',
    serviceId: 'svc-1',
    serviceName: 'Khám tổng quát',
    workDate: '2026-01-12',
    slotStart: '08:15',
    slotEnd: '08:45',
    customerPhoneMasked: '**** 5678',
    hasCustomerEmail: true,
    canModify: true,
    checkInWindow: { opensAt: '08:00', closesAt: '08:25' },
  },
  qrReveal: { immediate: true },
};

describe('AppointmentLookupExperience', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockLookup.mockReset();
    mockPush.mockReset();
    mockInspectSession.mockReset();
    mockInspectSession.mockResolvedValue({
      status: 'unauthenticated',
      tenantCode: 'pk-alpha',
      session: null,
    });
  });

  it('navigates to the confirmation route after a successful lookup and syncs to ledger when authenticated', async () => {
    const user = userEvent.setup();
    mockLookup.mockResolvedValue(confirmationData);
    mockInspectSession.mockResolvedValue({
      status: 'authenticated',
      tenantCode: 'pk-alpha',
      session: {
        tenantCode: 'pk-alpha',
        ledgerScope: 'scope-lookup',
        verifiedEmail: 'guest@example.vn',
        claimedPhone: '0912345678',
        source: 'otp',
        issuedAt: '2026-12-01T10:00:00.000Z',
        expiresAt: '2099-01-15T10:00:00.000Z',
      },
    });

    render(<AppointmentLookupExperience tenantSlug="pk-alpha" />);

    expect(screen.getByRole('heading', { level: 1, name: 'Tra cứu lịch hẹn' })).toBeInTheDocument();

    await user.type(screen.getByLabelText('Mã lịch hẹn'), 'APT-20261211-0007');
    await user.type(screen.getByLabelText('Số điện thoại'), '0912345678');
    await user.click(screen.getByRole('button', { name: 'Tra cứu lịch hẹn' }));

    expect(mockPush).toHaveBeenCalledWith('/pk-alpha/appointments/APT-20261211-0007');
    await waitFor(() => {
      expect(readLedgerEntries('scope-lookup')).toHaveLength(1);
    });
  });

  it('keeps Widget mode free of web-only navigation', () => {
    render(<AppointmentLookupExperience tenantSlug="pk-alpha" presentation="widget" />);

    expect(screen.queryByRole('link', { name: 'Quay lại đặt lịch hẹn' })).not.toBeInTheDocument();
  });
});
