'use client';

import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  RATING_STARS,
  normalizeRatingDistribution,
} from '@/features/tenant-admin/analytics/analytics-model';
import type { FeedbackTrendAnalytics } from '@/features/tenant-admin/analytics/analytics.schema';
import { CsatTrendChart } from '@/features/tenant-admin/analytics/feedback-charts';
import {
  formatCount,
  formatCsat,
  formatPercent,
} from '@/features/tenant-admin/overview/overview-model';

export interface FeedbackTabProps {
  analytics: FeedbackTrendAnalytics | undefined;
  isLoading: boolean;
  errorMessage: string | null;
}

function clampPercentage(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(100, Math.max(0, value));
}

function RatingDistributionBars({ analytics }: { analytics: FeedbackTrendAnalytics }) {
  const distribution = normalizeRatingDistribution(analytics.ratingDistribution);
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

function FeedbackKpis({ analytics }: { analytics: FeedbackTrendAnalytics }) {
  return (
    <section
      aria-label="Chỉ số xu hướng hài lòng"
      className="overflow-hidden rounded-nt-pane border border-nt-rule bg-nt-rule"
    >
      <div className="grid grid-cols-1 gap-px sm:grid-cols-2 lg:grid-cols-4">
        <div className="bg-nt-surface p-4">
          <p className="text-xs font-semibold text-nt-ink-muted">Tổng đánh giá trải nghiệm</p>
          <p
            data-testid="feedback-total"
            className="font-tabular mt-2 text-2xl font-bold text-nt-ink"
          >
            {formatCount(analytics.totalFeedbacks)}
          </p>
        </div>
        <div className="bg-nt-surface p-4">
          <p className="text-xs font-semibold text-nt-ink-muted">Điểm trung bình</p>
          <p
            data-testid="feedback-average-rating"
            className="font-tabular mt-2 text-2xl font-bold text-nt-ink"
          >
            {formatCsat(analytics.averageRating)}/5
          </p>
        </div>
        <div className="bg-nt-surface p-4">
          <p className="text-xs font-semibold text-nt-ink-muted">Tỷ lệ hài lòng (CSAT)</p>
          <p
            data-testid="feedback-csat"
            className="font-tabular mt-2 text-2xl font-bold text-nt-ink"
          >
            {formatPercent(analytics.csatPercentage)}
          </p>
        </div>
        <div className="bg-nt-surface p-4">
          <p className="text-xs font-semibold text-nt-ink-muted">Đánh giá tiêu cực</p>
          <p
            data-testid="feedback-negative"
            className="font-tabular mt-2 text-2xl font-bold text-nt-ink"
          >
            {formatCount(analytics.negativeCount)}
          </p>
        </div>
      </div>
    </section>
  );
}

/**
 * Tab 3 (`Xu hướng hài lòng`) visualising CSAT KPIs, normalized 1-to-5 star
 * distribution bars, and weekly/monthly CSAT trend charts.
 */
export function FeedbackTab({ analytics, isLoading, errorMessage }: FeedbackTabProps) {
  if (errorMessage) {
    return (
      <Alert variant="destructive" data-testid="feedback-error">
        <AlertDescription>{errorMessage}</AlertDescription>
      </Alert>
    );
  }

  if (isLoading && !analytics) {
    return (
      <p role="status" className="text-sm text-nt-ink-muted">
        Đang tải dữ liệu xu hướng hài lòng…
      </p>
    );
  }

  if (!analytics) {
    return null;
  }

  return (
    <div data-testid="feedback-tab-mount" className="space-y-5">
      <FeedbackKpis analytics={analytics} />
      <RatingDistributionBars analytics={analytics} />

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-nt-pane border border-nt-rule bg-nt-surface p-5">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-nt-ink">Xu hướng CSAT theo tuần</h2>
            <p className="text-xs text-nt-ink-muted">
              Tỷ lệ hài lòng theo tuần (YYYY-Www) trong khoảng thời gian đã chọn.
            </p>
          </div>
          <CsatTrendChart
            points={analytics.weeklyTrends}
            testId="weekly-csat-chart"
            ariaLabel="Biểu đồ xu hướng CSAT theo tuần"
            emptyMessage="Không có dữ liệu xu hướng theo tuần."
          />
        </section>

        <section className="rounded-nt-pane border border-nt-rule bg-nt-surface p-5">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-nt-ink">Xu hướng CSAT theo tháng</h2>
            <p className="text-xs text-nt-ink-muted">
              Tỷ lệ hài lòng theo tháng (YYYY-MM) trong khoảng thời gian đã chọn.
            </p>
          </div>
          <CsatTrendChart
            points={analytics.monthlyTrends}
            testId="monthly-csat-chart"
            ariaLabel="Biểu đồ xu hướng CSAT theo tháng"
            emptyMessage="Không có dữ liệu xu hướng theo tháng."
          />
        </section>
      </div>
    </div>
  );
}
