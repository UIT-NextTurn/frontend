import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { LiveAnnouncerProvider } from '@/components/ui/live-announcer';
import { notifyPortalSessionExpired } from '@/features/auth/portal-session-guard';

import type { TenantMonitoringRow } from './tenant.types';
import { TenantQuotaDrawer } from './tenant-quota-drawer';

jest.mock('@/features/auth/portal-session-guard', () => {
  const actual = jest.requireActual('@/features/auth/portal-session-guard');
  return {
    ...actual,
    notifyPortalSessionExpired: jest.fn(),
  };
});

function makeTenant(overrides: Partial<TenantMonitoringRow> = {}): TenantMonitoringRow {
  return {
    id: 't-1',
    tenantCode: 'pk-alpha',
    tenantName: 'Phòng khám Alpha',
    status: 'ACTIVE',
    activeStaffCount: 12,
    todayTicketsCount: 50,
    quotas: {
      maxStaffs: 20,
      dailyTicketQuota: 500,
      maxServices: -1,
      maxAppointments: 1000,
    },
    ...overrides,
  };
}

describe('TenantQuotaDrawer', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.mocked(notifyPortalSessionExpired).mockClear();
  });

  it('toggles unlimited (-1) and restores last finite value or Standard Quota when loaded as -1', () => {
    render(
      <TenantQuotaDrawer
        tenant={makeTenant()}
        onClose={jest.fn()}
        onUpdated={jest.fn()}
        onRefetchTenant={jest.fn(async () => null)}
      />
    );

    // dailyTicketQuota starts at 500 -> toggle unlimited -> toggle back restores 500
    const dailyCheckbox = screen.getByLabelText('Không giới hạn Hạn ngạch phiếu thứ tự mỗi ngày');
    fireEvent.click(dailyCheckbox);
    expect(screen.queryByLabelText('Hạn ngạch phiếu thứ tự mỗi ngày')).not.toBeInTheDocument();
    fireEvent.click(dailyCheckbox);
    expect(screen.getByLabelText('Hạn ngạch phiếu thứ tự mỗi ngày')).toHaveValue(500);

    // maxServices started at -1 -> toggle off restores Standard Quota (100)
    const servicesCheckbox = screen.getByLabelText('Không giới hạn Hạn ngạch dịch vụ');
    fireEvent.click(servicesCheckbox);
    expect(screen.getByLabelText('Hạn ngạch dịch vụ')).toHaveValue(100);
  });

  it('renders read-only notice for SUSPENDED and dashes for PENDING_APPROVAL', () => {
    const { rerender } = render(
      <TenantQuotaDrawer
        tenant={makeTenant({ status: 'SUSPENDED' })}
        onClose={jest.fn()}
        onUpdated={jest.fn()}
        onRefetchTenant={jest.fn(async () => null)}
      />
    );
    expect(
      screen.getByText('Cơ sở đang tạm ngưng. Kích hoạt cơ sở trước khi điều chỉnh hạn ngạch.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lưu hạn ngạch' })).not.toBeInTheDocument();

    rerender(
      <TenantQuotaDrawer
        tenant={makeTenant({ status: 'PENDING_APPROVAL' })}
        onClose={jest.fn()}
        onUpdated={jest.fn()}
        onRefetchTenant={jest.fn(async () => null)}
      />
    );
    expect(screen.getAllByText('-').length).toBeGreaterThanOrEqual(4);
  });

  it('maps TENANT_012 inline under maxStaffs and SYS_005 retryable banner with support notice on repeat', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'TENANT_012' }), { status: 400 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'SYS_005' }), { status: 500 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'SYS_005' }), { status: 500 })
      );

    render(
      <TenantQuotaDrawer
        tenant={makeTenant()}
        onClose={jest.fn()}
        onUpdated={jest.fn()}
        onRefetchTenant={jest.fn(async () => null)}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Lưu hạn ngạch' }));
    await waitFor(() => {
      expect(
        screen.getByText('Không thể đặt hạn ngạch nhân sự thấp hơn 12 nhân sự đang hoạt động.')
      ).toBeInTheDocument();
    });

    // First SYS_005
    fireEvent.click(screen.getByRole('button', { name: 'Lưu hạn ngạch' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Thử lại' })).toBeInTheDocument();
    });

    // Second SYS_005 -> adds Liên hệ hỗ trợ kỹ thuật.
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    await waitFor(() => {
      expect(screen.getByText(/Liên hệ hỗ trợ kỹ thuật\./)).toBeInTheDocument();
    });
  });

  it('moves focus to the first invalid quota input on failed submission', async () => {
    render(
      <TenantQuotaDrawer
        tenant={makeTenant()}
        onClose={jest.fn()}
        onUpdated={jest.fn()}
        onRefetchTenant={jest.fn(async () => null)}
      />
    );

    const dailyInput = screen.getByLabelText('Hạn ngạch phiếu thứ tự mỗi ngày');
    fireEvent.change(dailyInput, { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu hạn ngạch' }));

    await waitFor(() => {
      expect(dailyInput).toHaveAttribute('aria-invalid', 'true');
      expect(dailyInput).toHaveFocus();
    });
  });

  it('announces client validation errors via LiveAnnouncerProvider on invalid quota submit without per-field role="alert"', async () => {
    render(
      <LiveAnnouncerProvider>
        <TenantQuotaDrawer
          tenant={makeTenant()}
          onClose={jest.fn()}
          onUpdated={jest.fn()}
          onRefetchTenant={jest.fn(async () => null)}
        />
      </LiveAnnouncerProvider>
    );

    const maxStaffsInput = screen.getByLabelText('Hạn ngạch nhân sự tối đa');
    fireEvent.change(maxStaffsInput, { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu hạn ngạch' }));

    const assertiveRegion = screen.getByRole('alert');
    await waitFor(() => {
      expect(assertiveRegion.textContent).toMatch(/^Có 1 lỗi cần kiểm tra: .+/);
    });

    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(maxStaffsInput).toHaveAttribute('aria-invalid', 'true');
    const errorId = maxStaffsInput.getAttribute('aria-describedby');
    expect(errorId).toBeTruthy();
    expect(document.getElementById(errorId!)).not.toHaveAttribute('role');
  });

  it('notifies PortalSessionGuard on HTTP 401 with empty body without rendering an error alert', async () => {
    const notifySpy = jest.mocked(notifyPortalSessionExpired);
    const onUpdated = jest.fn();
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(new Response(null, { status: 401 }));

    render(
      <TenantQuotaDrawer
        tenant={makeTenant()}
        onClose={jest.fn()}
        onUpdated={onUpdated}
        onRefetchTenant={jest.fn(async () => null)}
      />
    );

    const submitButton = screen.getByRole('button', { name: 'Lưu hạn ngạch' });
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(notifySpy).toHaveBeenCalledTimes(1);
    });

    expect(onUpdated).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(submitButton).toBeEnabled();
  });
});
