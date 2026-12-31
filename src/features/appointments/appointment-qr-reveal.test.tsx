import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { CustomerSessionPublic } from '@/features/customer-auth/customer-otp.schema';

import { AppointmentApiError, revealAppointmentQr } from './appointment-api';
import {
  AppointmentQrReveal,
  buildStandaloneQrSvgMarkup,
  getAppointmentQrFileName,
} from './appointment-qr-reveal';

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

  it('shows the server error instead of opening verification when immediate reveal returns a non-verification 401', async () => {
    const user = userEvent.setup();
    mockReveal.mockRejectedValueOnce(
      new AppointmentApiError({
        status: 401,
        errorCode: 'WIDGET_SESSION_EXPIRED',
        message: 'Phiên truy cập đã hết hạn. Vui lòng tải lại trang để tiếp tục.',
      })
    );
    renderReveal();

    await user.click(screen.getByRole('button', { name: /Xác minh để hiện mã/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Phiên truy cập đã hết hạn. Vui lòng tải lại trang để tiếp tục.'
    );
    expect(screen.queryByTestId('email-otp-stub')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Số điện thoại')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Xác minh để hiện mã/ })).toBeInTheDocument();
    expect(screen.queryByTestId('appointment-qr-token')).not.toBeInTheDocument();
  });

  it('shows the server error when phone submission returns a non-verification 401', async () => {
    const user = userEvent.setup();
    mockReveal.mockRejectedValueOnce(
      new AppointmentApiError({
        status: 401,
        errorCode: 'WIDGET_SESSION_EXPIRED',
        message: 'Phiên truy cập đã hết hạn. Vui lòng tải lại trang để tiếp tục.',
      })
    );
    renderReveal({ hasCustomerEmail: false, immediateReveal: false });

    await user.click(screen.getByRole('button', { name: /Xác minh để hiện mã/ }));
    await user.type(screen.getByLabelText('Số điện thoại'), '0912345678');
    await user.click(screen.getByRole('button', { name: 'Xác minh để hiện mã' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Phiên truy cập đã hết hạn. Vui lòng tải lại trang để tiếp tục.'
    );
    expect(screen.getByLabelText('Số điện thoại')).toBeInTheDocument();
    expect(screen.queryByTestId('email-otp-stub')).not.toBeInTheDocument();
    expect(screen.queryByTestId('appointment-qr-token')).not.toBeInTheDocument();
  });

  it('unmounts the Email OTP sheet and shows the server error when post-OTP reveal returns a non-verification 401', async () => {
    const user = userEvent.setup();
    mockReveal.mockRejectedValueOnce(
      new AppointmentApiError({
        status: 401,
        errorCode: 'WIDGET_SESSION_EXPIRED',
        message: 'Phiên truy cập đã hết hạn. Vui lòng tải lại trang để tiếp tục.',
      })
    );
    renderReveal({ immediateReveal: false });

    await user.click(screen.getByRole('button', { name: /Xác minh để hiện mã/ }));
    expect(screen.getByTestId('email-otp-stub')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'OTP verified' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'Phiên truy cập đã hết hạn. Vui lòng tải lại trang để tiếp tục.'
    );
    expect(alert.textContent).not.toContain(
      'Chưa thể hiện mã bằng email. Vui lòng xác minh bằng số điện thoại đã đặt lịch.'
    );
    expect(screen.queryByTestId('email-otp-stub')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Xác minh để hiện mã/ })).toBeInTheDocument();
    expect(screen.queryByTestId('appointment-qr-token')).not.toBeInTheDocument();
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

  it('downloads the revealed QR code as a standalone SVG file and revokes the object URL', async () => {
    const user = userEvent.setup();
    mockReveal.mockResolvedValue('qr-token-download');

    const originalCreateObjectUrl = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    const originalRevokeObjectUrl = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    const createdBlobs: Blob[] = [];
    const createObjectUrlMock = jest.fn((blob: Blob) => {
      createdBlobs.push(blob);
      return 'blob:http://localhost/booking-qr-svg';
    });
    const revokeObjectUrlMock = jest.fn();

    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectUrlMock,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectUrlMock,
    });

    const clickedDownloads: Array<{ href: string; download: string; rel: string }> = [];
    const anchorClickSpy = jest
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        clickedDownloads.push({
          href: this.href,
          download: this.download,
          rel: this.rel,
        });
      });

    try {
      renderReveal();

      expect(screen.queryByRole('button', { name: /Tải mã QR \(SVG\)/ })).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /Xác minh để hiện mã/ }));
      expect(await screen.findByTestId('appointment-qr-token')).toHaveTextContent(
        'qr-token-download'
      );

      const downloadButton = screen.getByRole('button', { name: 'Tải mã QR (SVG)' });
      expect(downloadButton).toBeEnabled();
      await user.click(downloadButton);

      expect(createObjectUrlMock).toHaveBeenCalledTimes(1);
      expect(createdBlobs).toHaveLength(1);
      expect(createdBlobs[0]?.type).toBe('image/svg+xml;charset=utf-8');

      const svgText = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.onerror = () => reject(reader.error ?? new Error('Failed to read SVG blob'));
        reader.readAsText(createdBlobs[0]!);
      });
      expect(svgText).toContain('xmlns="http://www.w3.org/2000/svg"');
      expect(svgText).toContain('viewBox="');
      expect(svgText).toContain('width="180"');
      expect(svgText).toContain('height="180"');
      expect(svgText).toContain('aria-label="Mã QR tiếp đón APT-20261211-0007"');
      expect(svgText).toContain('<path');
      expect(svgText).not.toContain('var(--');

      expect(anchorClickSpy).toHaveBeenCalledTimes(1);
      expect(clickedDownloads).toEqual([
        {
          href: 'blob:http://localhost/booking-qr-svg',
          download: 'nextturn-qr-apt-20261211-0007.svg',
          rel: 'noopener',
        },
      ]);
      expect(document.querySelector('a[download="nextturn-qr-apt-20261211-0007.svg"]')).toBeNull();
      expect(revokeObjectUrlMock).toHaveBeenCalledTimes(1);
      expect(revokeObjectUrlMock).toHaveBeenCalledWith('blob:http://localhost/booking-qr-svg');
      expect(setItemSpy).not.toHaveBeenCalled();
    } finally {
      anchorClickSpy.mockRestore();
      if (originalCreateObjectUrl) {
        Object.defineProperty(URL, 'createObjectURL', originalCreateObjectUrl);
      } else {
        delete (URL as unknown as Record<string, unknown>).createObjectURL;
      }
      if (originalRevokeObjectUrl) {
        Object.defineProperty(URL, 'revokeObjectURL', originalRevokeObjectUrl);
      } else {
        delete (URL as unknown as Record<string, unknown>).revokeObjectURL;
      }
    }
  });

  it('shows an inline alert when the browser cannot create an SVG download URL', async () => {
    const user = userEvent.setup();
    mockReveal.mockResolvedValue('qr-token-error');

    const originalCreateObjectUrl = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: undefined,
    });

    try {
      renderReveal();
      await user.click(screen.getByRole('button', { name: /Xác minh để hiện mã/ }));
      expect(await screen.findByTestId('appointment-qr-token')).toHaveTextContent('qr-token-error');

      await user.click(screen.getByRole('button', { name: 'Tải mã QR (SVG)' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Không thể tải xuống mã QR SVG. Vui lòng thử lại.'
      );
    } finally {
      if (originalCreateObjectUrl) {
        Object.defineProperty(URL, 'createObjectURL', originalCreateObjectUrl);
      } else {
        delete (URL as unknown as Record<string, unknown>).createObjectURL;
      }
    }
  });
});

describe('booking QR SVG export helpers', () => {
  it('sanitizes appointment codes for SVG download filenames and falls back when empty', () => {
    expect(getAppointmentQrFileName('APT-20261211-0007')).toBe('nextturn-qr-apt-20261211-0007.svg');
    expect(getAppointmentQrFileName('  APT / 2026 #01  ')).toBe('nextturn-qr-apt-2026-01.svg');
    expect(getAppointmentQrFileName('   ***   ')).toBe('nextturn-qr-booking.svg');
  });

  it('builds a valid standalone SVG string with xmlns, dimensions, viewBox, and escaped label', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '180');
    svg.setAttribute('height', '180');
    svg.setAttribute('viewBox', '0 0 29 29');
    svg.innerHTML = '<path fill="#ffffff" d="M0 0h29v29H0z"></path>';

    const markup = buildStandaloneQrSvgMarkup(svg, 'Mã QR <APT & "1">');

    expect(markup).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(markup).toContain('width="180"');
    expect(markup).toContain('height="180"');
    expect(markup).toContain('viewBox="0 0 29 29"');
    expect(markup).toContain('role="img"');
    expect(markup).toContain('aria-label="Mã QR &lt;APT &amp; &quot;1&quot;&gt;"');
    expect(markup).toContain('<path fill="#ffffff" d="M0 0h29v29H0z"></path>');
  });
});
