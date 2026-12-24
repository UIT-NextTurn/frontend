import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import { fetchBookingPolicy } from '@/features/discovery/discovery-api';

import { AppointmentApiError, cancelAppointment } from './appointment-api';
import type { AppointmentPublic } from './appointment.schema';
import { CancelAppointmentSheet } from './cancel-appointment-sheet';

jest.mock('./appointment-api', () => {
  const actual = jest.requireActual('./appointment-api');
  return {
    ...actual,
    cancelAppointment: jest.fn(),
  };
});

jest.mock('@/features/discovery/discovery-api', () => {
  const actual = jest.requireActual('@/features/discovery/discovery-api');
  return {
    ...actual,
    fetchBookingPolicy: jest.fn(),
  };
});

jest.mock('@/features/customer-auth/email-otp-sheet', () => ({
  EmailOtpSheet: ({
    open,
    purpose,
    onVerified,
  }: {
    open: boolean;
    purpose?: string;
    onVerified: (session: unknown) => void | Promise<void>;
  }) =>
    open ? (
      <div data-testid={`otp-sheet-${purpose ?? 'session'}`}>
        <button
          type="button"
          onClick={() => {
            void onVerified({
              tenantCode: 'pk-alpha',
              ledgerScope: 'scope-recipient',
              verifiedEmail: 'recipient@example.vn',
              source: 'otp',
              issuedAt: '2026-12-01T10:00:00.000Z',
              expiresAt: '2099-01-15T10:00:00.000Z',
            });
          }}
        >
          Xác nhận OTP người nhận
        </button>
      </div>
    ) : null,
}));

const mockCancelAppointment = jest.mocked(cancelAppointment);
const mockFetchBookingPolicy = jest.mocked(fetchBookingPolicy);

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

describe('CancelAppointmentSheet', () => {
  beforeEach(() => {
    mockCancelAppointment.mockReset();
    mockFetchBookingPolicy.mockReset();
  });

  it('does not render when closed or when canModify is false', () => {
    const { rerender } = render(
      <CancelAppointmentSheet
        open={false}
        tenantSlug="pk-alpha"
        appointment={buildAppointment()}
        onClose={jest.fn()}
        onCancelled={jest.fn()}
      />
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    rerender(
      <CancelAppointmentSheet
        open
        tenantSlug="pk-alpha"
        appointment={buildAppointment({ canModify: false })}
        onClose={jest.fn()}
        onCancelled={jest.fn()}
      />
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders optional reason field without exposing forced-reason rule and submits blank reason cleanly', async () => {
    const user = userEvent.setup();
    const onCancelled = jest.fn();
    const cancelledAppointment = buildAppointment({ status: 'CANCELLED', canModify: false });
    mockCancelAppointment.mockResolvedValueOnce(cancelledAppointment);

    const { container } = render(
      <CancelAppointmentSheet
        open
        tenantSlug="pk-alpha"
        appointment={buildAppointment()}
        presentation="widget"
        onClose={jest.fn()}
        onCancelled={onCancelled}
      />
    );

    expect(container.textContent).not.toContain('automatically injected');
    expect(container.textContent).not.toContain('tự động điền');
    expect(screen.getByLabelText('Lý do hủy (không bắt buộc)')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Xác nhận hủy lịch' }));

    await waitFor(() => {
      expect(mockCancelAppointment).toHaveBeenCalledWith({
        tenantSlug: 'pk-alpha',
        appointmentCode: 'APT-20261211-0007',
        cancellationReason: undefined,
      });
    });
    expect(onCancelled).toHaveBeenCalledWith(cancelledAppointment);
  });

  it('formats APPT_007 dynamically with cancellationDeadlineHours without exposing raw error code', async () => {
    const user = userEvent.setup();
    mockCancelAppointment.mockRejectedValueOnce(
      new AppointmentApiError({
        status: 400,
        errorCode: 'APPT_007',
        message: 'Đã quá thời hạn.',
      })
    );
    mockFetchBookingPolicy.mockResolvedValueOnce({
      minLeadTimeHours: 2,
      maxAdvanceBookingDays: 14,
      cancellationDeadlineHours: 5,
    });

    render(
      <CancelAppointmentSheet
        open
        tenantSlug="pk-alpha"
        appointment={buildAppointment()}
        onClose={jest.fn()}
        onCancelled={jest.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Xác nhận hủy lịch' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('5 giờ');
    expect(alert.textContent).not.toContain('APPT_007');
  });

  it('opens delegated_manage OTP sheet on 401 delegated_manage and retries cancel once verified', async () => {
    const user = userEvent.setup();
    const onCancelled = jest.fn();
    const cancelledAppointment = buildAppointment({ status: 'CANCELLED', canModify: false });

    mockCancelAppointment
      .mockRejectedValueOnce(
        new AppointmentApiError({
          status: 401,
          errorCode: 'SYS_001',
          message: 'Cần xác minh từ người nhận.',
          requiresVerification: true,
          verificationPurpose: 'delegated_manage',
        })
      )
      .mockResolvedValueOnce(cancelledAppointment);

    render(
      <CancelAppointmentSheet
        open
        tenantSlug="pk-alpha"
        appointment={buildAppointment()}
        onClose={jest.fn()}
        onCancelled={onCancelled}
      />
    );

    await user.type(screen.getByLabelText('Lý do hủy (không bắt buộc)'), 'Đổi kế hoạch');
    await user.click(screen.getByRole('button', { name: 'Xác nhận hủy lịch' }));

    expect(await screen.findByTestId('otp-sheet-delegated_manage')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Xác nhận OTP người nhận' }));

    await waitFor(() => {
      expect(mockCancelAppointment).toHaveBeenCalledTimes(2);
    });
    expect(mockCancelAppointment).toHaveBeenLastCalledWith({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      cancellationReason: 'Đổi kế hoạch',
    });
    expect(onCancelled).toHaveBeenCalledWith(cancelledAppointment);
  });

  it('supports phone verification fallback, Escape/dismiss, and 429 error copy', async () => {
    const user = userEvent.setup();
    const onClose = jest.fn();
    const onCancelled = jest.fn();
    const cancelledAppointment = buildAppointment({ status: 'CANCELLED', canModify: false });

    mockCancelAppointment
      .mockRejectedValueOnce(
        new AppointmentApiError({
          status: 401,
          errorCode: 'SYS_001',
          message: 'Vui lòng xác minh.',
          requiresVerification: true,
        })
      )
      .mockRejectedValueOnce(
        new AppointmentApiError({
          status: 429,
          errorCode: 'SYS_001',
          message: 'Vui lòng thử lại sau 15 giây.',
          retryAfterSeconds: 15,
        })
      )
      .mockResolvedValueOnce(cancelledAppointment);

    render(
      <CancelAppointmentSheet
        open
        tenantSlug="pk-alpha"
        appointment={buildAppointment()}
        onClose={onClose}
        onCancelled={onCancelled}
      />
    );

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Giữ lại lịch hẹn' }));
    expect(onClose).toHaveBeenCalledTimes(2);

    await user.click(screen.getByRole('button', { name: 'Xác nhận hủy lịch' }));
    expect(await screen.findByLabelText('Số điện thoại')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Số điện thoại'), '0912345678');
    await user.click(screen.getByRole('button', { name: 'Xác minh và hủy lịch' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('15 giây');

    await user.click(screen.getByRole('button', { name: 'Xác minh và hủy lịch' }));
    await waitFor(() => {
      expect(onCancelled).toHaveBeenCalledWith(cancelledAppointment);
    });
  });

  it('binds aria-labelledby and aria-describedby, traps focus, and restores focus to trigger on Escape', async () => {
    const user = userEvent.setup();

    function CancelSheetHarness() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Mở hủy lịch
          </button>
          <button type="button">Nút ngoài trang</button>
          <CancelAppointmentSheet
            open={open}
            tenantSlug="pk-alpha"
            appointment={buildAppointment()}
            onClose={() => setOpen(false)}
            onCancelled={jest.fn()}
          />
        </div>
      );
    }

    render(<CancelSheetHarness />);

    const trigger = screen.getByRole('button', { name: 'Mở hủy lịch' });
    const outsideButton = screen.getByRole('button', { name: 'Nút ngoài trang' });
    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Hủy lịch hẹn' });
    expect(dialog.getAttribute('aria-labelledby')).toBeTruthy();
    expect(dialog.getAttribute('aria-describedby')).toBeTruthy();

    for (let i = 0; i < 5; i += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).not.toBe(outsideButton);
    }

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(document.activeElement).toBe(trigger);
  });
});
