import { render, screen } from '@testing-library/react';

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
  it('renders a single-point wait chart without dividing by zero', () => {
    render(<AvgWaitChart points={[singlePoint]} />);
    expect(screen.getByTestId('avg-wait-chart')).toBeInTheDocument();
    expect(screen.getAllByTestId('avg-wait-point')).toHaveLength(1);
  });

  it('renders empty charts safely with a non-zero scale', () => {
    render(
      <>
        <HourlyTrafficChart points={[]} />
        <AvgWaitChart points={[]} />
      </>
    );
    expect(screen.getByTestId('hourly-stacked-bar')).toBeInTheDocument();
    expect(screen.queryAllByTestId('hourly-bar-group')).toHaveLength(0);
    expect(screen.getByTestId('avg-wait-chart')).toBeInTheDocument();
    expect(screen.queryAllByTestId('avg-wait-point')).toHaveLength(0);
  });

  it('renders the hourly serve trend chart with zero and non-zero completed bars plus avg line', () => {
    const points: HourlyServeTrendPoint[] = [
      { hourSlot: 0, completedCount: 0, avgServeMinutes: 0, avgWaitMinutes: 0 },
      { hourSlot: 9, completedCount: 12, avgServeMinutes: 17, avgWaitMinutes: 6.5 },
      { hourSlot: 23, completedCount: 4, avgServeMinutes: 11, avgWaitMinutes: 3 },
    ];

    render(<HourlyServeTrendChart points={points} />);

    expect(screen.getByTestId('hourly-serve-chart')).toBeInTheDocument();
    const groups = screen.getAllByTestId('hourly-serve-bar-group');
    expect(groups).toHaveLength(3);
    expect(groups[0]).toHaveAttribute('data-hour-slot', '0');
    expect(groups[0].querySelector('rect')).toBeNull();
    expect(groups[1].querySelector('rect')).not.toBeNull();
    expect(screen.getByTestId('hourly-serve-avg-line')).toBeInTheDocument();
    expect(screen.getAllByTestId('hourly-serve-avg-point')).toHaveLength(3);
  });

  it('renders an empty hourly serve trend chart safely', () => {
    render(<HourlyServeTrendChart points={[]} />);
    expect(screen.getByTestId('hourly-serve-chart')).toBeInTheDocument();
    expect(screen.queryAllByTestId('hourly-serve-bar-group')).toHaveLength(0);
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
});
