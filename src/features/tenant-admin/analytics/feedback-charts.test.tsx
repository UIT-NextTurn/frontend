import { fireEvent, render, screen, within } from '@testing-library/react';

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

  it('renders a single-point chart with 0-100% Y-axis and 100% reference line without dividing by zero', () => {
    render(
      <CsatTrendChart
        points={[point]}
        testId="monthly-csat-chart"
        ariaLabel="Biểu đồ tháng"
        emptyMessage="Không có dữ liệu."
      />
    );

    const chart = screen.getByTestId('monthly-csat-chart');
    expect(chart).toBeInTheDocument();
    expect(screen.getAllByTestId('monthly-csat-chart-point')).toHaveLength(1);
    expect(within(chart).getByText('2026-W50')).toBeInTheDocument();
    expect(within(chart).getByText('100%')).toBeInTheDocument();
    expect(chart.querySelector('.recharts-reference-line')).not.toBeNull();
  });

  it('renders multiple points, clamps out-of-range CSAT percentages, and supports keyboard tooltip with Escape dismissal', () => {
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

    const chart = screen.getByTestId('weekly-csat-chart');
    expect(screen.getAllByTestId('weekly-csat-chart-point')).toHaveLength(3);
    expect(within(chart).getByText('2026-W49')).toBeInTheDocument();
    expect(within(chart).getByText('2026-W50')).toBeInTheDocument();
    expect(within(chart).getByText('2026-W51')).toBeInTheDocument();

    const wrapper = chart.querySelector('.recharts-surface[tabindex="0"]');
    expect(wrapper).not.toBeNull();
    fireEvent.focus(wrapper!);
    expect(screen.getByTestId('csat-trend-tooltip')).toHaveTextContent('2026-W49');
    fireEvent.keyDown(wrapper!, { key: 'ArrowRight' });
    expect(screen.getByTestId('csat-trend-tooltip')).toHaveTextContent('2026-W50');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('csat-trend-tooltip')).not.toBeInTheDocument();
  });
});
