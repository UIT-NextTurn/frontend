import { render, screen } from '@testing-library/react';

import type { HourlyTrafficPoint } from './analytics.schema';
import { AvgWaitChart, HourlyTrafficChart } from './hourly-charts';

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
});
