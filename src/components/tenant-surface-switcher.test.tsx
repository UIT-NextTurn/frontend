import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { Drawer, DrawerContent, DrawerTitle } from '@/components/ui/drawer';
import { LiveAnnouncerProvider } from '@/components/ui/live-announcer';
import { copyTextWithFallback } from '@/lib/clipboard';

import { TenantSurfaceSwitcher } from './tenant-surface-switcher';

jest.mock('@/lib/clipboard', () => ({
  copyTextWithFallback: jest.fn(),
}));

const mockCopyText = copyTextWithFallback as jest.MockedFunction<typeof copyTextWithFallback>;

describe('TenantSurfaceSwitcher', () => {
  beforeEach(() => {
    mockCopyText.mockReset();
    mockCopyText.mockResolvedValue(true);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('renders authorized staff portals and public surfaces for TENANT_ADMIN and supports copy with live feedback', async () => {
    const user = userEvent.setup();
    render(
      <LiveAnnouncerProvider>
        <TenantSurfaceSwitcher
          tenantSlug="pk-alpha"
          tenantCode="CLINIC-01"
          currentSurface="tenant-admin"
          primaryRole="TENANT_ADMIN"
        />
      </LiveAnnouncerProvider>
    );

    const trigger = screen.getByRole('button', {
      name: 'Chuyển đổi cổng và bề mặt — Mã cơ sở CLINIC-01',
    });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('Mã cơ sở')).toBeInTheDocument();
    expect(screen.getByText('CLINIC-01')).toBeInTheDocument();

    await user.click(trigger);

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const popover = screen.getByRole('region', { name: 'Chuyển đổi cổng và bề mặt' });
    const scope = within(popover);

    const adminLink = scope.getByRole('link', { name: 'Quản trị cơ sở' });
    expect(adminLink).toHaveAttribute('href', '/pk-alpha/tenant');
    expect(adminLink).toHaveAttribute('aria-current', 'page');

    const counterLink = scope.getByRole('link', { name: 'Quầy phục vụ' });
    expect(counterLink).toHaveAttribute('href', '/pk-alpha/counter');
    expect(counterLink).not.toHaveAttribute('aria-current');

    const displayLink = scope.getByRole('link', { name: 'Mở Màn hình sảnh trong tab mới' });
    expect(displayLink).toHaveAttribute('href', '/pk-alpha/display');
    expect(displayLink).toHaveAttribute('target', '_blank');
    expect(displayLink).toHaveAttribute('rel', 'noopener noreferrer');

    const customerLink = scope.getByRole('link', {
      name: 'Mở Trang đặt lịch khách hàng trong tab mới',
    });
    expect(customerLink).toHaveAttribute('href', '/pk-alpha');
    expect(customerLink).toHaveAttribute('target', '_blank');
    expect(customerLink).toHaveAttribute('rel', 'noopener noreferrer');

    await user.click(scope.getByRole('button', { name: 'Sao chép liên kết Màn hình sảnh' }));

    await waitFor(() => {
      expect(mockCopyText).toHaveBeenCalledWith(`${window.location.origin}/pk-alpha/display`);
    });
    expect(scope.getByRole('status')).toHaveTextContent(
      'Đã sao chép liên kết Màn hình sảnh vào bảng nhớ tạm.'
    );
  });

  it('never exposes Tenant administration switcher item to COUNTER_STAFF', async () => {
    const user = userEvent.setup();
    render(
      <TenantSurfaceSwitcher
        tenantSlug="pk-alpha"
        tenantCode="CLINIC-01"
        currentSurface="counter"
        primaryRole="COUNTER_STAFF"
      />
    );

    await user.click(
      screen.getByRole('button', {
        name: 'Chuyển đổi cổng và bề mặt — Mã cơ sở CLINIC-01',
      })
    );

    const popover = screen.getByRole('region', { name: 'Chuyển đổi cổng và bề mặt' });
    const scope = within(popover);

    expect(scope.queryByRole('link', { name: 'Quản trị cơ sở' })).not.toBeInTheDocument();
    expect(scope.queryByText('Quản trị cơ sở')).not.toBeInTheDocument();
    const counterLink = scope.getByRole('link', { name: 'Quầy phục vụ' });
    expect(counterLink).toHaveAttribute('href', '/pk-alpha/counter');
    expect(counterLink).toHaveAttribute('aria-current', 'page');
    expect(scope.getByRole('link', { name: 'Mở Màn hình sảnh trong tab mới' })).toHaveAttribute(
      'href',
      '/pk-alpha/display'
    );
  });

  it('renders a compact trigger in collapsed rail mode and closes on Escape while restoring focus', async () => {
    const user = userEvent.setup();
    render(
      <TenantSurfaceSwitcher
        tenantSlug="pk-alpha"
        tenantCode="CLINIC-01"
        currentSurface="counter"
        primaryRole="TENANT_ADMIN"
        collapsed
      />
    );

    const trigger = screen.getByRole('button', {
      name: 'Chuyển đổi cổng và bề mặt (CLINIC-01)',
    });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await user.click(trigger);
    const popover = screen.getByRole('region', { name: 'Chuyển đổi cổng và bề mặt' });
    expect(within(popover).getByRole('link', { name: 'Quản trị cơ sở' })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant'
    );

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('region', { name: 'Chuyển đổi cổng và bề mặt' })).toBeNull();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveFocus();
  });

  it('closes on outside click and announces clipboard failures assertively', async () => {
    const user = userEvent.setup();
    mockCopyText.mockResolvedValueOnce(false);

    render(
      <div>
        <button type="button">Outside control</button>
        <TenantSurfaceSwitcher
          tenantSlug="pk-alpha"
          tenantCode="CLINIC-01"
          currentSurface="tenant-admin"
          primaryRole="TENANT_ADMIN"
        />
      </div>
    );

    const trigger = screen.getByRole('button', {
      name: 'Chuyển đổi cổng và bề mặt — Mã cơ sở CLINIC-01',
    });
    await user.click(trigger);

    const popover = screen.getByRole('region', { name: 'Chuyển đổi cổng và bề mặt' });
    await user.click(
      within(popover).getByRole('button', {
        name: 'Sao chép liên kết Trang đặt lịch khách hàng',
      })
    );

    await waitFor(() => {
      expect(within(popover).getByRole('alert')).toHaveTextContent(
        'Không thể sao chép liên kết Trang đặt lịch khách hàng. Vui lòng thử lại.'
      );
    });

    await user.click(screen.getByRole('button', { name: 'Outside control' }));
    expect(screen.queryByRole('region', { name: 'Chuyển đổi cổng và bề mặt' })).toBeNull();
  });

  it('clears copied status message after timeout', async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });

    render(
      <TenantSurfaceSwitcher
        tenantSlug="pk-alpha"
        tenantCode="CLINIC-01"
        currentSurface="tenant-admin"
        primaryRole="TENANT_ADMIN"
      />
    );

    await user.click(
      screen.getByRole('button', {
        name: 'Chuyển đổi cổng và bề mặt — Mã cơ sở CLINIC-01',
      })
    );

    const popover = screen.getByRole('region', { name: 'Chuyển đổi cổng và bề mặt' });
    await user.click(
      within(popover).getByRole('button', { name: 'Sao chép liên kết Màn hình sảnh' })
    );

    expect(await within(popover).findByRole('status')).toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(2000);
    });

    expect(within(popover).queryByRole('status')).toBeNull();
  });

  it('closes only the popover when pressing Escape inside a mobile Drawer and closes on staff portal link click', async () => {
    const user = userEvent.setup();
    const onDrawerOpenChange = jest.fn();

    render(
      <Drawer open onOpenChange={onDrawerOpenChange}>
        <DrawerContent>
          <DrawerTitle>Điều hướng di động</DrawerTitle>
          <TenantSurfaceSwitcher
            tenantSlug="pk-alpha"
            tenantCode="CLINIC-01"
            currentSurface="tenant-admin"
            primaryRole="TENANT_ADMIN"
          />
        </DrawerContent>
      </Drawer>
    );

    const trigger = screen.getByRole('button', {
      name: 'Chuyển đổi cổng và bề mặt — Mã cơ sở CLINIC-01',
    });
    await user.click(trigger);

    const popover = screen.getByRole('region', { name: 'Chuyển đổi cổng và bề mặt' });
    expect(popover).toHaveAttribute('data-surface-switcher-popover', 'open');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Chuyển đổi cổng và bề mặt' })).toBeNull();
    expect(onDrawerOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    const reopenedPopover = screen.getByRole('region', { name: 'Chuyển đổi cổng và bề mặt' });
    const counterLink = within(reopenedPopover).getByRole('link', { name: 'Quầy phục vụ' });
    counterLink.addEventListener('click', (event) => event.preventDefault());
    await user.click(counterLink);
    expect(screen.queryByRole('region', { name: 'Chuyển đổi cổng và bề mặt' })).toBeNull();
  });
});
