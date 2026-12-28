import { render, screen, within } from '@testing-library/react';

import type { FeedbackTrendAnalytics } from './analytics.schema';
import { FeedbackTab } from './feedback-tab';

const baseAnalytics: FeedbackTrendAnalytics = {
  fromDate: '2026-12-20',
  toDate: '2026-12-20',
  serviceId: null,
  providerId: null,
  totalFeedbacks: 9,
  averageRating: 4.4,
  csatPercentage: 77.8,
  negativeCount: 1,
  ratingDistribution: { '1': 1, '2': 0, '3': 1, '4': 2, '5': 5 },
  weeklyTrends: [
    {
      periodLabel: '2026-W49',
      periodStart: '2026-11-30',
      totalFeedbacks: 4,
      averageRating: 4.5,
      csatPercentage: 75,
    },
    {
      periodLabel: '2026-W50',
      periodStart: '2026-12-07',
      totalFeedbacks: 5,
      averageRating: 4.3,
      csatPercentage: 80,
    },
  ],
  monthlyTrends: [
    {
      periodLabel: '2026-12',
      periodStart: '2026-12-01',
      totalFeedbacks: 9,
      averageRating: 4.4,
      csatPercentage: 77.8,
    },
  ],
};

describe('FeedbackTab', () => {
  it('renders loading, empty, and error states cleanly', () => {
    const loading = render(<FeedbackTab analytics={undefined} isLoading errorMessage={null} />);
    expect(screen.getByRole('status')).toHaveTextContent('Đang tải dữ liệu xu hướng hài lòng…');
    loading.unmount();

    const empty = render(
      <FeedbackTab analytics={undefined} isLoading={false} errorMessage={null} />
    );
    expect(empty.container).toBeEmptyDOMElement();
    empty.unmount();

    render(
      <FeedbackTab
        analytics={undefined}
        isLoading={false}
        errorMessage="Không thể tải dữ liệu xu hướng hài lòng. Vui lòng thử lại."
      />
    );
    expect(screen.getByTestId('feedback-error')).toHaveTextContent(
      'Không thể tải dữ liệu xu hướng hài lòng. Vui lòng thử lại.'
    );
  });

  it('renders KPIs, rating distribution bars, and weekly/monthly CSAT trend charts', () => {
    render(<FeedbackTab analytics={baseAnalytics} isLoading={false} errorMessage={null} />);

    expect(screen.getByTestId('feedback-total')).toHaveTextContent('9');
    expect(screen.getByTestId('feedback-average-rating')).toHaveTextContent('4,4');
    expect(screen.getByTestId('feedback-csat')).toHaveTextContent('77,8%');
    expect(screen.getByTestId('feedback-negative')).toHaveTextContent('1');

    const bars = screen.getAllByTestId('rating-distribution-bar');
    expect(bars).toHaveLength(5);
    expect(bars.map((bar) => bar.getAttribute('data-star'))).toEqual(['1', '2', '3', '4', '5']);
    expect(bars[0]).toHaveTextContent('1 sao');
    expect(bars[0]).toHaveTextContent('1');
    expect(bars[4]).toHaveTextContent('5 sao');
    expect(bars[4]).toHaveTextContent('5');
    expect(bars[4]).toHaveTextContent('55,6%');

    const weeklyChart = screen.getByTestId('weekly-csat-chart');
    expect(weeklyChart).toBeInTheDocument();
    expect(screen.getAllByTestId('weekly-csat-chart-point')).toHaveLength(2);
    expect(within(weeklyChart).getByText('2026-W49')).toBeInTheDocument();
    expect(within(weeklyChart).getByText('2026-W50')).toBeInTheDocument();

    const monthlyChart = screen.getByTestId('monthly-csat-chart');
    expect(monthlyChart).toBeInTheDocument();
    expect(screen.getAllByTestId('monthly-csat-chart-point')).toHaveLength(1);
    expect(within(monthlyChart).getByText('2026-12')).toBeInTheDocument();
  });

  it('normalizes missing ratingDistribution keys to zero and handles empty trends', () => {
    render(
      <FeedbackTab
        analytics={{
          ...baseAnalytics,
          totalFeedbacks: 0,
          averageRating: 0,
          csatPercentage: 0,
          negativeCount: 0,
          ratingDistribution: { '5': 3 },
          weeklyTrends: [],
          monthlyTrends: [],
        }}
        isLoading={false}
        errorMessage={null}
      />
    );

    const bars = screen.getAllByTestId('rating-distribution-bar');
    expect(bars[0]).toHaveAttribute('data-star', '1');
    expect(bars[0]).toHaveTextContent('0');
    expect(bars[4]).toHaveTextContent('3');
    expect(bars[4]).toHaveTextContent('100%');
    expect(screen.getByText('Không có dữ liệu xu hướng theo tuần.')).toBeInTheDocument();
    expect(screen.getByText('Không có dữ liệu xu hướng theo tháng.')).toBeInTheDocument();
  });

  it('renders single-point and empty trend charts safely without dividing by zero', () => {
    render(<FeedbackTab analytics={baseAnalytics} isLoading={false} errorMessage={null} />);
    expect(screen.getByTestId('monthly-csat-chart')).toBeInTheDocument();
    expect(screen.getAllByTestId('monthly-csat-chart-point')).toHaveLength(1);
  });
});
