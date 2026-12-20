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
});
