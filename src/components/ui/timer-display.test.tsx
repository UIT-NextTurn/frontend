import { act, render, screen } from '@testing-library/react';

import { LiveAnnouncerProvider } from './live-announcer';
import { TimerDisplay, type TimerMilestone } from './timer-display';

const COUNTDOWN_MILESTONES: readonly TimerMilestone[] = [
  { id: '60s', atSeconds: 60, message: 'Còn 60 giây.', politeness: 'polite' },
  { id: '30s', atSeconds: 30, message: 'Cảnh báo: còn 30 giây.', politeness: 'assertive' },
  { id: '0s', atSeconds: 0, message: 'Đã hết thời gian.', politeness: 'assertive' },
];

describe('TimerDisplay', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders role="timer" without aria-live and does not announce on non-milestone ticks', () => {
    const { rerender } = render(
      <LiveAnnouncerProvider>
        <TimerDisplay
          seconds={65}
          direction="down"
          milestones={COUNTDOWN_MILESTONES}
          label="Thời gian giữ chỗ"
        />
      </LiveAnnouncerProvider>
    );

    const timer = screen.getByRole('timer', { name: 'Thời gian giữ chỗ' });
    expect(timer).toHaveTextContent('01:05');
    expect(timer).not.toHaveAttribute('aria-live');

    rerender(
      <LiveAnnouncerProvider>
        <TimerDisplay
          seconds={64}
          direction="down"
          milestones={COUNTDOWN_MILESTONES}
          label="Thời gian giữ chỗ"
        />
      </LiveAnnouncerProvider>
    );

    expect(timer).toHaveTextContent('01:04');
    expect(screen.getByRole('status')).toHaveTextContent('');
    expect(screen.getByRole('alert')).toHaveTextContent('');
  });

  it('fires each configured countdown milestone once and resets when resetKey changes', () => {
    const { rerender } = render(
      <LiveAnnouncerProvider politeQueueDelayMs={100}>
        <TimerDisplay
          seconds={65}
          direction="down"
          resetKey="hold-1"
          milestones={COUNTDOWN_MILESTONES}
        />
      </LiveAnnouncerProvider>
    );

    // Cross 60s -> polite milestone
    rerender(
      <LiveAnnouncerProvider politeQueueDelayMs={100}>
        <TimerDisplay
          seconds={60}
          direction="down"
          resetKey="hold-1"
          milestones={COUNTDOWN_MILESTONES}
        />
      </LiveAnnouncerProvider>
    );
    expect(screen.getByRole('status')).toHaveTextContent('Còn 60 giây.');
    expect(screen.getByRole('alert')).toHaveTextContent('');

    // Tick to 59s -> no new announcement
    rerender(
      <LiveAnnouncerProvider politeQueueDelayMs={100}>
        <TimerDisplay
          seconds={59}
          direction="down"
          resetKey="hold-1"
          milestones={COUNTDOWN_MILESTONES}
        />
      </LiveAnnouncerProvider>
    );
    expect(screen.getByRole('status')).toHaveTextContent('Còn 60 giây.');

    // Cross 30s -> assertive milestone
    rerender(
      <LiveAnnouncerProvider politeQueueDelayMs={100}>
        <TimerDisplay
          seconds={30}
          direction="down"
          resetKey="hold-1"
          milestones={COUNTDOWN_MILESTONES}
        />
      </LiveAnnouncerProvider>
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Cảnh báo: còn 30 giây.');

    // Cross 0s -> expired assertive milestone
    rerender(
      <LiveAnnouncerProvider politeQueueDelayMs={100}>
        <TimerDisplay
          seconds={0}
          direction="down"
          resetKey="hold-1"
          milestones={COUNTDOWN_MILESTONES}
        />
      </LiveAnnouncerProvider>
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Đã hết thời gian.');

    // Extend hold (new resetKey) and cross 60s again -> fires again cleanly
    act(() => {
      jest.advanceTimersByTime(100);
    });
    rerender(
      <LiveAnnouncerProvider politeQueueDelayMs={100}>
        <TimerDisplay
          seconds={60}
          direction="down"
          resetKey="hold-2"
          milestones={COUNTDOWN_MILESTONES}
        />
      </LiveAnnouncerProvider>
    );
    expect(screen.getByRole('status').textContent).toContain('Còn 60 giây.');
  });

  it('supports count-up elapsed milestones and null placeholder formatting', () => {
    const upMilestones: readonly TimerMilestone[] = [
      { id: 'overtime', atSeconds: 900, message: 'Quá thời lượng chuẩn.', politeness: 'polite' },
      {
        id: 'imminent',
        atSeconds: 1350,
        message: 'Sắp tự động hoàn thành.',
        politeness: 'assertive',
      },
    ];

    const { rerender } = render(
      <LiveAnnouncerProvider>
        <TimerDisplay seconds={null} direction="up" milestones={upMilestones} />
      </LiveAnnouncerProvider>
    );

    expect(screen.getByRole('timer')).toHaveTextContent('--:--');

    rerender(
      <LiveAnnouncerProvider>
        <TimerDisplay seconds={900} direction="up" milestones={upMilestones} />
      </LiveAnnouncerProvider>
    );
    expect(screen.getByRole('timer')).toHaveTextContent('15:00');
    expect(screen.getByRole('status')).toHaveTextContent('Quá thời lượng chuẩn.');

    rerender(
      <LiveAnnouncerProvider>
        <TimerDisplay seconds={1350} direction="up" milestones={upMilestones} />
      </LiveAnnouncerProvider>
    );
    expect(screen.getByRole('timer')).toHaveTextContent('22:30');
    expect(screen.getByRole('alert')).toHaveTextContent('Sắp tự động hoàn thành.');
  });
});
