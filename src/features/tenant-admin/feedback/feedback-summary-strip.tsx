'use client';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { KpiGridSkeleton } from '@/components/ui/skeleton';
import {
  formatCount,
  formatCsat,
  formatPercent,
} from '@/features/tenant-admin/overview/overview-model';
import { RatingDistributionCard } from '@/features/tenant-admin/shared/rating-distribution-card';

import type { FeedbackSummaryResponse } from './feedback.schema';

export interface FeedbackSummaryStripProps {
  summary: FeedbackSummaryResponse | undefined;
  isLoading: boolean;
  errorMessage: string | null;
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
      <KpiGridSkeleton count={4} columns={4} label="Đang tải tổng hợp đánh giá trải nghiệm…" />
    );
  }

  if (!summary) {
    return null;
  }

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
              {formatCsat(summary.averageRating)}/{formatCsat(5)}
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

      <RatingDistributionCard ratingDistribution={summary.ratingDistribution} />
    </section>
  );
}
