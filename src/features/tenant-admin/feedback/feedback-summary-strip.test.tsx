import { render, screen } from '@testing-library/react';

import type { FeedbackSummaryResponse } from './feedback.schema';
import { FeedbackSummaryStrip } from './feedback-summary-strip';

const summary: FeedbackSummaryResponse = {
  totalFeedbacks: 9,
  averageRating: 4.4,
  csatPercentage: 77.8,
  negativeCount: 1,
  ratingDistribution: { '1': 1, '2': 0, '3': 1, '4': 2, '5': 5 },
};

describe('FeedbackSummaryStrip', () => {
  it('renders a loading status before summary data arrives', () => {
    render(<FeedbackSummaryStrip summary={undefined} isLoading errorMessage={null} />);
    expect(screen.getByRole('status')).toHaveTextContent('Đang tải tổng hợp đánh giá trải nghiệm…');
  });

  it('renders nothing when data is absent and there is no error', () => {
    const { container } = render(
      <FeedbackSummaryStrip summary={undefined} isLoading={false} errorMessage={null} />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders the Vietnamese error message without raw backend codes', () => {
    render(
      <FeedbackSummaryStrip
        summary={undefined}
        isLoading={false}
        errorMessage="Không thể tải tổng hợp đánh giá trải nghiệm. Vui lòng thử lại."
      />
    );
    expect(screen.getByTestId('feedback-summary-error')).toHaveTextContent(
      'Không thể tải tổng hợp đánh giá trải nghiệm. Vui lòng thử lại.'
    );
    expect(screen.getByTestId('feedback-summary-error').textContent).not.toMatch(/SYS_\d+/);
  });

  it('renders KPIs and normalized 1-to-5 star breakdown bars', () => {
    render(<FeedbackSummaryStrip summary={summary} isLoading={false} errorMessage={null} />);

    expect(screen.getByTestId('feedback-summary-total')).toHaveTextContent('9');
    expect(screen.getByTestId('feedback-summary-average')).toHaveTextContent('4,4/5');
    expect(screen.getByTestId('feedback-summary-csat')).toHaveTextContent('77,8%');
    expect(screen.getByTestId('feedback-summary-negative')).toHaveTextContent('1');

    const bars = screen.getAllByTestId('feedback-summary-rating-bar');
    expect(bars).toHaveLength(5);
    expect(bars.map((bar) => bar.getAttribute('data-star'))).toEqual(['1', '2', '3', '4', '5']);
    expect(bars[0]).toHaveTextContent('1 sao');
    expect(bars[0]).toHaveTextContent('1');
    expect(bars[4]).toHaveTextContent('5 sao');
    expect(bars[4]).toHaveTextContent('55,6%');
  });

  it('normalizes missing or malformed ratingDistribution entries to zero', () => {
    render(
      <FeedbackSummaryStrip
        summary={{
          ...summary,
          totalFeedbacks: 0,
          averageRating: 0,
          csatPercentage: 0,
          negativeCount: 0,
          ratingDistribution: { '1': Number.NaN, '5': -3 },
        }}
        isLoading={false}
        errorMessage={null}
      />
    );

    const bars = screen.getAllByTestId('feedback-summary-rating-bar');
    for (const bar of bars) {
      expect(bar).toHaveTextContent('0');
    }
  });
});
