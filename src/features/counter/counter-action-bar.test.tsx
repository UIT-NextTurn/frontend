import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { CounterActionBar, type CounterActionBarProps } from './counter-action-bar';

function buildProps(overrides: Partial<CounterActionBarProps> = {}): CounterActionBarProps {
  return {
    waitingCount: 3,
    eligibleWaitingCount: 2,
    canCallNext: true,
    callNextHint: null,
    isBusy: false,
    isCallNextPending: false,
    shortcutsEnabled: true,
    onCallNext: jest.fn(),
    ...overrides,
  };
}

describe('CounterActionBar', () => {
  it('renders a sticky viewport-anchored bar with queue readiness, shortcut hint, and primary CTA', async () => {
    const user = userEvent.setup();
    const props = buildProps();
    render(<CounterActionBar {...props} />);

    const bar = screen.getByTestId('counter-action-bar');
    expect(bar.className).toContain('sticky');
    expect(bar.className).toContain('bottom-0');
    expect(bar).toHaveTextContent('Hàng chờ: 3 phiếu (2 sẵn sàng)');
    expect(bar).toHaveTextContent('Alt+Enter');

    const cta = screen.getByRole('button', { name: 'Gọi số tiếp theo' });
    expect(cta).toBeEnabled();
    expect(cta).toHaveAttribute('aria-keyshortcuts', 'Alt+Enter');
    expect(cta.className).toContain('focus-visible:outline-2');
    expect(cta.className).toContain('focus-visible:outline-offset-2');

    await user.click(cta);
    expect(props.onCallNext).toHaveBeenCalledTimes(1);
  });

  it('shows disabled state with callNextHint when no service is selected and omits shortcuts when disabled', () => {
    const { rerender } = render(
      <CounterActionBar
        {...buildProps({
          canCallNext: false,
          callNextHint: 'Chọn dịch vụ đang phụ trách để gọi số tiếp theo.',
        })}
      />
    );

    const cta = screen.getByRole('button', { name: 'Gọi số tiếp theo' });
    expect(cta).toBeDisabled();
    expect(
      screen.getByText('Chọn dịch vụ đang phụ trách để gọi số tiếp theo.')
    ).toBeInTheDocument();

    rerender(<CounterActionBar {...buildProps({ shortcutsEnabled: false })} />);
    expect(screen.getByRole('button', { name: 'Gọi số tiếp theo' })).not.toHaveAttribute(
      'aria-keyshortcuts'
    );
    expect(screen.queryByText('Alt+Enter')).not.toBeInTheDocument();
  });

  it('shows spinner, pending label, and aria-busy when call-next is in flight', () => {
    const { rerender } = render(
      <CounterActionBar {...buildProps({ isBusy: true, isCallNextPending: true })} />
    );

    const pendingBtn = screen.getByRole('button', { name: 'Đang gọi số…' });
    expect(pendingBtn).toBeDisabled();
    expect(pendingBtn).toHaveAttribute('aria-busy', 'true');
    expect(pendingBtn.querySelector('svg.animate-spin')).not.toBeNull();
    expect(pendingBtn.querySelector('svg.motion-reduce\\:animate-none')).not.toBeNull();

    rerender(<CounterActionBar {...buildProps({ isBusy: true, isCallNextPending: false })} />);
    const busyIdleBtn = screen.getByRole('button', { name: 'Gọi số tiếp theo' });
    expect(busyIdleBtn).toBeDisabled();
    expect(busyIdleBtn).not.toHaveAttribute('aria-busy');
  });

  it('omits eligible breakdown when all waiting tickets are eligible', () => {
    render(<CounterActionBar {...buildProps({ waitingCount: 2, eligibleWaitingCount: 2 })} />);

    const bar = screen.getByTestId('counter-action-bar');
    expect(bar).toHaveTextContent('Hàng chờ: 2 phiếu');
    expect(bar).not.toHaveTextContent('sẵn sàng');
  });
});
