import { act, render, screen } from '@testing-library/react';

import { ServingServiceTimer } from './counter-serving-timer';

function renderTimer(overrides: Partial<Parameters<typeof ServingServiceTimer>[0]> = {}) {
  const props: Parameters<typeof ServingServiceTimer>[0] = {
    ticket: {
      id: 't-serve-1',
      ticketCode: 'C-001',
      servedAt: '2026-12-20 10:00:00',
    },
    serviceStandardDuration: 15,
    serverNowMs: Date.UTC(2026, 11, 20, 10, 0, 30),
    autoCompletionEnabled: true,
    ...overrides,
  };
  return { props, ...render(<ServingServiceTimer {...props} />) };
}

describe('ServingServiceTimer', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders a live mm:ss elapsed timer in the normal state', () => {
    renderTimer();

    expect(screen.getByTestId('serving-timer-content-t-serve-1')).toHaveAttribute(
      'data-tone',
      'normal'
    );
    expect(screen.getByTestId('serving-timer-content-t-serve-1').className).toContain(
      'text-nt-brand'
    );
    expect(screen.getByTestId('serving-elapsed-t-serve-1')).toHaveTextContent('00:30');
    expect(screen.queryByTestId('serving-timer-status-t-serve-1')).not.toBeInTheDocument();
  });

  it('turns Signal Amber at 100% and Clinical Crimson at 150% with fake timers', () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-20T10:14:59.000Z'));
    const baseProps: Parameters<typeof ServingServiceTimer>[0] = {
      ticket: { id: 't-serve-1', ticketCode: 'C-001', servedAt: '2026-12-20 10:00:00' },
      serviceStandardDuration: 15,
      serverNowMs: Date.now(),
      autoCompletionEnabled: true,
    };
    const { rerender } = render(<ServingServiceTimer {...baseProps} />);
    expect(screen.getByTestId('serving-timer-content-t-serve-1')).toHaveAttribute(
      'data-tone',
      'normal'
    );
    expect(screen.getByTestId('serving-elapsed-t-serve-1')).toHaveTextContent('14:59');

    act(() => {
      jest.advanceTimersByTime(1_000);
    });
    rerender(<ServingServiceTimer {...baseProps} serverNowMs={Date.now()} />);
    expect(screen.getByTestId('serving-timer-content-t-serve-1')).toHaveAttribute(
      'data-tone',
      'overtime'
    );
    expect(screen.getByTestId('serving-timer-content-t-serve-1').className).toContain(
      'text-nt-amber-ink'
    );
    expect(screen.getByTestId('serving-elapsed-t-serve-1')).toHaveTextContent('15:00');
    expect(screen.getByText('Quá thời lượng chuẩn')).toBeInTheDocument();
    expect(screen.queryByTestId('serving-timer-auto-note-t-serve-1')).not.toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(7 * 60_000 + 30_000);
    });
    rerender(<ServingServiceTimer {...baseProps} serverNowMs={Date.now()} />);
    expect(screen.getByTestId('serving-timer-content-t-serve-1')).toHaveAttribute(
      'data-tone',
      'auto_complete_imminent'
    );
    expect(screen.getByTestId('serving-timer-content-t-serve-1').className).toContain(
      'text-nt-crimson-ink'
    );
    expect(screen.getByTestId('serving-elapsed-t-serve-1')).toHaveTextContent('22:30');
    expect(screen.getByText('Sắp tự động hoàn thành')).toBeInTheDocument();
    expect(screen.getByTestId('serving-timer-auto-note-t-serve-1')).toHaveTextContent(
      'tối đa 60 giây'
    );
    expect(screen.queryByText(/00:[0-5]\d/)).not.toBeInTheDocument();
  });

  it('retains the amber overtime warning without auto-completion copy when disabled', () => {
    renderTimer({
      serverNowMs: Date.UTC(2026, 11, 20, 10, 22, 30),
      autoCompletionEnabled: false,
    });

    expect(screen.getByTestId('serving-timer-content-t-serve-1')).toHaveAttribute(
      'data-tone',
      'overtime'
    );
    expect(screen.getByTestId('serving-elapsed-t-serve-1')).toHaveTextContent('22:30');
    expect(screen.getByText('Quá thời lượng chuẩn')).toBeInTheDocument();
    expect(screen.queryByText('Sắp tự động hoàn thành')).not.toBeInTheDocument();
    expect(screen.queryByText('tối đa 60 giây')).not.toBeInTheDocument();
  });

  it('shows a placeholder when servedAt is missing or the duration is unavailable', () => {
    renderTimer({
      ticket: { id: 't-serve-1', ticketCode: 'C-001', servedAt: null },
    });
    expect(screen.getByText('--:--')).toBeInTheDocument();
    expect(screen.getByTestId('serving-timer-content-t-serve-1')).toHaveAttribute(
      'data-tone',
      'normal'
    );
  });
});
