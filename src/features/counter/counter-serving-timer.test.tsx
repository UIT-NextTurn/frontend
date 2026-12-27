import { act, render, screen } from '@testing-library/react';

import { LiveAnnouncerProvider } from '@/components/ui/live-announcer';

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

  it('uses role="timer" without aria-live and announces overtime and imminent auto-complete milestones via LiveAnnouncer', () => {
    const baseProps: Parameters<typeof ServingServiceTimer>[0] = {
      ticket: { id: 't-serve-2', ticketCode: 'C-009', servedAt: '2026-12-20 10:00:00' },
      serviceStandardDuration: 15,
      serverNowMs: Date.UTC(2026, 11, 20, 10, 14, 0),
      autoCompletionEnabled: true,
    };

    const { rerender } = render(
      <LiveAnnouncerProvider>
        <ServingServiceTimer {...baseProps} />
      </LiveAnnouncerProvider>
    );

    const timer = screen.getByRole('timer');
    expect(timer).toHaveTextContent('14:00');
    expect(timer).not.toHaveAttribute('aria-live');
    expect(screen.getByRole('status')).toHaveTextContent('');
    expect(screen.getByRole('alert')).toHaveTextContent('');

    // Cross 100% -> polite overtime milestone
    rerender(
      <LiveAnnouncerProvider>
        <ServingServiceTimer {...baseProps} serverNowMs={Date.UTC(2026, 11, 20, 10, 15, 0)} />
      </LiveAnnouncerProvider>
    );
    expect(screen.getByRole('status')).toHaveTextContent(/C-009.*Quá thời lượng chuẩn/i);

    // Cross 150% -> assertive auto-complete imminent milestone
    rerender(
      <LiveAnnouncerProvider>
        <ServingServiceTimer {...baseProps} serverNowMs={Date.UTC(2026, 11, 20, 10, 22, 30)} />
      </LiveAnnouncerProvider>
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/C-009.*Sắp tự động hoàn thành/i);
  });

  it('ticks every second using serverClockOffsetMs when serverNowMs is omitted, pauses while hidden, and syncs on visible', () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-20T10:00:30.000Z'));

    let visibility: DocumentVisibilityState = 'visible';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    });

    render(
      <ServingServiceTimer
        ticket={{ id: 't-serve-live', ticketCode: 'C-010', servedAt: '2026-12-20 10:00:00' }}
        serviceStandardDuration={1}
        serverClockOffsetMs={5_000}
        autoCompletionEnabled
      />
    );

    // 10:00:30 + 5s offset = 10:00:35 -> 00:35 elapsed
    expect(screen.getByTestId('serving-elapsed-t-serve-live')).toHaveTextContent('00:35');

    act(() => {
      jest.advanceTimersByTime(3_000);
    });
    expect(screen.getByTestId('serving-elapsed-t-serve-live')).toHaveTextContent('00:38');

    // Hide the tab: timer pauses and does not re-render while hidden
    visibility = 'hidden';
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    act(() => {
      jest.advanceTimersByTime(30_000);
    });
    expect(screen.getByTestId('serving-elapsed-t-serve-live')).toHaveTextContent('00:38');

    // Return to visible: immediately syncs to current server-adjusted time (01:08 -> overtime)
    visibility = 'visible';
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(screen.getByTestId('serving-elapsed-t-serve-live')).toHaveTextContent('01:08');
    expect(screen.getByTestId('serving-timer-content-t-serve-live')).toHaveAttribute(
      'data-tone',
      'overtime'
    );

    // Continues ticking after returning to visible
    act(() => {
      jest.advanceTimersByTime(2_000);
    });
    expect(screen.getByTestId('serving-elapsed-t-serve-live')).toHaveTextContent('01:10');
  });
});
