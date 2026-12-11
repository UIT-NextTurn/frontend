import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { CustomerSessionPublic } from '@/features/customer-auth/customer-otp.schema';

import { AppointmentApiError, revealAppointmentQr } from './appointment-api';
import { AppointmentQrReveal } from './appointment-qr-reveal';

jest.mock('./appointment-api', () => {
  const actual = jest.requireActual('./appointment-api');
  return {
    ...actual,
    revealAppointmentQr: jest.fn(),
  };
});

interface OtpStubProps {
  open: boolean;
  purpose: string;
  onVerified: (session: CustomerSessionPublic) => void | Promise<void>;
  onClose?: () => void;
}

jest.mock('@/features/customer-auth/email-otp-sheet', () => ({
  EmailOtpSheet: ({ open, purpose, onVerified, onClose }: OtpStubProps) =>
    open ? (
      <div data-testid="email-otp-stub">
        <p>OTP {purpose}</p>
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
        <button type="button" onClick={onClose}>
          Close OTP
        </button>
      </div>
    ) : null,
}));

const mockReveal = jest.mocked(revealAppointmentQr);

function renderReveal(overrides: Partial<Parameters<typeof AppointmentQrReveal>[0]> = {}) {
  return render(
    <AppointmentQrReveal
      tenantSlug="pk-alpha"
      appointmentCode="APT-20261211-0007"
      hasCustomerEmail
      {...overrides}
    />
  );
}

describe('AppointmentQrReveal', () => {
  let setItemSpy: jest.SpyInstance;

  beforeEach(() => {
    mockReveal.mockReset();
    setItemSpy = jest.spyOn(Storage.prototype, 'setItem');
  });

  afterEach(() => {
    setItemSpy.mockRestore();
    jest.restoreAllMocks();
  });

  it('starts blurred and reveals strictly in memory without re-OTP or storage', async () => {
    const user = userEvent.setup();
    mockReveal.mockResolvedValue('qr-token-1');
    renderReveal();

    expect(screen.getByTestId('appointment-qr-blurred')).toBeInTheDocument();
    expect(screen.queryByTestId('appointment-qr-token')).not.toBeInTheDocument();
    expect(screen.queryByTestId('email-otp-stub')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Xác minh để hiện mã/ }));

    expect(await screen.findByTestId('appointment-qr-token')).toHaveTextContent('qr-token-1');
    expect(mockReveal).toHaveBeenCalledWith({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
    });
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(screen.getByText(/không được lưu trên thiết bị/)).toBeInTheDocument();
  });

  it('opens the Email OTP sheet when no immediate credential exists and retries after verification', async () => {
    const user = userEvent.setup();
    mockReveal.mockResolvedValue('qr-token-2');
    renderReveal({ immediateReveal: false });

    await user.click(screen.getByRole('button', { name: /Xác minh để hiện mã/ }));
    expect(screen.getByTestId('email-otp-stub')).toBeInTheDocument();
    expect(screen.getByText('OTP qr_reveal')).toBeInTheDocument();
    expect(mockReveal).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'OTP verified' }));

    expect(await screen.findByTestId('appointment-qr-token')).toHaveTextContent('qr-token-2');
    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it('falls back to inline code-and-phone when the email path cannot resolve the QR', async () => {
    const user = userEvent.setup();
    mockReveal.mockRejectedValueOnce(
      new AppointmentApiError({
        status: 401,
        errorCode: 'SYS_001',
        message: 'Vui lòng xác minh để hiện mã QR của lịch hẹn.',
        requiresVerification: true,
      })
    );
    renderReveal({ immediateReveal: false });

    await user.click(screen.getByRole('button', { name: /Xác minh để hiện mã/ }));
    await user.click(screen.getByRole('button', { name: 'OTP verified' }));

    expect(
      await screen.findByText(
        'Chưa thể hiện mã bằng email. Vui lòng xác minh bằng số điện thoại đã đặt lịch.'
      )
    ).toBeInTheDocument();

    mockReveal.mockResolvedValueOnce('qr-token-3');
    await user.type(screen.getByLabelText('Số điện thoại'), '0912345678');
    await user.click(screen.getByRole('button', { name: 'Xác minh để hiện mã' }));

    expect(await screen.findByTestId('appointment-qr-token')).toHaveTextContent('qr-token-3');
    expect(mockReveal).toHaveBeenLastCalledWith({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      customerPhone: '0912345678',
    });
  });

  it('goes straight to inline verification for email-less Appointments and shows a generic 404', async () => {
    const user = userEvent.setup();
    mockReveal.mockRejectedValue(
      new AppointmentApiError({
        status: 404,
        errorCode: 'SYS_001',
        message:
          'Không tìm thấy lịch hẹn phù hợp. Vui lòng kiểm tra lại mã lịch hẹn và số điện thoại.',
      })
    );
    renderReveal({ hasCustomerEmail: false, immediateReveal: false });

    await user.click(screen.getByRole('button', { name: /Xác minh để hiện mã/ }));
    expect(screen.queryByTestId('email-otp-stub')).not.toBeInTheDocument();

    await user.type(screen.getByLabelText('Số điện thoại'), '0912345678');
    await user.click(screen.getByRole('button', { name: 'Xác minh để hiện mã' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'Không tìm thấy lịch hẹn phù hợp. Vui lòng kiểm tra lại mã lịch hẹn và số điện thoại.'
    );
    expect(alert.textContent).not.toMatch(/SYS_\d{3}/);
    await waitFor(() => {
      expect(screen.queryByTestId('appointment-qr-token')).not.toBeInTheDocument();
    });
  });

  it('switches between email and phone verification modes', async () => {
    const user = userEvent.setup();
    renderReveal({ immediateReveal: false });

    await user.click(screen.getByRole('button', { name: /Xác minh để hiện mã/ }));
    expect(screen.getByTestId('email-otp-stub')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Xác minh bằng mã lịch hẹn và số điện thoại' })
    );
    expect(screen.queryByTestId('email-otp-stub')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Số điện thoại')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Xác minh bằng email' }));
    expect(screen.getByTestId('email-otp-stub')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Close OTP' }));
    expect(screen.queryByTestId('email-otp-stub')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Xác minh để hiện mã/ })).toBeInTheDocument();
  });

  it('surfaces unexpected reveal failures without leaking the token', async () => {
    const user = userEvent.setup();
    mockReveal.mockRejectedValue(new Error('socket hang up'));
    renderReveal();

    await user.click(screen.getByRole('button', { name: /Xác minh để hiện mã/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Không thể hiện mã QR lúc này. Vui lòng thử lại sau.'
    );
    expect(screen.queryByTestId('appointment-qr-token')).not.toBeInTheDocument();
  });
});
