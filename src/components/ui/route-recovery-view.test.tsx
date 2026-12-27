import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { RouteRecoveryView, type RecoveryMode } from './route-recovery-view';

describe('RouteRecoveryView', () => {
  const modes: RecoveryMode[] = ['operational', 'customer', 'platform', 'widget'];

  it.each(modes)('renders localized Vietnamese recovery UI in %s mode with alert role', (mode) => {
    const onRetry = jest.fn();

    const { container } = render(
      <RouteRecoveryView
        mode={mode}
        title="Không thể tải trang"
        description="Đã xảy ra sự cố tạm thời."
        onRetry={onRetry}
        primaryAction={{ href: '/', label: 'Về trang chủ' }}
      />
    );

    const wrapper = container.querySelector('[data-recovery-mode]');
    expect(wrapper).toHaveAttribute('data-recovery-mode', mode);
    expect(screen.getByRole('alert')).toBeInTheDocument();

    const retryButton = screen.getByRole('button', { name: 'Thử lại' });
    expect(retryButton.className).toContain('min-h-[44px]');
  });

  it('invokes onRetry when the retry button is clicked', async () => {
    const user = userEvent.setup();
    const onRetry = jest.fn();

    render(
      <RouteRecoveryView
        mode="operational"
        title="Sự cố hiển thị"
        description="Mô tả sự cố."
        onRetry={onRetry}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('omits navigation links in widget mode so host iframe embedding cannot break', () => {
    render(
      <RouteRecoveryView
        mode="widget"
        title="Không thể hiển thị tiện ích đặt lịch"
        description="Vui lòng thử lại."
        onRetry={jest.fn()}
        primaryAction={{ href: '/pk-alpha', label: 'Về trang cơ sở' }}
        secondaryAction={{ href: '/', label: 'Về trang chủ' }}
      />
    );

    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('uses platform button and palette tokens in platform governance mode', () => {
    const { container } = render(
      <RouteRecoveryView
        mode="platform"
        kind="not-found"
        contained
        title="Không tìm thấy trang quản trị"
        description="Đường dẫn không tồn tại."
        primaryAction={{ href: '/admin', label: 'Về tổng quan nền tảng' }}
      />
    );

    expect(container.querySelector('[data-recovery-mode="platform"]')?.className).toContain(
      'bg-nt-platform-canvas'
    );
    const link = screen.getByRole('link', { name: 'Về tổng quan nền tảng' });
    expect(link).toHaveAttribute('href', '/admin');
    expect(link.className).toContain('bg-nt-platform-accent');
    expect(link.className).toContain('min-h-[44px]');
  });

  it('uses tenant brand accent tokens in customer mode', () => {
    const { container } = render(
      <RouteRecoveryView
        mode="customer"
        kind="not-found"
        title="Không tìm thấy trang của cơ sở"
        description="Đường dẫn không tồn tại."
        primaryAction={{ href: '/pk-alpha', label: 'Về trang cơ sở' }}
      />
    );

    expect(container.querySelector('[data-recovery-mode="customer"]')?.className).toContain(
      'bg-nt-customer-canvas'
    );
    const link = screen.getByRole('link', { name: 'Về trang cơ sở' });
    expect(link).toHaveAttribute('href', '/pk-alpha');
    expect(link.className).toContain('bg-nt-tenant-brand');
    expect(link.className).not.toContain('focus-visible:ring-');
  });

  it('disables the retry button when retryDisabled is true and renders footerNote outside widget mode', () => {
    const { rerender } = render(
      <RouteRecoveryView
        mode="customer"
        title="Không thể mở trang theo dõi phiếu"
        description="Kết nối tạm gián đoạn."
        retryLabel="Đang kết nối..."
        retryDisabled
        onRetry={jest.fn()}
        footerNote="Nhấn Thử lại để kiểm tra lại kết nối ngay trên đường dẫn hiện tại."
      />
    );

    expect(screen.getByRole('button', { name: 'Đang kết nối...' })).toBeDisabled();
    expect(
      screen.getByText('Nhấn Thử lại để kiểm tra lại kết nối ngay trên đường dẫn hiện tại.')
    ).toBeInTheDocument();

    rerender(
      <RouteRecoveryView
        mode="widget"
        title="Không thể hiển thị tiện ích đặt lịch"
        description="Kết nối tạm gián đoạn."
        onRetry={jest.fn()}
        footerNote="Không hiển thị trong widget"
      />
    );

    expect(screen.queryByText('Không hiển thị trong widget')).not.toBeInTheDocument();
  });
});
