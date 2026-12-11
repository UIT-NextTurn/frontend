import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AppointmentConfirmationCard } from './appointment-confirmation-card';
import type { AppointmentPublic } from './appointment.schema';

function buildAppointment(overrides: Partial<AppointmentPublic> = {}): AppointmentPublic {
  return {
    appointmentCode: 'APT-20261211-0007',
    status: 'CONFIRMED',
    tenantName: 'Phòng khám Alpha',
    serviceId: 'svc-1',
    serviceName: 'Khám tổng quát',
    workDate: '2026-01-12',
    slotStart: '08:15',
    slotEnd: '08:45',
    requestedProviderId: 'staff-lan',
    requestedProviderName: 'BS. Nguyễn Thị Lan',
    customerPhoneMasked: '**** 5678',
    hasCustomerEmail: true,
    canModify: true,
    checkInWindow: { opensAt: '08:00', closesAt: '08:25' },
    ...overrides,
  };
}

function renderCard(overrides: Partial<Parameters<typeof AppointmentConfirmationCard>[0]> = {}) {
  return render(
    <AppointmentConfirmationCard
      tenantSlug="pk-alpha"
      appointmentCode="APT-20261211-0007"
      tenantName="Phòng khám Alpha"
      appointment={buildAppointment()}
      {...overrides}
    />
  );
}

describe('AppointmentConfirmationCard', () => {
  it('renders the Customer-safe confirmation fields', () => {
    renderCard();

    expect(screen.getByRole('heading', { level: 1, name: 'Lịch hẹn của bạn' })).toBeInTheDocument();
    expect(screen.getAllByText('APT-20261211-0007').length).toBeGreaterThan(0);
    expect(screen.getByText('Khám tổng quát')).toBeInTheDocument();
    expect(screen.getByText(/Thứ hai, 12\/01\/2026, 08:15 - 08:45/)).toBeInTheDocument();
    expect(screen.getAllByText('Phòng khám Alpha').length).toBeGreaterThan(0);
    expect(screen.getByText('Điểm phục vụ')).toBeInTheDocument();
    expect(screen.getByText('BS. Nguyễn Thị Lan')).toBeInTheDocument();
    expect(screen.getByText('Từ 08:00 đến 08:25')).toBeInTheDocument();
    expect(screen.getByText('**** 5678')).toBeInTheDocument();
    expect(
      screen.getByText('Thông tin xác nhận đã được gửi tới email đã đặt lịch.')
    ).toBeInTheDocument();
    expect(screen.getByText('Đã xác nhận')).toBeInTheDocument();
  });

  it('hides Điểm phục vụ without requestedProviderId and explains missing email', () => {
    renderCard({
      appointment: buildAppointment({
        requestedProviderId: undefined,
        requestedProviderName: 'BS. Nguyễn Thị Lan',
        hasCustomerEmail: false,
      }),
    });

    expect(screen.queryByText('Điểm phục vụ')).not.toBeInTheDocument();
    expect(screen.queryByText('BS. Nguyễn Thị Lan')).not.toBeInTheDocument();
    expect(
      screen.getByText('Lịch hẹn này không có email xác nhận. Vui lòng lưu mã lịch hẹn để tra cứu.')
    ).toBeInTheDocument();
  });

  it('shows the one-time success banner with a dismiss action', async () => {
    const user = userEvent.setup();
    const onDismiss = jest.fn();
    renderCard({ successBanner: true, onDismissSuccessBanner: onDismiss });

    const banner = screen.getByRole('status');
    expect(banner).toHaveTextContent('Đặt lịch thành công');

    await user.click(screen.getByRole('button', { name: 'Đóng thông báo đặt lịch thành công' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('gates the action slot on canModify and passes the action context', () => {
    const { rerender } = renderCard({
      appointment: buildAppointment({ canModify: false }),
      actions: <button type="button">Hủy lịch hẹn</button>,
    });
    expect(screen.queryByText('Hủy lịch hẹn')).not.toBeInTheDocument();

    const renderActions = jest.fn(() => <button type="button">Đổi lịch hẹn</button>);
    rerender(
      <AppointmentConfirmationCard
        tenantSlug="pk-alpha"
        appointmentCode="APT-20261211-0007"
        tenantName="Phòng khám Alpha"
        appointment={buildAppointment({ canModify: true })}
        renderActions={renderActions}
      />
    );

    expect(screen.getByText('Đổi lịch hẹn')).toBeInTheDocument();
    expect(renderActions).toHaveBeenCalledWith({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      status: 'CONFIRMED',
      canModify: true,
      serviceId: 'svc-1',
      requestedProviderId: 'staff-lan',
      workDate: '2026-01-12',
      slotStart: '08:15',
      slotEnd: '08:45',
    });
  });

  it('renders the verification gate instead of details when unverified', () => {
    renderCard({
      appointment: null,
      verificationSlot: <p>Khu vực xác minh</p>,
    });

    expect(
      screen.getByRole('heading', { level: 1, name: 'Xác minh lịch hẹn' })
    ).toBeInTheDocument();
    expect(screen.getByText('Xác minh để xem chi tiết lịch hẹn.')).toBeInTheDocument();
    expect(screen.getByText('Khu vực xác minh')).toBeInTheDocument();
    expect(screen.queryByText('Khám tổng quát')).not.toBeInTheDocument();
  });

  it('renders customerName when present on the confirmation projection', () => {
    renderCard({
      appointment: buildAppointment({ customerName: 'Nguyễn Văn An' }),
    });

    expect(screen.getByText('Khách hàng')).toBeInTheDocument();
    expect(screen.getByText('Nguyễn Văn An')).toBeInTheDocument();
  });

  it('marks Widget presentation without web chrome', () => {
    const { container } = renderCard({ presentation: 'widget' });
    expect(container.querySelector('[data-presentation="widget"]')).not.toBeNull();
  });
});
