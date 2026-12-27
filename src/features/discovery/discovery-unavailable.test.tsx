import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { DiscoveryUnavailable } from './discovery-unavailable';

const mockRefresh = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    refresh: mockRefresh,
  }),
}));

describe('DiscoveryUnavailable', () => {
  beforeEach(() => {
    mockRefresh.mockReset();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('renders customer recovery UI with route-specific copy, exact server message, retry button, and home link', async () => {
    const user = userEvent.setup();

    const { container } = render(
      <DiscoveryUnavailable
        surface="customer"
        status={503}
        eyebrow="Theo dõi phiếu thứ tự"
        title="Không thể mở trang theo dõi phiếu"
        description="Kết nối tới cơ sở đang tạm gián đoạn. Bạn có thể thử tải lại ngay tại trang này mà không mất mã phiếu."
        message="Không thể kết nối đến nền tảng đặt lịch. Vui lòng thử lại sau."
      />
    );

    expect(container.querySelector('[data-recovery-mode="customer"]')).toBeInTheDocument();
    expect(screen.getByText('Theo dõi phiếu thứ tự')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Không thể mở trang theo dõi phiếu' })
    ).toBeInTheDocument();

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Cơ sở chưa sẵn sàng');
    expect(alert).toHaveTextContent(
      'Không thể kết nối đến nền tảng đặt lịch. Vui lòng thử lại sau.'
    );
    expect(alert).not.toHaveTextContent('503');

    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    const homeLink = screen.getByRole('link', { name: 'Về trang chủ' });
    expect(homeLink).toHaveAttribute('href', '/');
    expect(screen.getAllByRole('link')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it('disables duplicate retry clicks while the refresh transition is pending', async () => {
    const user = userEvent.setup();
    jest.spyOn(React, 'useTransition').mockReturnValue([true, jest.fn()]);

    render(
      <DiscoveryUnavailable
        surface="customer"
        status={503}
        message="Không thể kết nối đến nền tảng đặt lịch. Vui lòng thử lại sau."
      />
    );

    const retryButton = screen.getByRole('button', { name: 'Đang kết nối...' });
    expect(retryButton).toBeDisabled();

    await user.click(retryButton);
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it('does not auto-reload on 400 or 403 errors in customer or widget surfaces', () => {
    jest.useFakeTimers();

    const { rerender } = render(
      <DiscoveryUnavailable
        surface="customer"
        status={403}
        message="Cơ sở hiện chưa sẵn sàng hoạt động."
      />
    );

    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(mockRefresh).not.toHaveBeenCalled();

    rerender(
      <DiscoveryUnavailable surface="widget" status={400} message="Mã cơ sở không hợp lệ." />
    );

    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it('renders compact iframe-safe widget recovery UI with retry button and zero links', async () => {
    const user = userEvent.setup();

    const { container } = render(
      <DiscoveryUnavailable
        surface="widget"
        status={403}
        eyebrow="Tiện ích đặt lịch"
        title="Không thể hiển thị tiện ích đặt lịch"
        description="Kết nối tới cơ sở đang tạm gián đoạn. Bạn có thể thử tải lại ngay trong khung này."
        message="Cơ sở hiện chưa sẵn sàng hoạt động."
      />
    );

    expect(container.querySelector('[data-recovery-mode="widget"]')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Không thể hiển thị tiện ích đặt lịch' })
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Cơ sở hiện chưa sẵn sàng hoạt động.');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it('renders dark Lobby TV recovery UI and auto-retries via router.refresh() with bounded backoff', async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });

    const { container } = render(
      <DiscoveryUnavailable
        surface="lobby"
        status={503}
        eyebrow="Màn hình sảnh chờ"
        title="Màn hình sảnh chờ tạm gián đoạn"
        description="Nền tảng đang tự động kết nối lại bảng gọi số. Quý khách vui lòng chờ trong giây lát."
        message="Không thể kết nối đến nền tảng đặt lịch. Vui lòng thử lại sau."
      />
    );

    const main = container.querySelector('[data-recovery-mode="lobby"]');
    expect(main).toBeInTheDocument();
    expect(main?.className).toContain('bg-nt-lobby-bg');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Không thể kết nối đến nền tảng đặt lịch. Vui lòng thử lại sau.'
    );
    expect(screen.queryByRole('link')).not.toBeInTheDocument();

    // First bounded backoff interval is 5 seconds
    for (let tick = 0; tick < 5; tick += 1) {
      act(() => {
        jest.advanceTimersByTime(1000);
      });
    }
    expect(mockRefresh).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Thử lại ngay' }));
    expect(mockRefresh).toHaveBeenCalledTimes(2);
  });
});
