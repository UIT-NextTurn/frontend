import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { LiveAnnouncerProvider } from './live-announcer';
import { LobbyAutoRecoveryView } from './lobby-auto-recovery-view';

describe('LobbyAutoRecoveryView', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    jest.useRealTimers();
    window.sessionStorage.clear();
  });

  it('renders in the dark Lobby TV palette with TimerDisplay decoupled from the alert live region', () => {
    const { container } = render(
      <LiveAnnouncerProvider>
        <LobbyAutoRecoveryView onRetry={jest.fn()} onReload={jest.fn()} backoffSeconds={[5, 10]} />
      </LiveAnnouncerProvider>
    );

    const main = container.querySelector('main') as HTMLElement;
    expect(main).toHaveAttribute('data-recovery-mode', 'lobby');
    expect(main.className).toContain('bg-nt-lobby-bg');
    expect(main.className).toContain('text-nt-lobby-ink');

    const alert = within(main).getByRole('alert');
    expect(alert).toHaveTextContent('Đang tự động khôi phục kết nối');

    const timer = screen.getByRole('timer');
    expect(timer).toHaveTextContent('5 giây');
    expect(timer.closest('[role="alert"], [role="status"], [aria-live]')).toBeNull();
    expect(screen.getByTestId('lobby-recovery-countdown')).toHaveTextContent(
      'Tự động thử lại sau 5 giây (lần 1/2)'
    );

    const button = screen.getByRole('button', { name: 'Thử lại ngay' });
    expect(button.className).toContain('min-h-[44px]');
    expect(button.className).toContain('focus-visible:outline-2');
    expect(button.className).toContain('focus-visible:outline-offset-2');
    expect(button.className).toContain('focus-visible:outline-nt-focus-ring-inverse');
    expect(button.className).not.toContain('focus-visible:ring-');
  });

  it('runs bounded backoff reset() attempts before falling back to a single reload without per-second live chatter', () => {
    const onRetry = jest.fn();
    const onReload = jest.fn();

    render(
      <LiveAnnouncerProvider politeQueueDelayMs={0}>
        <LobbyAutoRecoveryView
          onRetry={onRetry}
          onReload={onReload}
          backoffSeconds={[2, 3]}
          fallbackPollSeconds={4}
          reloadCooldownMs={60_000}
        />
      </LiveAnnouncerProvider>
    );

    const countdown = screen.getByTestId('lobby-recovery-countdown');
    const politeRegion = document.querySelector('[data-live-announcer="polite"]');

    // Attempt 1 (2s): ticking down 1s must NOT emit live announcements
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(countdown).toHaveTextContent('Tự động thử lại sau 1 giây (lần 1/2)');
    expect(politeRegion).toHaveTextContent('');
    expect(onRetry).not.toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onReload).not.toHaveBeenCalled();
    expect(countdown).toHaveTextContent('Tự động thử lại sau 3 giây (lần 2/2)');
    expect(politeRegion).toHaveTextContent('Tự động thử lại kết nối lần 2/2 sau 3 giây.');

    // Attempt 2 (3s)
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(onRetry).toHaveBeenCalledTimes(2);
    expect(onReload).not.toHaveBeenCalled();
    expect(countdown).toHaveTextContent('Đang chuẩn bị tải lại toàn bộ màn hình sau 4 giây');
    expect(politeRegion).toHaveTextContent('Đang chuẩn bị tải lại toàn bộ màn hình sau 4 giây.');

    // Fallback reload (4s)
    for (let tick = 0; tick < 4; tick += 1) {
      act(() => {
        jest.advanceTimersByTime(1000);
      });
    }
    expect(onReload).toHaveBeenCalledTimes(1);

    // Within reloadCooldownMs (60s), subsequent cycle must NOT tight-reload; it calls onRetry instead.
    for (let tick = 0; tick < 4; tick += 1) {
      act(() => {
        jest.advanceTimersByTime(1000);
      });
    }
    expect(onReload).toHaveBeenCalledTimes(1);
    expect(onRetry).toHaveBeenCalledTimes(3);
    expect(countdown).toHaveTextContent('Máy chủ tạm thời chưa phản hồi');
    expect(politeRegion).toHaveTextContent('Máy chủ tạm thời chưa phản hồi');
  });

  it('announces only discrete countdown milestones during a 10-second cycle', () => {
    render(
      <LiveAnnouncerProvider politeQueueDelayMs={0}>
        <LobbyAutoRecoveryView onRetry={jest.fn()} onReload={jest.fn()} backoffSeconds={[10]} />
      </LiveAnnouncerProvider>
    );

    const politeRegion = document.querySelector('[data-live-announcer="polite"]');
    expect(politeRegion).toHaveTextContent('');

    // Tick from 10s down to 6s -> zero announcements
    for (let tick = 0; tick < 4; tick += 1) {
      act(() => {
        jest.advanceTimersByTime(1000);
      });
    }
    expect(screen.getByRole('timer')).toHaveTextContent('6 giây');
    expect(politeRegion).toHaveTextContent('');

    // Tick to 5s -> discrete 5s milestone announced
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.getByRole('timer')).toHaveTextContent('5 giây');
    expect(politeRegion).toHaveTextContent('Còn 5 giây trước khi tự động thử lại.');
  });

  it('triggers onRetry immediately and announces politely when clicking the manual retry button', async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const onRetry = jest.fn();

    render(
      <LiveAnnouncerProvider politeQueueDelayMs={0}>
        <LobbyAutoRecoveryView onRetry={onRetry} onReload={jest.fn()} backoffSeconds={[10]} />
      </LiveAnnouncerProvider>
    );

    await user.click(screen.getByRole('button', { name: 'Thử lại ngay' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-live-announcer="polite"]')).toHaveTextContent(
      'Đang thử kết nối lại màn hình sảnh chờ.'
    );
  });

  it('supports custom alert copy and disables manual retry while pending', () => {
    const { container } = render(
      <LiveAnnouncerProvider>
        <LobbyAutoRecoveryView
          onRetry={jest.fn()}
          onReload={jest.fn()}
          alertTitle="Cơ sở chưa sẵn sàng"
          alertMessage="Không thể kết nối đến nền tảng đặt lịch."
          retryDisabled
        />
      </LiveAnnouncerProvider>
    );

    const main = container.querySelector('main') as HTMLElement;
    const alert = within(main).getByRole('alert');
    expect(alert).toHaveTextContent('Cơ sở chưa sẵn sàng');
    expect(alert).toHaveTextContent('Không thể kết nối đến nền tảng đặt lịch.');
    expect(screen.getByRole('button', { name: 'Đang kết nối...' })).toBeDisabled();
  });
});
