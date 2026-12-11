import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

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

const mockLookup = jest.mocked(lookupAppointment);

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
    mockLookup.mockReset();
    mockPush.mockReset();
  });

  it('navigates to the confirmation route after a successful lookup', async () => {
    const user = userEvent.setup();
    mockLookup.mockResolvedValue(confirmationData);

    render(<AppointmentLookupExperience tenantSlug="pk-alpha" />);

    expect(screen.getByRole('heading', { level: 1, name: 'Tra cứu lịch hẹn' })).toBeInTheDocument();

    await user.type(screen.getByLabelText('Mã lịch hẹn'), 'APT-20261211-0007');
    await user.type(screen.getByLabelText('Số điện thoại'), '0912345678');
    await user.click(screen.getByRole('button', { name: 'Tra cứu lịch hẹn' }));

    expect(mockPush).toHaveBeenCalledWith('/pk-alpha/appointments/APT-20261211-0007');
  });

  it('keeps Widget mode free of web-only navigation', () => {
    render(<AppointmentLookupExperience tenantSlug="pk-alpha" presentation="widget" />);

    expect(screen.queryByRole('link', { name: 'Quay lại đặt lịch hẹn' })).not.toBeInTheDocument();
  });
});
