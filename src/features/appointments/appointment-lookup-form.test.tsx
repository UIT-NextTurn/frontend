import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { LiveAnnouncerProvider } from '@/components/ui/live-announcer';

import { AppointmentApiError, lookupAppointment } from './appointment-api';
import { AppointmentLookupForm } from './appointment-lookup-form';
import type { AppointmentConfirmationData } from './appointment.schema';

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

describe('AppointmentLookupForm', () => {
  beforeEach(() => {
    mockLookup.mockReset();
  });

  it('submits normalized code and phone and hands the resolution to the caller', async () => {
    const user = userEvent.setup();
    const onResolved = jest.fn();
    mockLookup.mockResolvedValue(confirmationData);

    render(<AppointmentLookupForm tenantSlug="pk-alpha" onResolved={onResolved} />);

    await user.type(screen.getByLabelText('Mã lịch hẹn'), 'apt-20261211-0007');
    await user.type(screen.getByLabelText('Số điện thoại'), '0912 345 678');
    await user.click(screen.getByRole('button', { name: 'Tra cứu lịch hẹn' }));

    expect(mockLookup).toHaveBeenCalledWith({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      customerPhone: '0912345678',
    });
    expect(onResolved).toHaveBeenCalledWith(confirmationData);
  });

  it('validates both fields locally before calling the BFF', async () => {
    const user = userEvent.setup();
    const onResolved = jest.fn();
    render(<AppointmentLookupForm tenantSlug="pk-alpha" onResolved={onResolved} />);

    await user.click(screen.getByRole('button', { name: 'Tra cứu lịch hẹn' }));

    expect(screen.getByText('Mã lịch hẹn không đúng định dạng.')).toBeInTheDocument();
    expect(screen.getByText('Số điện thoại phải gồm đúng 10 chữ số.')).toBeInTheDocument();
    expect(mockLookup).not.toHaveBeenCalled();
    expect(onResolved).not.toHaveBeenCalled();
  });

  it('renders the generic 404 and dynamic 429 states without internal codes', async () => {
    const user = userEvent.setup();
    mockLookup.mockRejectedValueOnce(
      new AppointmentApiError({
        status: 404,
        errorCode: 'SYS_001',
        message:
          'Không tìm thấy lịch hẹn phù hợp. Vui lòng kiểm tra lại mã lịch hẹn và số điện thoại.',
      })
    );

    render(<AppointmentLookupForm tenantSlug="pk-alpha" onResolved={jest.fn()} />);

    await user.type(screen.getByLabelText('Mã lịch hẹn'), 'APT-20261211-0007');
    await user.type(screen.getByLabelText('Số điện thoại'), '0912345678');
    await user.click(screen.getByRole('button', { name: 'Tra cứu lịch hẹn' }));

    const notFound = await screen.findByRole('alert');
    expect(notFound).toHaveTextContent(
      'Không tìm thấy lịch hẹn phù hợp. Vui lòng kiểm tra lại mã lịch hẹn và số điện thoại.'
    );
    expect(notFound.textContent).not.toMatch(/SYS_\d{3}/);

    mockLookup.mockRejectedValueOnce(
      new AppointmentApiError({
        status: 429,
        errorCode: 'SYS_001',
        message: 'Bạn đã thực hiện quá nhiều yêu cầu. Vui lòng thử lại sau 42 giây.',
        retryAfterSeconds: 42,
      })
    );

    await user.click(screen.getByRole('button', { name: 'Tra cứu lịch hẹn' }));

    const limited = await screen.findByRole('alert');
    expect(limited).toHaveTextContent(
      'Bạn đã thực hiện quá nhiều yêu cầu. Vui lòng thử lại sau 42 giây.'
    );
    expect(limited.textContent).not.toMatch(/SYS_\d{3}/);
  });

  it('prefills the Appointment code for a focused retry', () => {
    render(
      <AppointmentLookupForm
        tenantSlug="pk-alpha"
        initialCode="APT-20261211-0007"
        onResolved={jest.fn()}
      />
    );

    expect(screen.getByLabelText('Mã lịch hẹn')).toHaveValue('APT-20261211-0007');
  });

  it('announces error count and first invalid message via LiveAnnouncerProvider without per-field role="alert"', async () => {
    const user = userEvent.setup();
    render(
      <LiveAnnouncerProvider>
        <AppointmentLookupForm tenantSlug="pk-alpha" onResolved={jest.fn()} />
      </LiveAnnouncerProvider>
    );

    const assertiveRegion = screen.getByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Tra cứu lịch hẹn' }));

    await waitFor(() => {
      expect(assertiveRegion.textContent).toBe(
        'Có 2 lỗi cần kiểm tra: Mã lịch hẹn không đúng định dạng.'
      );
    });
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByText('Mã lịch hẹn không đúng định dạng.')).not.toHaveAttribute('role');
    expect(screen.getByText('Số điện thoại phải gồm đúng 10 chữ số.')).not.toHaveAttribute('role');
  });
});
