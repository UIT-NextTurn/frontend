import { fireEvent, render, screen, within } from '@testing-library/react';

import type { HourlyServeTrendPoint } from '@/features/tenant-admin/overview/overview.schema';

import type { HourlyTrafficPoint } from './analytics.schema';
import { AvgWaitChart, HourlyServeTrendChart, HourlyTrafficChart } from './hourly-charts';

const singlePoint: HourlyTrafficPoint = {
  hourSlot: 0,
  totalTickets: 3,
  completedTickets: 2,
  noShowTickets: 1,
  avgWaitMinutes: 5,
};

describe('hourly analytics charts', () => {
  it('renders a single-point wait chart with Y-axis ticks without dividing by zero', () => {
    render(<AvgWaitChart points={[singlePoint]} />);
    const chart = screen.getByTestId('avg-wait-chart');
    expect(chart).toBeInTheDocument();
    expect(screen.getAllByTestId('avg-wait-point')).toHaveLength(1);
    expect(
      chart.querySelectorAll('.recharts-yAxis .recharts-cartesian-axis-tick').length
    ).toBeGreaterThan(0);
  });

  it('renders empty charts safely with a non-zero scale', () => {
    render(
      <>
        <HourlyTrafficChart points={[]} />
        <AvgWaitChart points={[]} />
      </>
    );
    expect(screen.getByTestId('hourly-stacked-bar')).toBeInTheDocument();
    expect(document.querySelectorAll('[data-segment="completed"]')).toHaveLength(0);
    expect(screen.getByTestId('avg-wait-chart')).toBeInTheDocument();
    expect(screen.queryAllByTestId('avg-wait-point')).toHaveLength(0);
  });

  it('renders the hourly serve trend chart with zero and non-zero completed bars plus avg line and dual Y-axes', () => {
    const points: HourlyServeTrendPoint[] = [
      { hourSlot: 0, completedCount: 0, avgServeMinutes: 0, avgWaitMinutes: 0 },
      { hourSlot: 9, completedCount: 12, avgServeMinutes: 17, avgWaitMinutes: 6.5 },
      { hourSlot: 23, completedCount: 4, avgServeMinutes: 11, avgWaitMinutes: 3 },
    ];

    render(<HourlyServeTrendChart points={points} />);

    const chart = screen.getByTestId('hourly-serve-chart');
    expect(chart).toBeInTheDocument();
    expect(chart.querySelectorAll('[data-segment="completed-count"]')).toHaveLength(2);
    expect(chart.querySelector('.recharts-line-curve')).not.toBeNull();
    expect(screen.getAllByTestId('hourly-serve-avg-point')).toHaveLength(3);
    expect(chart.querySelectorAll('.recharts-yAxis')).toHaveLength(2);
  });

  it('renders an empty hourly serve trend chart safely', () => {
    render(<HourlyServeTrendChart points={[]} />);
    const chart = screen.getByTestId('hourly-serve-chart');
    expect(chart).toBeInTheDocument();
    expect(chart.querySelectorAll('[data-segment="completed-count"]')).toHaveLength(0);
    expect(screen.queryAllByTestId('hourly-serve-avg-point')).toHaveLength(0);
  });

  it('uses >= 3:1 contrast bar token fill-nt-rule-strong in HourlyServeTrendChart and exposes an accessible data table', () => {
    const points: HourlyServeTrendPoint[] = [
      { hourSlot: 9, completedCount: 12, avgServeMinutes: 17, avgWaitMinutes: 6.5 },
    ];

    render(<HourlyServeTrendChart points={points} />);

    const bar = document.querySelector('[data-segment="completed-count"]');
    expect(bar).not.toBeNull();
    expect(bar).toHaveClass('fill-nt-rule-strong');
    expect(bar).not.toHaveClass('fill-nt-brand-wash');

    const table = screen.getByRole('table', {
      name: 'Bảng dữ liệu: Biểu đồ xu hướng phục vụ theo giờ',
    });
    expect(table).toHaveTextContent('09:00');
    expect(table).toHaveTextContent('12');
    expect(table).toHaveTextContent('17');
  });

  it('generates unique SVG pattern IDs for stacked bars across multiple HourlyTrafficChart instances', () => {
    const pointWithAllSegments: HourlyTrafficPoint = {
      hourSlot: 10,
      totalTickets: 10,
      completedTickets: 5,
      noShowTickets: 3,
      avgWaitMinutes: 8,
    };

    const { container } = render(
      <>
        <HourlyTrafficChart points={[pointWithAllSegments]} />
        <HourlyTrafficChart points={[pointWithAllSegments]} />
      </>
    );

    const patterns = Array.from(container.querySelectorAll('defs pattern'));
    expect(patterns).toHaveLength(4);
    const ids = patterns.map((pattern) => pattern.getAttribute('id'));
    expect(new Set(ids).size).toBe(4);

    const noShowRects = container.querySelectorAll('[data-segment="no-show"]');
    expect(noShowRects).toHaveLength(2);
    expect(noShowRects[0].getAttribute('fill')).not.toBe(noShowRects[1].getAttribute('fill'));
    expect(noShowRects[0].getAttribute('fill')).toMatch(/^url\(#hourly-traffic-noshow-/);

    const otherRects = container.querySelectorAll('[data-segment="other"]');
    expect(otherRects).toHaveLength(2);
    expect(otherRects[0].getAttribute('fill')).not.toBe(otherRects[1].getAttribute('fill'));
    expect(otherRects[0].getAttribute('fill')).toMatch(/^url\(#hourly-traffic-other-/);
  });

  it('opens keyboard-navigable Recharts tooltips, dismisses on Escape, and suppresses when table is expanded', () => {
    const points: HourlyTrafficPoint[] = [
      { hourSlot: 9, totalTickets: 10, completedTickets: 7, noShowTickets: 2, avgWaitMinutes: 6 },
      { hourSlot: 10, totalTickets: 14, completedTickets: 11, noShowTickets: 1, avgWaitMinutes: 9 },
    ];

    render(<HourlyTrafficChart points={points} />);

    const chart = screen.getByTestId('hourly-stacked-bar');
    const focusableSurface = chart.querySelector('.recharts-surface[tabindex="0"]');
    expect(focusableSurface).not.toBeNull();

    fireEvent.focus(focusableSurface!);
    const tooltip = screen.getByTestId('hourly-traffic-tooltip');
    expect(tooltip).toHaveAttribute('role', 'tooltip');
    expect(tooltip).toHaveTextContent('09:00');
    expect(tooltip).toHaveTextContent('10');

    fireEvent.keyDown(focusableSurface!, { key: 'ArrowRight' });
    expect(screen.getByTestId('hourly-traffic-tooltip')).toHaveTextContent('10:00');

    // Escape dismisses the tooltip
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('hourly-traffic-tooltip')).not.toBeInTheDocument();

    // Expanding data table hides chart from AT and suppresses tooltip
    fireEvent.click(screen.getByRole('button', { name: 'Xem bảng dữ liệu' }));
    expect(chart).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByTestId('hourly-traffic-tooltip')).not.toBeInTheDocument();
  });

  it('shows keyboard tooltips on HourlyServeTrendChart and AvgWaitChart', () => {
    const servePoints: HourlyServeTrendPoint[] = [
      { hourSlot: 9, completedCount: 12, avgServeMinutes: 17, avgWaitMinutes: 6.5 },
    ];
    const { unmount } = render(<HourlyServeTrendChart points={servePoints} />);
    const serveWrapper = screen
      .getByTestId('hourly-serve-chart')
      .querySelector('.recharts-surface[tabindex="0"]');
    fireEvent.focus(serveWrapper!);
    fireEvent.keyDown(serveWrapper!, { key: 'ArrowRight' });
    expect(
      within(screen.getByTestId('hourly-serve-tooltip')).getByText('09:00')
    ).toBeInTheDocument();
    expect(screen.getByTestId('hourly-serve-tooltip')).toHaveTextContent('17 phút');
    unmount();

    render(<AvgWaitChart points={[singlePoint]} />);
    const waitWrapper = screen
      .getByTestId('avg-wait-chart')
      .querySelector('.recharts-surface[tabindex="0"]');
    fireEvent.focus(waitWrapper!);
    fireEvent.keyDown(waitWrapper!, { key: 'ArrowRight' });
    expect(screen.getByTestId('avg-wait-tooltip')).toHaveTextContent('00:00');
    expect(screen.getByTestId('avg-wait-tooltip')).toHaveTextContent('5 phút');
  });
});
