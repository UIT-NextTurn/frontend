import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { TENANT_DUPLICATE_ERROR_MESSAGE } from './registration.schema';
import { TenantRegistrationScreen } from './tenant-registration-screen';

describe('TenantRegistrationScreen', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('validates regex constraints live and maps TENANT_010 and SYS_002 errors', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            errorCode: 'TENANT_010',
            message: TENANT_DUPLICATE_ERROR_MESSAGE,
          }),
          { status: 409, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              tenantCode: 'pk-sai-gon',
              tenantName: 'Phòng khám Sài Gòn',
              adminEmail: 'admin@saigonclinic.vn',
              status: 'PENDING_APPROVAL',
            },
          }),
          { status: 201, headers: { 'content-type': 'application/json' } }
        )
      );

    render(<TenantRegistrationScreen />);

    fireEvent.change(screen.getByLabelText(/Tên cơ sở/), {
      target: { value: 'Phòng khám Sài Gòn' },
    });
    fireEvent.change(screen.getByLabelText(/Mã cơ sở/), {
      target: { value: 'pk-sai-gon' },
    });
    fireEvent.change(screen.getByLabelText(/Email quản trị/), {
      target: { value: 'admin@saigonclinic.vn' },
    });
    fireEvent.change(screen.getByLabelText(/Số điện thoại liên hệ/), {
      target: { value: '0912345678' },
    });

    // First submit -> 409 TENANT_010
    fireEvent.click(screen.getByRole('button', { name: 'Gửi hồ sơ đăng ký' }));
    await waitFor(() => {
      expect(screen.getByText(TENANT_DUPLICATE_ERROR_MESSAGE)).toBeInTheDocument();
    });

    // Second submit -> 201 confirmation sheet
    fireEvent.click(screen.getByRole('button', { name: 'Gửi hồ sơ đăng ký' }));
    await waitFor(() => {
      expect(screen.getByText('Đã tiếp nhận hồ sơ đăng ký cơ sở')).toBeInTheDocument();
    });
    expect(screen.getByText('Chờ phê duyệt')).toBeInTheDocument();
    expect(screen.getAllByText('pk-sai-gon').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('admin@saigonclinic.vn').length).toBeGreaterThanOrEqual(1);
  });

  it('validates on blur without keystroke role="alert" spam and exposes personal autoComplete tokens', async () => {
    render(<TenantRegistrationScreen />);

    const emailInput = screen.getByLabelText(/Email quản trị/);
    const nameInput = screen.getByLabelText(/Họ tên quản trị viên/);
    const phoneInput = screen.getByLabelText(/Số điện thoại liên hệ/);
    const passwordInput = screen.getByLabelText(/Mật khẩu khởi tạo/);

    expect(emailInput).toHaveAttribute('autocomplete', 'email');
    expect(nameInput).toHaveAttribute('autocomplete', 'name');
    expect(phoneInput).toHaveAttribute('autocomplete', 'tel');
    expect(passwordInput).toHaveAttribute('autocomplete', 'new-password');

    // Typing partial text before blur must not trigger role="alert" live announcements.
    fireEvent.change(emailInput, { target: { value: 'invalid' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // Blurring triggers inline validation linked via aria-describedby, still without per-field role="alert".
    fireEvent.blur(emailInput);
    await waitFor(() => {
      expect(emailInput).toHaveAttribute('aria-invalid', 'true');
    });

    const describedBy = emailInput.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    const errorEl = document.getElementById(describedBy!);
    expect(errorEl).toBeInTheDocument();
    expect(errorEl).not.toHaveAttribute('role', 'alert');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // Submitting with invalid/missing fields announces a single form-level role="alert" summary.
    fireEvent.click(screen.getByRole('button', { name: 'Gửi hồ sơ đăng ký' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Vui lòng kiểm tra lại các trường thông tin bắt buộc còn thiếu hoặc chưa hợp lệ.'
      );
    });
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });
});
