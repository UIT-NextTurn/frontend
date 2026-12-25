import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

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

  it('renders in the dark Lobby TV palette with a Vietnamese countdown and accessible alert', () => {
    const { container } = render(
      <LobbyAutoRecoveryView onRetry={jest.fn()} onReload={jest.fn()} backoffSeconds={[5, 10]} />
    );

    const main = container.querySelector('main');
    expect(main).toHaveAttribute('data-recovery-mode', 'lobby');
    expect(main?.className).toContain('bg-nt-lobby-bg');
    expect(main?.className).toContain('text-nt-lobby-ink');

    expect(screen.getByRole('alert')).toHaveTextContent('Tự động thử lại sau 5 giây (lần 1/2)');
    const button = screen.getByRole('button', { name: 'Thử lại ngay' });
    expect(button.className).toContain('min-h-[44px]');
    expect(button.className).toContain('focus-visible:outline-2');
    expect(button.className).toContain('focus-visible:outline-offset-2');
    expect(button.className).toContain('focus-visible:outline-nt-focus-ring-inverse');
    expect(button.className).not.toContain('focus-visible:ring-');
  });

  it('runs bounded backoff reset() attempts before falling back to a single reload', () => {
    const onRetry = jest.fn();
    const onReload = jest.fn();

    render(
      <LobbyAutoRecoveryView
        onRetry={onRetry}
        onReload={onReload}
        backoffSeconds={[2, 3]}
        fallbackPollSeconds={4}
        reloadCooldownMs={60_000}
      />
    );

    // Attempt 1 (2s)
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Tự động thử lại sau 1 giây (lần 1/2)');
    expect(onRetry).not.toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onReload).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Tự động thử lại sau 3 giây (lần 2/2)');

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
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Đang chuẩn bị tải lại toàn bộ màn hình sau 4 giây'
    );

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
    expect(screen.getByRole('alert')).toHaveTextContent('Máy chủ tạm thời chưa phản hồi');
  });

  it('triggers onRetry immediately when clicking the manual retry button', async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const onRetry = jest.fn();

    render(<LobbyAutoRecoveryView onRetry={onRetry} onReload={jest.fn()} backoffSeconds={[10]} />);

    await user.click(screen.getByRole('button', { name: 'Thử lại ngay' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
