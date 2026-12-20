import { render, screen } from '@testing-library/react';

import type { CsatTrendPoint } from './analytics.schema';
import { CsatTrendChart } from './feedback-charts';

const point: CsatTrendPoint = {
  periodLabel: '2026-W50',
  periodStart: '2026-12-07',
  totalFeedbacks: 5,
  averageRating: 4.3,
  csatPercentage: 80,
};

describe('CsatTrendChart', () => {
  it('renders the empty message when there are no trend points', () => {
    render(
      <CsatTrendChart
        points={[]}
        testId="weekly-csat-chart"
        ariaLabel="Biểu đồ tuần"
        emptyMessage="Không có dữ liệu."
      />
    );

    expect(screen.getByTestId('weekly-csat-chart-empty')).toHaveTextContent('Không có dữ liệu.');
    expect(screen.queryByTestId('weekly-csat-chart')).not.toBeInTheDocument();
  });

  it('renders a single-point chart without dividing by zero', () => {
    render(
      <CsatTrendChart
        points={[point]}
        testId="monthly-csat-chart"
        ariaLabel="Biểu đồ tháng"
        emptyMessage="Không có dữ liệu."
      />
    );

    expect(screen.getByTestId('monthly-csat-chart')).toBeInTheDocument();
    expect(screen.getAllByTestId('monthly-csat-chart-point')).toHaveLength(1);
    expect(screen.getByText('2026-W50')).toBeInTheDocument();
  });

  it('renders multiple points and clamps out-of-range CSAT percentages', () => {
    render(
      <CsatTrendChart
        points={[
          { ...point, periodLabel: '2026-W49', periodStart: '2026-11-30', csatPercentage: 150 },
          { ...point, periodLabel: '2026-W50', periodStart: '2026-12-07', csatPercentage: -20 },
          {
            ...point,
            periodLabel: '2026-W51',
            periodStart: '2026-12-14',
            csatPercentage: Number.NaN,
          },
        ]}
        testId="weekly-csat-chart"
        ariaLabel="Biểu đồ tuần"
        emptyMessage="Không có dữ liệu."
      />
    );

    expect(screen.getAllByTestId('weekly-csat-chart-point')).toHaveLength(3);
    expect(screen.getByText('2026-W49')).toBeInTheDocument();
    expect(screen.getByText('2026-W50')).toBeInTheDocument();
    expect(screen.getByText('2026-W51')).toBeInTheDocument();
  });
});
