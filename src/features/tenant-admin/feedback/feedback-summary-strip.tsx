'use client';

import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  RATING_STARS,
  normalizeRatingDistribution,
} from '@/features/tenant-admin/analytics/analytics-model';
import {
  formatCount,
  formatCsat,
  formatPercent,
} from '@/features/tenant-admin/overview/overview-model';

import type { FeedbackSummaryResponse } from './feedback.schema';

export interface FeedbackSummaryStripProps {
  summary: FeedbackSummaryResponse | undefined;
  isLoading: boolean;
  errorMessage: string | null;
}

function clampPercentage(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(100, Math.max(0, value));
}

/**
 * Summary KPI strip for the Customer Feedback monitor. Displays total feedback
 * count, average rating, CSAT percentage, negative count, and the normalized
 * 1-to-5 star distribution synchronized with the active filters.
 */
export function FeedbackSummaryStrip({
  summary,
  isLoading,
  errorMessage,
}: FeedbackSummaryStripProps) {
  if (errorMessage) {
    return (
      <Alert variant="destructive" data-testid="feedback-summary-error">
        <AlertDescription>{errorMessage}</AlertDescription>
      </Alert>
    );
  }

  if (isLoading && !summary) {
    return (
      <p role="status" className="text-sm text-nt-ink-muted">
        Đang tải tổng hợp đánh giá trải nghiệm…
      </p>
    );
  }

  if (!summary) {
    return null;
  }

  const distribution = normalizeRatingDistribution(summary.ratingDistribution);
  const totalRatings = RATING_STARS.reduce((sum, star) => sum + distribution[star], 0);

  return (
    <section
      data-testid="feedback-summary-strip"
      aria-label="Tổng hợp đánh giá trải nghiệm"
      className="space-y-4"
    >
      <div className="overflow-hidden rounded-nt-pane border border-nt-rule bg-nt-rule">
        <div className="grid grid-cols-1 gap-px sm:grid-cols-2 lg:grid-cols-4">
          <div className="bg-nt-surface p-4">
            <p className="text-xs font-semibold text-nt-ink-muted">Tổng đánh giá trải nghiệm</p>
            <p
              data-testid="feedback-summary-total"
              className="font-tabular mt-2 text-2xl font-bold text-nt-ink"
            >
              {formatCount(summary.totalFeedbacks)}
            </p>
          </div>
          <div className="bg-nt-surface p-4">
            <p className="text-xs font-semibold text-nt-ink-muted">Điểm trung bình</p>
            <p
              data-testid="feedback-summary-average"
              className="font-tabular mt-2 text-2xl font-bold text-nt-ink"
            >
              {formatCsat(summary.averageRating)}/5
            </p>
          </div>
          <div className="bg-nt-surface p-4">
            <p className="text-xs font-semibold text-nt-ink-muted">Tỷ lệ hài lòng (CSAT)</p>
            <p
              data-testid="feedback-summary-csat"
              className="font-tabular mt-2 text-2xl font-bold text-nt-ink"
            >
              {formatPercent(summary.csatPercentage)}
            </p>
          </div>
          <div className="bg-nt-surface p-4">
            <p className="text-xs font-semibold text-nt-ink-muted">Đánh giá tiêu cực</p>
            <p
              data-testid="feedback-summary-negative"
              className="font-tabular mt-2 text-2xl font-bold text-nt-ink"
            >
              {formatCount(summary.negativeCount)}
            </p>
          </div>
        </div>
      </div>

      <div
        aria-label="Phân bố đánh giá theo số sao"
        className="rounded-nt-pane border border-nt-rule bg-nt-surface p-5"
      >
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-nt-ink">Phân bố đánh giá theo số sao</h2>
          <p className="text-xs text-nt-ink-muted">
            Số lượng đánh giá trải nghiệm theo thang điểm 1 đến 5 sao.
          </p>
        </div>

        <div className="mt-4 space-y-3">
          {RATING_STARS.map((star) => {
            const count = distribution[star];
            const share = totalRatings > 0 ? clampPercentage((count / totalRatings) * 100) : 0;
            return (
              <div
                key={star}
                data-testid="feedback-summary-rating-bar"
                data-star={star}
                className="space-y-1"
              >
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="font-medium text-nt-ink">{star} sao</span>
                  <span className="font-tabular text-nt-ink-muted">
                    {formatCount(count)} · {formatPercent(share)}
                  </span>
                </div>
                <div aria-hidden="true" className="h-2.5 overflow-hidden rounded-full bg-nt-well">
                  <div className="h-full rounded-full bg-nt-brand" style={{ width: `${share}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
