'use client';

import {
  RATING_STARS,
  normalizeRatingDistribution,
} from '@/features/tenant-admin/analytics/analytics-model';
import { formatCount, formatPercent } from '@/features/tenant-admin/overview/overview-model';

import { clampPercentage } from './tenant-admin-helpers';

export interface RatingDistributionCardProps {
  ratingDistribution: Record<string, number> | null | undefined;
}

/**
 * Normalized 1-to-5 star distribution card shared by the Customer Feedback
 * summary strip and the analytics satisfaction trends tab.
 */
export function RatingDistributionCard({ ratingDistribution }: RatingDistributionCardProps) {
  const distribution = normalizeRatingDistribution(ratingDistribution);
  const totalRatings = RATING_STARS.reduce((sum, star) => sum + distribution[star], 0);

  return (
    <section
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
              data-testid="rating-distribution-bar"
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
    </section>
  );
}
