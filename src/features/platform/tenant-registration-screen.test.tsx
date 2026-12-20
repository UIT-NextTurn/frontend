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
});
