import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import { CustomerAuthApiError } from './customer-otp-client';
import {
  CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE,
  type CustomerSessionPublic,
} from './customer-otp.schema';
import { EmailOtpSheet, resetEmailOtpCooldownStore } from './email-otp-sheet';

function buildSession(overrides: Partial<CustomerSessionPublic> = {}): CustomerSessionPublic {
  return {
    tenantCode: 'pk-alpha',
    ledgerScope: 'scope-xyz',
    verifiedEmail: 'guest@example.vn',
    source: 'otp',
    issuedAt: '2026-12-11T10:00:00.000Z',
    expiresAt: '2027-01-15T10:00:00.000Z',
    ...overrides,
  };
}

describe('EmailOtpSheet', () => {
  afterEach(() => {
    resetEmailOtpCooldownStore();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('renders nothing when closed and enforces strict Email OTP copy plus >= 44x44px touch targets', () => {
    const onVerified = jest.fn();
    const { container, rerender } = render(
      <EmailOtpSheet open={false} tenantCode="pk-alpha" onVerified={onVerified} />
    );
    expect(container).toBeEmptyDOMElement();

    rerender(
      <EmailOtpSheet
        open={true}
        tenantCode="pk-alpha"
        onVerified={onVerified}
        onClose={jest.fn()}
      />
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(dialog.textContent).not.toMatch(/SMS|điện thoại|Phone/i);

    const emailInput = screen.getByLabelText('Email nhận mã');
    const sendButton = screen.getByRole('button', { name: /Gửi mã xác minh/i });
    const closeButton = screen.getByRole('button', { name: 'Đóng' });

    expect(emailInput.className).toMatch(/min-h-\[48px\]/);
    expect(sendButton.className).toMatch(/min-h-\[48px\]/);
    expect(closeButton.className).toMatch(/h-11/);
    expect(closeButton.className).toMatch(/w-11/);
  });

  it('validates email format and rejects disallowedEmail before calling onSendOtp', async () => {
    const user = userEvent.setup();
    const onSendOtp = jest.fn();

    render(
      <EmailOtpSheet
        open={true}
        tenantCode="pk-alpha"
        purpose="delegated"
        disallowedEmail="owner@example.vn"
        onSendOtp={onSendOtp}
        onVerified={jest.fn()}
      />
    );

    const emailInput = screen.getByLabelText('Email nhận mã');
    await user.type(emailInput, 'not-an-email');
    await user.click(screen.getByRole('button', { name: /Gửi mã xác minh/i }));
    expect(screen.getByRole('alert')).toHaveTextContent('Email không đúng định dạng.');
    expect(onSendOtp).not.toHaveBeenCalled();

    await user.clear(emailInput);
    await user.type(emailInput, 'Owner@Example.VN');
    await user.click(screen.getByRole('button', { name: /Gửi mã xác minh/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Email người nhận phải khác email phiên hiện tại.'
    );
    expect(onSendOtp).not.toHaveBeenCalled();
  });

  it('does not mask disallowedEmail validation with a persisted cooldown from a prior session OTP send', async () => {
    const user = userEvent.setup();
    const onSendOtp = jest.fn().mockResolvedValue({
      email: 'initiator@example.vn',
      expiresInSeconds: 300,
      resendCooldownSeconds: 60,
    });

    const { rerender } = render(
      <EmailOtpSheet
        open={true}
        tenantCode="pk-alpha"
        purpose="session"
        onSendOtp={onSendOtp}
        onVerified={jest.fn()}
      />
    );

    await user.type(screen.getByLabelText('Email nhận mã'), 'initiator@example.vn');
    await user.click(screen.getByRole('button', { name: 'Gửi mã xác minh' }));
    await screen.findByLabelText(/Mã xác minh/i);
    expect(onSendOtp).toHaveBeenCalledTimes(1);

    // Reopen in delegated mode where initiator@example.vn is disallowed.
    rerender(
      <EmailOtpSheet
        open={true}
        tenantCode="pk-alpha"
        purpose="delegated"
        disallowedEmail="initiator@example.vn"
        onSendOtp={onSendOtp}
        onVerified={jest.fn()}
      />
    );

    await user.type(screen.getByLabelText('Email nhận mã'), 'initiator@example.vn');
    const sendButton = screen.getByRole('button', { name: 'Gửi mã xác minh' });
    expect(sendButton).toBeEnabled();

    await user.click(sendButton);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Email người nhận phải khác email phiên hiện tại.'
    );
    expect(onSendOtp).toHaveBeenCalledTimes(1);
  });

  it('completes send -> verify flow, strips non-digits, and handles 60s resend cooldown', async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });

    const session = buildSession();
    const onSendOtp = jest.fn().mockResolvedValue({
      email: 'guest@example.vn',
      expiresInSeconds: 300,
      resendCooldownSeconds: 60,
    });
    const onVerifyOtp = jest.fn().mockResolvedValue(session);
    const onVerified = jest.fn();

    render(
      <EmailOtpSheet
        open={true}
        tenantCode="pk-alpha"
        onSendOtp={onSendOtp}
        onVerifyOtp={onVerifyOtp}
        onVerified={onVerified}
      />
    );

    await user.type(screen.getByLabelText('Email nhận mã'), 'Guest@Example.VN');
    await user.click(screen.getByRole('button', { name: /Gửi mã xác minh/i }));

    expect(onSendOtp).toHaveBeenCalledWith({
      tenantCode: 'pk-alpha',
      email: 'guest@example.vn',
    });

    const otpInput = await screen.findByLabelText(/Mã xác minh/i);
    expect(screen.getByText('05:00')).toBeInTheDocument();
    expect(screen.getByText(/còn 3 lần/i)).toBeInTheDocument();

    const resendBtn = screen.getByRole('button', { name: /Gửi lại mã sau 60 giây/i });
    expect(resendBtn).toBeDisabled();

    // Advance 60 seconds so resend unlocks
    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(screen.getByRole('button', { name: 'Gửi lại mã xác minh' })).toBeEnabled();
    expect(screen.getByText('04:00')).toBeInTheDocument();

    await user.type(otpInput, '12ab3456');
    expect(otpInput).toHaveValue('123456');

    await user.click(screen.getByRole('button', { name: 'Xác nhận mã' }));

    await waitFor(() => {
      expect(onVerifyOtp).toHaveBeenCalledWith({
        tenantCode: 'pk-alpha',
        email: 'guest@example.vn',
        otp: '123456',
      });
      expect(onVerified).toHaveBeenCalledWith(session, '123456');
    });
  });

  it('expires the OTP after 300 seconds, disables verify, and resets timers on resend', async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });

    const onSendOtp = jest.fn().mockResolvedValue({
      email: 'guest@example.vn',
      expiresInSeconds: 300,
      resendCooldownSeconds: 60,
    });

    render(
      <EmailOtpSheet
        open={true}
        tenantCode="pk-alpha"
        initialEmail="guest@example.vn"
        onSendOtp={onSendOtp}
        onVerifyOtp={jest.fn()}
        onVerified={jest.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: /Gửi mã xác minh/i }));
    await screen.findByLabelText(/Mã xác minh/i);

    act(() => {
      jest.advanceTimersByTime(300_000);
    });

    expect(screen.getByText('00:00')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Mã xác minh đã hết hiệu lực sau 5 phút. Vui lòng yêu cầu gửi mã mới.'
    );
    expect(screen.getByRole('button', { name: 'Xác nhận mã' })).toBeDisabled();

    const resendBtn = screen.getByRole('button', { name: 'Gửi lại mã xác minh' });
    expect(resendBtn).toBeEnabled();
    await user.click(resendBtn);

    await waitFor(() => {
      expect(onSendOtp).toHaveBeenCalledTimes(2);
      expect(screen.getByText('05:00')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Xác nhận mã' })).toBeEnabled();
    });
  });

  it('decrements 3 verification attempts on AUTH_013 and locks verify on AUTH_015', async () => {
    const user = userEvent.setup();

    const onSendOtp = jest.fn().mockResolvedValue({
      email: 'guest@example.vn',
      expiresInSeconds: 300,
      resendCooldownSeconds: 60,
    });
    const onVerifyOtp = jest
      .fn()
      .mockRejectedValueOnce(
        new CustomerAuthApiError({
          status: 400,
          errorCode: 'AUTH_013',
          message: 'Mã xác minh chưa đúng. Còn 2 lần thử.',
          remainingAttempts: 2,
        })
      )
      .mockRejectedValueOnce(
        new CustomerAuthApiError({
          status: 429,
          errorCode: 'AUTH_015',
          message: 'Bạn đã nhập sai mã xác thực quá nhiều lần. Vui lòng yêu cầu mã mới.',
          remainingAttempts: 0,
        })
      );

    render(
      <EmailOtpSheet
        open={true}
        tenantCode="pk-alpha"
        initialEmail="guest@example.vn"
        onSendOtp={onSendOtp}
        onVerifyOtp={onVerifyOtp}
        onVerified={jest.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: /Gửi mã xác minh/i }));
    const otpInput = await screen.findByLabelText(/Mã xác minh/i);

    await user.type(otpInput, '000000');
    await user.click(screen.getByRole('button', { name: 'Xác nhận mã' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Mã xác minh chưa đúng. Còn 2 lần thử.'
    );
    expect(screen.getByText('Hiệu lực 5 phút. Còn 2 lần thử.')).toBeInTheDocument();

    await user.clear(otpInput);
    await user.type(otpInput, '000001');
    await user.click(screen.getByRole('button', { name: 'Xác nhận mã' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Bạn đã nhập sai mã xác thực quá nhiều lần. Vui lòng yêu cầu mã mới.'
    );
    expect(screen.getByRole('button', { name: 'Xác nhận mã' })).toBeDisabled();
  });

  it('locks sending on 5-sends-per-24h cap (AUTH_018) and syncs dynamic 429 Retry-After cooldown', async () => {
    const user = userEvent.setup();

    const onSendOtp = jest
      .fn()
      .mockRejectedValueOnce(
        new CustomerAuthApiError({
          status: 429,
          errorCode: 'AUTH_017',
          message: 'Vui lòng chờ 35 giây trước khi yêu cầu mã xác thực mới.',
          retryAfterSeconds: 35,
        })
      )
      .mockRejectedValueOnce(
        new CustomerAuthApiError({
          status: 429,
          errorCode: 'AUTH_018',
          message: 'Bạn đã đạt giới hạn gửi mã xác thực trong ngày. Vui lòng thử lại sau 24 giờ.',
          retryAfterSeconds: 86400,
        })
      );

    const { rerender } = render(
      <EmailOtpSheet
        open={true}
        tenantCode="pk-alpha"
        initialEmail="guest@example.vn"
        onSendOtp={onSendOtp}
        onVerified={jest.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: /Gửi mã xác minh/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('35 giây');
    expect(screen.getByRole('button', { name: /Gửi lại mã sau 35 giây/i })).toBeDisabled();

    // Closing and reopening the sheet preserves the active cooldown for the same email.
    rerender(
      <EmailOtpSheet
        open={false}
        tenantCode="pk-alpha"
        initialEmail="guest@example.vn"
        onSendOtp={onSendOtp}
        onVerified={jest.fn()}
      />
    );
    rerender(
      <EmailOtpSheet
        open={true}
        tenantCode="pk-alpha"
        initialEmail="guest@example.vn"
        onSendOtp={onSendOtp}
        onVerified={jest.fn()}
      />
    );
    expect(screen.getByRole('button', { name: /Gửi lại mã sau 3[45] giây/i })).toBeDisabled();

    // Switching to another email clears the cooldown and allows testing the AUTH_018 cap.
    rerender(
      <EmailOtpSheet
        open={true}
        tenantCode="pk-alpha"
        initialEmail="capped@example.vn"
        onSendOtp={onSendOtp}
        onVerified={jest.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: /Gửi mã xác minh/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('24 giờ');
    expect(screen.getByRole('button', { name: /5 lần\/24 giờ/i })).toBeDisabled();
  });

  it('preserves long 429 cooldowns across retries, sheet reopens, and backgrounded tabs, and falls back to default cooldown when retryAfterSeconds is missing', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-20T10:00:00.000Z'));
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });

    const onSendOtp = jest
      .fn()
      .mockResolvedValueOnce({
        email: 'burst@example.vn',
        expiresInSeconds: 300,
        resendCooldownSeconds: 60,
      })
      .mockRejectedValueOnce(
        new CustomerAuthApiError({
          status: 429,
          errorCode: 'SYS_001',
          message: 'Bạn đã thực hiện quá nhiều yêu cầu. Vui lòng thử lại sau 240 giây.',
          retryAfterSeconds: 240,
        })
      )
      .mockRejectedValueOnce(
        new CustomerAuthApiError({
          status: 429,
          errorCode: 'AUTH_017',
          message: 'Vui lòng chờ một chút trước khi yêu cầu mã xác thực mới.',
        })
      );

    const { rerender } = render(
      <EmailOtpSheet
        open={true}
        tenantCode="pk-alpha"
        initialEmail="burst@example.vn"
        onSendOtp={onSendOtp}
        onVerified={jest.fn()}
      />
    );

    // First send succeeds with 60s cooldown.
    await user.click(screen.getByRole('button', { name: /Gửi mã xác minh/i }));
    await screen.findByLabelText(/Mã xác minh/i);
    expect(screen.getByRole('button', { name: /Gửi lại mã sau 60 giây/i })).toBeDisabled();

    // Advance 60s so resend unlocks, then trigger a 240s BFF rate-limit 429.
    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    await user.click(screen.getByRole('button', { name: 'Gửi lại mã xác minh' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('240 giây');
    expect(screen.getByRole('button', { name: /Gửi lại mã sau 240 giây/i })).toBeDisabled();

    // Simulate a backgrounded tab jumping ahead 100s without firing every interval tick.
    act(() => {
      jest.setSystemTime(Date.now() + 100_000);
      window.dispatchEvent(new Event('focus'));
    });
    expect(screen.getByRole('button', { name: /Gửi lại mã sau 140 giây/i })).toBeDisabled();

    // Close and reopen the sheet; remaining 140s cooldown must still be enforced.
    rerender(
      <EmailOtpSheet
        open={false}
        tenantCode="pk-alpha"
        initialEmail="burst@example.vn"
        onSendOtp={onSendOtp}
        onVerified={jest.fn()}
      />
    );
    rerender(
      <EmailOtpSheet
        open={true}
        tenantCode="pk-alpha"
        initialEmail="burst@example.vn"
        onSendOtp={onSendOtp}
        onVerified={jest.fn()}
      />
    );
    expect(screen.getByRole('button', { name: /Gửi lại mã sau 140 giây/i })).toBeDisabled();

    // Editing to a new email clears the cooldown and a 429 without retryAfterSeconds falls back to 60s.
    const emailInput = screen.getByLabelText('Email nhận mã');
    await user.clear(emailInput);
    await user.type(emailInput, 'fallback429@example.vn');
    const sendButton = screen.getByRole('button', { name: 'Gửi mã xác minh' });
    expect(sendButton).toBeEnabled();

    await user.click(sendButton);
    expect(await screen.findByRole('button', { name: /Gửi lại mã sau 60 giây/i })).toBeDisabled();
  });

  it('fails closed on 503 without calling onVerified or burning attempts', async () => {
    const user = userEvent.setup();
    const onVerified = jest.fn();

    const onSendOtp = jest.fn().mockResolvedValue({
      email: 'guest@example.vn',
      expiresInSeconds: 300,
      resendCooldownSeconds: 60,
    });
    const onVerifyOtp = jest.fn().mockRejectedValue(
      new CustomerAuthApiError({
        status: 503,
        errorCode: 'AUTH_011',
        message: CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE,
      })
    );

    render(
      <EmailOtpSheet
        open={true}
        tenantCode="pk-alpha"
        initialEmail="guest@example.vn"
        onSendOtp={onSendOtp}
        onVerifyOtp={onVerifyOtp}
        onVerified={onVerified}
      />
    );

    await user.click(screen.getByRole('button', { name: /Gửi mã xác minh/i }));
    await user.type(await screen.findByLabelText(/Mã xác minh/i), '123456');
    await user.click(screen.getByRole('button', { name: 'Xác nhận mã' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE);
    expect(onVerified).not.toHaveBeenCalled();
    expect(screen.getByText(/còn 3 lần/i)).toBeInTheDocument();
  });

  it('supports inline Widget presentation, locked email, email switching, and Escape close in modal mode', async () => {
    const user = userEvent.setup();
    const onClose = jest.fn();
    const onSendOtp = jest.fn().mockResolvedValue({
      email: 'guest@example.vn',
      expiresInSeconds: 300,
      resendCooldownSeconds: 60,
    });

    const { rerender } = render(
      <EmailOtpSheet
        open={true}
        tenantCode="pk-alpha"
        presentation="inline"
        purpose="qr_reveal"
        initialEmail="locked@example.vn"
        emailLocked={true}
        onSendOtp={onSendOtp}
        onVerified={jest.fn()}
      />
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Xác minh để hiện mã QR' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email nhận mã')).toHaveAttribute('readonly');

    await user.click(screen.getByRole('button', { name: /Gửi mã xác minh/i }));
    await screen.findByLabelText(/Mã xác minh/i);
    expect(screen.queryByRole('button', { name: 'Đổi email' })).not.toBeInTheDocument();

    // Switch to modal with unlocked email -> supports Đổi email and Escape close
    rerender(<EmailOtpSheet open={false} tenantCode="pk-alpha" onVerified={jest.fn()} />);
    rerender(
      <EmailOtpSheet
        open={true}
        tenantCode="pk-alpha"
        presentation="modal"
        initialEmail="guest@example.vn"
        emailLocked={false}
        onSendOtp={onSendOtp}
        onClose={onClose}
        onVerified={jest.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: /Gửi mã xác minh/i }));
    await screen.findByLabelText(/Mã xác minh/i);
    await user.click(screen.getByRole('button', { name: 'Đổi email' }));

    // Same email keeps cooldown active, while editing to a new email enables immediate send.
    expect(screen.getByRole('button', { name: /Gửi lại mã sau 60 giây/i })).toBeDisabled();
    const emailInput = screen.getByLabelText('Email nhận mã');
    await user.clear(emailInput);
    await user.type(emailInput, 'corrected@example.vn');
    expect(screen.getByRole('button', { name: 'Gửi mã xác minh' })).toBeEnabled();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps UI copy identical regardless of new vs returning email and handles AUTH_014, short OTP, and unexpected errors', async () => {
    const user = userEvent.setup();
    const onSendOtp = jest
      .fn()
      .mockResolvedValueOnce({
        email: 'new@example.vn',
        expiresInSeconds: 300,
        resendCooldownSeconds: 60,
      })
      .mockResolvedValueOnce({
        email: 'existing@example.vn',
        expiresInSeconds: 300,
        resendCooldownSeconds: 60,
      });

    const onVerifyOtp = jest
      .fn()
      .mockRejectedValueOnce(
        new CustomerAuthApiError({
          status: 400,
          errorCode: 'AUTH_014',
          message: 'Mã xác thực đã hết hạn. Vui lòng yêu cầu mã mới.',
        })
      )
      .mockRejectedValueOnce(new Error('Unexpected'));

    const { rerender } = render(
      <EmailOtpSheet
        open={true}
        tenantCode="pk-alpha"
        purpose="account"
        initialEmail="new@example.vn"
        onSendOtp={onSendOtp}
        onVerifyOtp={onVerifyOtp}
        onVerified={jest.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: /Gửi mã xác minh/i }));
    await screen.findByLabelText(/Mã xác minh/i);
    const newUserCopy = screen.getByRole('dialog').textContent;

    // Short OTP rejected locally without calling verify
    await user.type(screen.getByLabelText(/Mã xác minh/i), '123');
    await user.click(screen.getByRole('button', { name: 'Xác nhận mã' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Mã xác minh phải gồm đúng 6 chữ số.');
    expect(onVerifyOtp).not.toHaveBeenCalled();

    // Server AUTH_014 expires the form immediately
    await user.type(screen.getByLabelText(/Mã xác minh/i), '456');
    await user.click(screen.getByRole('button', { name: 'Xác nhận mã' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Mã xác thực đã hết hạn. Vui lòng yêu cầu mã mới.'
    );
    expect(screen.getByRole('button', { name: 'Xác nhận mã' })).toBeDisabled();

    // Returning user sees identical copy (never varies on existingUser)
    rerender(<EmailOtpSheet open={false} tenantCode="pk-alpha" onVerified={jest.fn()} />);
    rerender(
      <EmailOtpSheet
        open={true}
        tenantCode="pk-alpha"
        purpose="account"
        initialEmail="existing@example.vn"
        onSendOtp={onSendOtp}
        onVerifyOtp={onVerifyOtp}
        onVerified={jest.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: /Gửi mã xác minh/i }));
    await screen.findByLabelText(/Mã xác minh/i);
    const returningUserCopy = screen
      .getByRole('dialog')
      .textContent?.replace('existing@example.vn', 'new@example.vn');
    expect(returningUserCopy).toBe(newUserCopy);

    // Non-CustomerAuthApiError during verify falls back to fail-closed message
    await user.type(screen.getByLabelText(/Mã xác minh/i), '123456');
    await user.click(screen.getByRole('button', { name: 'Xác nhận mã' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE);
  });

  it('traps focus in modal mode, moves focus to OTP input on step transition, and restores focus on Escape', async () => {
    const user = userEvent.setup();
    const onSendOtp = jest.fn().mockResolvedValue({
      email: 'focus@example.vn',
      expiresInSeconds: 300,
      resendCooldownSeconds: 60,
    });

    function ModalOtpHarness() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Mở xác minh email
          </button>
          <button type="button">Nút bên ngoài OTP</button>
          <EmailOtpSheet
            open={open}
            tenantCode="pk-alpha"
            presentation="modal"
            initialEmail="focus@example.vn"
            onClose={() => setOpen(false)}
            onSendOtp={onSendOtp}
            onVerifyOtp={jest.fn()}
            onVerified={jest.fn()}
          />
        </div>
      );
    }

    render(<ModalOtpHarness />);

    const trigger = screen.getByRole('button', { name: 'Mở xác minh email' });
    const outsideButton = screen.getByRole('button', { name: 'Nút bên ngoài OTP' });
    await user.click(trigger);

    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-labelledby')).toBeTruthy();
    expect(dialog.getAttribute('aria-describedby')).toBeTruthy();

    // Tab stays contained within the modal sheet.
    for (let i = 0; i < 4; i += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).not.toBe(outsideButton);
    }

    // Advancing from email step to verification step moves focus to the OTP code input.
    await user.click(screen.getByRole('button', { name: /Gửi mã xác minh/i }));
    const otpInput = await screen.findByLabelText(/Mã xác minh \(6 chữ số\)/i);
    await waitFor(() => {
      expect(document.activeElement).toBe(otpInput);
    });

    // Escape closes the modal and restores focus to the trigger.
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(document.activeElement).toBe(trigger);
  });

  it('preserves inline role="region" without modal dialog wrapper outside modal mode', () => {
    render(
      <EmailOtpSheet
        open={true}
        tenantCode="pk-alpha"
        presentation="inline"
        onSendOtp={jest.fn()}
        onVerifyOtp={jest.fn()}
        onVerified={jest.fn()}
      />
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const region = screen.getByRole('region');
    expect(region.getAttribute('aria-labelledby')).toBeTruthy();
  });

  it('hides decorative ShieldCheck, inline X, and RefreshCw icons from assistive technology', async () => {
    const user = userEvent.setup();
    const onSendOtp = jest.fn().mockResolvedValue({
      email: 'guest@example.vn',
      expiresInSeconds: 300,
      resendCooldownSeconds: 60,
    });

    const { rerender } = render(
      <EmailOtpSheet
        open={true}
        tenantCode="pk-alpha"
        presentation="inline"
        initialEmail="guest@example.vn"
        onClose={jest.fn()}
        onSendOtp={onSendOtp}
        onVerifyOtp={jest.fn()}
        onVerified={jest.fn()}
      />
    );

    const region = screen.getByRole('region');
    const heading = screen.getByRole('heading', { level: 2 });
    const shieldIcon = heading.parentElement?.querySelector('svg');
    expect(shieldIcon).not.toBeNull();
    expect(shieldIcon).toHaveAttribute('aria-hidden', 'true');

    const closeButton = screen.getByRole('button', { name: 'Đóng' });
    const inlineCloseIcon = closeButton.querySelector('svg');
    expect(inlineCloseIcon).not.toBeNull();
    expect(inlineCloseIcon).toHaveAttribute('aria-hidden', 'true');

    const emailStepSvgs = Array.from(region.querySelectorAll('svg'));
    expect(emailStepSvgs.length).toBeGreaterThanOrEqual(3);
    for (const svg of emailStepSvgs) {
      expect(svg).toHaveAttribute('aria-hidden', 'true');
    }

    await user.click(screen.getByRole('button', { name: /Gửi mã xác minh/i }));
    await screen.findByLabelText(/Mã xác minh/i);

    const resendButton = screen.getByRole('button', { name: /Gửi lại mã sau 60 giây/i });
    const refreshIcon = resendButton.querySelector('svg');
    expect(refreshIcon).not.toBeNull();
    expect(refreshIcon).toHaveAttribute('aria-hidden', 'true');

    const verifyStepSvgs = Array.from(region.querySelectorAll('svg'));
    expect(verifyStepSvgs.length).toBeGreaterThanOrEqual(4);
    for (const svg of verifyStepSvgs) {
      expect(svg).toHaveAttribute('aria-hidden', 'true');
    }

    // Verify modal mode preserves aria-hidden="true" on ShieldCheck and DialogCloseButton X.
    rerender(
      <EmailOtpSheet
        open={true}
        tenantCode="pk-alpha"
        presentation="modal"
        initialEmail="guest@example.vn"
        onClose={jest.fn()}
        onSendOtp={onSendOtp}
        onVerifyOtp={jest.fn()}
        onVerified={jest.fn()}
      />
    );
    const dialog = screen.getByRole('dialog');
    const modalSvgs = Array.from(dialog.querySelectorAll('svg'));
    expect(modalSvgs.length).toBeGreaterThanOrEqual(2);
    for (const svg of modalSvgs) {
      expect(svg).toHaveAttribute('aria-hidden', 'true');
    }
  });
});
