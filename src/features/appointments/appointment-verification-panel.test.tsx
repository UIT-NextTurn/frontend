import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { CustomerSessionPublic } from '@/features/customer-auth/customer-otp.schema';

import {
  AppointmentApiError,
  fetchAppointmentConfirmation,
  lookupAppointment,
} from './appointment-api';
import { AppointmentVerificationPanel } from './appointment-verification-panel';
import type { AppointmentConfirmationData } from './appointment.schema';

jest.mock('./appointment-api', () => {
  const actual = jest.requireActual('./appointment-api');
  return {
    ...actual,
    fetchAppointmentConfirmation: jest.fn(),
    lookupAppointment: jest.fn(),
  };
});

interface OtpStubProps {
  open: boolean;
  onVerified: (session: CustomerSessionPublic) => void | Promise<void>;
}

jest.mock('@/features/customer-auth/email-otp-sheet', () => ({
  EmailOtpSheet: ({ open, onVerified }: OtpStubProps) =>
    open ? (
      <button
        type="button"
        onClick={() => {
          void onVerified({
            tenantCode: 'pk-alpha',
            ledgerScope: 'scope-1',
            verifiedEmail: 'guest@example.vn',
            source: 'otp',
            issuedAt: '2026-12-01T10:00:00.000Z',
            expiresAt: '2099-01-15T10:00:00.000Z',
          });
        }}
      >
        OTP verified
      </button>
    ) : null,
}));

const mockFetchConfirmation = jest.mocked(fetchAppointmentConfirmation);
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

describe('AppointmentVerificationPanel', () => {
  beforeEach(() => {
    mockFetchConfirmation.mockReset();
    mockLookup.mockReset();
  });

  it('falls back to code-and-phone and explains why email did not resolve', async () => {
    const user = userEvent.setup();
    mockFetchConfirmation.mockRejectedValue(
      new AppointmentApiError({
        status: 401,
        errorCode: 'SYS_001',
        message: 'Vui lòng xác minh để xem thông tin lịch hẹn.',
        requiresVerification: true,
      })
    );

    render(
      <AppointmentVerificationPanel
        tenantSlug="pk-alpha"
        appointmentCode="APT-20261211-0007"
        onResolved={jest.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: 'OTP verified' }));

    expect(
      await screen.findByText(
        'Chưa thể xác minh lịch hẹn bằng email. Vui lòng xác minh bằng số điện thoại đã đặt lịch.'
      )
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Số điện thoại')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Xác minh bằng email' }));
    expect(screen.getByRole('button', { name: 'OTP verified' })).toBeInTheDocument();
  });

  it('resolves through the inline phone form when verification starts in phone mode', async () => {
    const user = userEvent.setup();
    const onResolved = jest.fn();
    mockLookup.mockResolvedValue(confirmationData);

    render(
      <AppointmentVerificationPanel
        tenantSlug="pk-alpha"
        appointmentCode="APT-20261211-0007"
        initialMode="phone"
        onResolved={onResolved}
      />
    );

    expect(screen.getByRole('heading', { name: 'Xác minh lịch hẹn' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Số điện thoại'), '0912345678');
    await user.click(screen.getByRole('button', { name: 'Xem lịch hẹn' }));

    expect(onResolved).toHaveBeenCalledWith(confirmationData);
  });

  it('shows non-verification failures as a retryable notice', async () => {
    const user = userEvent.setup();
    mockFetchConfirmation.mockRejectedValue(
      new AppointmentApiError({
        status: 503,
        errorCode: 'SYS_001',
        message: 'Không thể kết nối đến hệ thống tra cứu lịch hẹn. Vui lòng thử lại sau.',
      })
    );

    render(
      <AppointmentVerificationPanel
        tenantSlug="pk-alpha"
        appointmentCode="APT-20261211-0007"
        onResolved={jest.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: 'OTP verified' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Không thể kết nối đến hệ thống tra cứu lịch hẹn. Vui lòng thử lại sau.'
    );
    expect(screen.getByRole('button', { name: 'OTP verified' })).toBeInTheDocument();
  });
});
