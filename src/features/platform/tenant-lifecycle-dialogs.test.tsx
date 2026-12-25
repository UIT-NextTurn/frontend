import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import type { TenantMonitoringRow } from '@/features/platform/tenant.types';

import {
  ConfirmStatusDialog,
  DeleteTenantDialog,
  RejectTenantDialog,
  TenantDetailDrawer,
} from './tenant-lifecycle-dialogs';

const MOCK_TENANT: TenantMonitoringRow = {
  id: 't-1',
  tenantCode: 'pk-alpha',
  tenantName: 'Phòng khám Alpha',
  adminEmail: 'admin@alpha.vn',
  phoneNumber: '0912345678',
  status: 'ACTIVE',
  activeStaffCount: 4,
  todayTicketsCount: 12,
  quotas: {
    maxStaffs: 20,
    dailyTicketQuota: 500,
    maxServices: 20,
    maxAppointments: 1000,
  },
  createdAt: '2026-12-20T08:00:00Z',
  updatedAt: '2026-12-20T08:00:00Z',
};

type OverlayKind = 'detail' | 'reject' | 'delete' | 'suspend' | null;

function PlatformOverlaysHarness({ isBusy = false }: { isBusy?: boolean }) {
  const [activeOverlay, setActiveOverlay] = useState<OverlayKind>(null);

  return (
    <div>
      <Button type="button" onClick={() => setActiveOverlay('detail')}>
        Mở chi tiết cơ sở
      </Button>
      <Button type="button" onClick={() => setActiveOverlay('reject')}>
        Mở từ chối cơ sở
      </Button>
      <Button type="button" onClick={() => setActiveOverlay('delete')}>
        Mở xóa cơ sở
      </Button>
      <Button type="button" onClick={() => setActiveOverlay('suspend')}>
        Mở tạm ngưng cơ sở
      </Button>
      <Button type="button">Nút ngoài nền tảng</Button>

      {activeOverlay === 'detail' ? (
        <TenantDetailDrawer
          tenant={MOCK_TENANT}
          isBusy={isBusy}
          onClose={() => setActiveOverlay(null)}
          onApprove={jest.fn()}
          onOpenReject={jest.fn()}
          onOpenQuotas={jest.fn()}
          onOpenSuspend={jest.fn()}
          onOpenActivate={jest.fn()}
          onOpenDelete={jest.fn()}
        />
      ) : null}

      {activeOverlay === 'reject' ? (
        <RejectTenantDialog
          tenant={MOCK_TENANT}
          isBusy={isBusy}
          serverError={null}
          onClose={() => setActiveOverlay(null)}
          onConfirm={jest.fn()}
        />
      ) : null}

      {activeOverlay === 'delete' ? (
        <DeleteTenantDialog
          tenant={MOCK_TENANT}
          isBusy={isBusy}
          conflictTenants016={false}
          errorMessage={null}
          onClose={() => setActiveOverlay(null)}
          onConfirmDelete={jest.fn()}
          onSwitchToSuspend={jest.fn()}
        />
      ) : null}

      {activeOverlay === 'suspend' ? (
        <ConfirmStatusDialog
          mode="suspend"
          tenant={MOCK_TENANT}
          isBusy={isBusy}
          errorMessage={null}
          onClose={() => setActiveOverlay(null)}
          onConfirm={jest.fn()}
        />
      ) : null}
    </div>
  );
}

describe('Platform tenant lifecycle dialogs keyboard accessibility', () => {
  it.each([
    {
      triggerLabel: 'Mở chi tiết cơ sở',
      role: 'dialog' as const,
      name: 'Phòng khám Alpha',
    },
    {
      triggerLabel: 'Mở từ chối cơ sở',
      role: 'dialog' as const,
      name: 'Từ chối hồ sơ cơ sở',
    },
    {
      triggerLabel: 'Mở xóa cơ sở',
      role: 'alertdialog' as const,
      name: 'Xóa cơ sở',
    },
    {
      triggerLabel: 'Mở tạm ngưng cơ sở',
      role: 'alertdialog' as const,
      name: 'Tạm ngưng hoạt động cơ sở',
    },
  ])(
    'traps Tab focus, exposes aria-labelledby/aria-describedby, dismisses on Escape, and restores focus for $name',
    async ({ triggerLabel, role, name }) => {
      const user = userEvent.setup();
      render(<PlatformOverlaysHarness />);

      const trigger = screen.getByRole('button', { name: triggerLabel });
      const outsideButton = screen.getByRole('button', { name: 'Nút ngoài nền tảng' });

      await user.click(trigger);

      const overlay = screen.getByRole(role, { name });
      expect(overlay).toBeInTheDocument();
      expect(overlay.getAttribute('aria-labelledby')).toBeTruthy();
      expect(overlay.getAttribute('aria-describedby')).toBeTruthy();

      for (let i = 0; i < 4; i += 1) {
        await user.tab();
        expect(overlay.contains(document.activeElement)).toBe(true);
        expect(document.activeElement).not.toBe(outsideButton);
      }

      await user.keyboard('{Escape}');
      await waitFor(() => {
        expect(screen.queryByRole(role, { name })).not.toBeInTheDocument();
      });
      expect(document.activeElement).toBe(trigger);
    }
  );

  it('blocks Escape dismissal on DeleteTenantDialog while isBusy is true', async () => {
    const user = userEvent.setup();
    render(<PlatformOverlaysHarness isBusy />);

    await user.click(screen.getByRole('button', { name: 'Mở xóa cơ sở' }));
    expect(screen.getByRole('alertdialog', { name: 'Xóa cơ sở' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.getByRole('alertdialog', { name: 'Xóa cơ sở' })).toBeInTheDocument();
  });

  it('wires aria-required, aria-invalid, and aria-describedby on RejectTenantDialog for local and server errors', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <RejectTenantDialog
        tenant={MOCK_TENANT}
        isBusy={false}
        serverError={null}
        onClose={jest.fn()}
        onConfirm={jest.fn()}
      />
    );

    const textarea = screen.getByLabelText('Lý do từ chối (tối đa 500 ký tự) *');
    expect(textarea).toHaveAttribute('aria-required', 'true');
    expect(textarea).not.toHaveAttribute('aria-invalid', 'true');

    await user.click(screen.getByRole('button', { name: 'Xác nhận từ chối' }));
    const localAlert = screen.getByRole('alert');
    expect(localAlert).toHaveTextContent('Vui lòng nhập lý do từ chối hồ sơ.');
    expect(textarea).toHaveAttribute('aria-invalid', 'true');
    expect(textarea).toHaveAttribute('aria-describedby', localAlert.id);

    rerender(
      <RejectTenantDialog
        tenant={MOCK_TENANT}
        isBusy={false}
        serverError="Không thể từ chối hồ sơ lúc này."
        onClose={jest.fn()}
        onConfirm={jest.fn()}
      />
    );
    await user.type(textarea, 'Thiếu giấy phép');
    await user.click(screen.getByRole('button', { name: 'Xác nhận từ chối' }));
    const serverAlert = screen.getByRole('alert');
    expect(serverAlert).toHaveTextContent('Không thể từ chối hồ sơ lúc này.');
    expect(textarea).toHaveAttribute('aria-invalid', 'true');
    expect(textarea).toHaveAttribute('aria-describedby', serverAlert.id);
  });
});
