import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { LiveAnnouncerProvider } from '@/components/ui/live-announcer';
import { notifyPortalSessionExpired } from '@/features/auth/portal-session-guard';

import { TenantProvisioningModal } from './tenant-provisioning-modal';

jest.mock('@/features/auth/portal-session-guard', () => {
  const actual = jest.requireActual('@/features/auth/portal-session-guard');
  return {
    ...actual,
    notifyPortalSessionExpired: jest.fn(),
  };
});

describe('TenantProvisioningModal', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.mocked(notifyPortalSessionExpired).mockClear();
  });

  it('stays quiet while typing and announces one assertive summary via LiveAnnouncerProvider on failed submit without per-field role="alert"', async () => {
    const user = userEvent.setup();

    render(
      <LiveAnnouncerProvider>
        <TenantProvisioningModal onClose={jest.fn()} onSuccess={jest.fn()} />
      </LiveAnnouncerProvider>
    );

    const assertiveRegion = screen.getByRole('alert');
    expect(assertiveRegion).toHaveAttribute('data-live-announcer', 'assertive');
    expect(assertiveRegion).toHaveTextContent('');

    // Typing invalid values into identity and quota fields produces zero assertive alerts before submit.
    await user.type(screen.getByLabelText('Mã cơ sở *'), 'INVALID CODE!');
    fireEvent.change(screen.getByLabelText('Nhân sự tối đa (>= 1)'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('Vé mỗi ngày'), { target: { value: '0' } });
    fireEvent.change(screen.getByLabelText('Số dịch vụ'), { target: { value: '-2' } });
    fireEvent.change(screen.getByLabelText('Lịch hẹn tương lai'), { target: { value: '0' } });

    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(assertiveRegion).toHaveTextContent('');

    // Blurring a touched field shows its inline error via aria-describedby without emitting an alert.
    fireEvent.blur(screen.getByLabelText('Nhân sự tối đa (>= 1)'));
    await waitFor(() => {
      expect(screen.getByText('Hạn ngạch nhân sự phải >= 1.')).toBeInTheDocument();
    });
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(assertiveRegion).toHaveTextContent('');

    // Submitting invalid form emits one concise assertive summary with error count and first error.
    fireEvent.click(screen.getByRole('button', { name: 'Tạo cơ sở' }));

    await waitFor(() => {
      expect(screen.getByText('Hạn ngạch nhân sự phải >= 1.')).toBeInTheDocument();
      expect(screen.getAllByText('Phải là số nguyên >= 1 hoặc chọn Không giới hạn.')).toHaveLength(
        3
      );
      expect(assertiveRegion.textContent).toMatch(/^Có \d+ lỗi cần kiểm tra: .+/);
    });

    // Only the root LiveAnnouncer assertive region has role="alert"; individual fields are non-live.
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('region', { name: /Có \d+ lỗi cần kiểm tra/ })).toBeInTheDocument();

    for (const labelText of [
      'Nhân sự tối đa (>= 1)',
      'Vé mỗi ngày',
      'Số dịch vụ',
      'Lịch hẹn tương lai',
    ]) {
      const input = screen.getByLabelText(labelText);
      expect(input).toHaveAttribute('aria-invalid', 'true');
      const describedBy = input.getAttribute('aria-describedby');
      expect(describedBy).toBeTruthy();
      const errorNode = document.getElementById(describedBy!);
      expect(errorNode).toBeInTheDocument();
      expect(errorNode).not.toHaveAttribute('role');
    }

    const tenantNameInput = screen.getByLabelText('Tên cơ sở *');
    expect(tenantNameInput).toHaveAttribute('aria-invalid', 'true');
    expect(tenantNameInput).toHaveAttribute('aria-required', 'true');
    const tenantNameErrorId = tenantNameInput.getAttribute('aria-describedby');
    expect(tenantNameErrorId).toBeTruthy();
    const tenantNameErrorNode = document.getElementById(tenantNameErrorId!);
    expect(tenantNameErrorNode).toBeInTheDocument();
    expect(tenantNameErrorNode).not.toHaveAttribute('role');

    // Submitting a second time with identical invalid inputs triggers a distinct announcement.
    const firstAnnouncement = assertiveRegion.textContent;
    fireEvent.click(screen.getByRole('button', { name: 'Tạo cơ sở' }));

    await waitFor(() => {
      expect(assertiveRegion.textContent).not.toBe(firstAnnouncement);
    });
    expect(assertiveRegion.textContent).toContain(firstAnnouncement!);
  });

  it('toggles unlimited on and off while preserving the prior finite quota and submits -1', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { tenantCode: 'pk-beta' } }), {
        status: 201,
      })
    );
    const onSuccess = jest.fn();

    render(<TenantProvisioningModal onClose={jest.fn()} onSuccess={onSuccess} />);

    // Customize finite value to 750, toggle unlimited on, then off -> restores 750.
    const dailyInput = screen.getByLabelText('Vé mỗi ngày');
    fireEvent.change(dailyInput, { target: { value: '750' } });

    const dailyToggle = screen.getByLabelText('Không giới hạn Vé mỗi ngày');
    fireEvent.click(dailyToggle);
    expect(screen.queryByLabelText('Vé mỗi ngày')).not.toBeInTheDocument();

    fireEvent.click(dailyToggle);
    expect(screen.getByLabelText('Vé mỗi ngày')).toHaveValue(750);

    // Toggle maxServices unlimited and keep it unlimited for submission.
    const servicesToggle = screen.getByLabelText('Không giới hạn Số dịch vụ');
    fireEvent.click(servicesToggle);
    expect(screen.queryByLabelText('Số dịch vụ')).not.toBeInTheDocument();

    // Fill required identity fields and submit.
    fireEvent.change(screen.getByLabelText('Tên cơ sở *'), {
      target: { value: 'Phòng khám Beta' },
    });
    fireEvent.change(screen.getByLabelText('Mã cơ sở *'), { target: { value: 'pk-beta' } });
    fireEvent.change(screen.getByLabelText('Số điện thoại *'), {
      target: { value: '0912345678' },
    });
    fireEvent.change(screen.getByLabelText('Email quản trị *'), {
      target: { value: 'admin@beta.vn' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Tạo cơ sở' }));

    await waitFor(() => {
      expect(onSuccess).toHaveBeenCalledWith('pk-beta');
    });

    const requestBody = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body)) as {
      quotas: { dailyTicketQuota: number; maxServices: number };
    };
    expect(requestBody.quotas.dailyTicketQuota).toBe(750);
    expect(requestBody.quotas.maxServices).toBe(-1);
  });

  it('closes on Escape when idle', async () => {
    const user = userEvent.setup();
    const onClose = jest.fn();

    render(<TenantProvisioningModal onClose={onClose} onSuccess={jest.fn()} />);
    expect(screen.getByRole('dialog', { name: 'Tạo cơ sở trực tiếp' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('moves focus to the first invalid quota input when identity fields are valid', async () => {
    render(<TenantProvisioningModal onClose={jest.fn()} onSuccess={jest.fn()} />);

    fireEvent.change(screen.getByLabelText('Tên cơ sở *'), {
      target: { value: 'Phòng khám Gamma' },
    });
    fireEvent.change(screen.getByLabelText('Mã cơ sở *'), { target: { value: 'pk-gamma' } });
    fireEvent.change(screen.getByLabelText('Số điện thoại *'), {
      target: { value: '0912345678' },
    });
    fireEvent.change(screen.getByLabelText('Email quản trị *'), {
      target: { value: 'admin@gamma.vn' },
    });

    const dailyInput = screen.getByLabelText('Vé mỗi ngày');
    fireEvent.change(dailyInput, { target: { value: '0' } });

    fireEvent.click(screen.getByRole('button', { name: 'Tạo cơ sở' }));

    await waitFor(() => {
      expect(dailyInput).toHaveAttribute('aria-invalid', 'true');
      expect(dailyInput).toHaveFocus();
    });
  });

  it('notifies PortalSessionGuard on HTTP 401 with empty body without rendering a form alert', async () => {
    const notifySpy = jest.mocked(notifyPortalSessionExpired);
    const onSuccess = jest.fn();
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(new Response(null, { status: 401 }));

    render(<TenantProvisioningModal onClose={jest.fn()} onSuccess={onSuccess} />);

    fireEvent.change(screen.getByLabelText('Tên cơ sở *'), {
      target: { value: 'Phòng khám Delta' },
    });
    fireEvent.change(screen.getByLabelText('Mã cơ sở *'), { target: { value: 'pk-delta' } });
    fireEvent.change(screen.getByLabelText('Số điện thoại *'), {
      target: { value: '0912345678' },
    });
    fireEvent.change(screen.getByLabelText('Email quản trị *'), {
      target: { value: 'admin@delta.vn' },
    });

    const submitButton = screen.getByRole('button', { name: 'Tạo cơ sở' });
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(notifySpy).toHaveBeenCalledTimes(1);
    });

    expect(onSuccess).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(submitButton).toBeEnabled();
  });
});
