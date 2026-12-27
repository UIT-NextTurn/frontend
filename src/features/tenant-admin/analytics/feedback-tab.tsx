'use client';

import { QueryErrorBanner } from '@/components/ui/query-error-banner';
import { CardListSkeleton, KpiGridSkeleton } from '@/components/ui/skeleton';
import type { FeedbackTrendAnalytics } from '@/features/tenant-admin/analytics/analytics.schema';
import { CsatTrendChart } from '@/features/tenant-admin/analytics/feedback-charts';
import {
  formatCount,
  formatCsat,
  formatPercent,
} from '@/features/tenant-admin/overview/overview-model';
import { RatingDistributionCard } from '@/features/tenant-admin/shared/rating-distribution-card';

export interface FeedbackTabProps {
  analytics: FeedbackTrendAnalytics | undefined;
  isLoading: boolean;
  errorMessage: string | null;
  onRetry?: () => void;
  isRetrying?: boolean;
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
export function FeedbackTab({
  analytics,
  isLoading,
  errorMessage,
  onRetry,
  isRetrying,
}: FeedbackTabProps) {
  if (errorMessage) {
    return (
      <QueryErrorBanner
        message={errorMessage}
        onRetry={onRetry}
        isRetrying={isRetrying}
        data-testid="feedback-error"
      />
    );
  }

  if (isLoading && !analytics) {
    return (
      <div className="space-y-5">
        <KpiGridSkeleton count={4} columns={4} label="Đang tải dữ liệu xu hướng hài lòng…" />
        <CardListSkeleton count={2} columns={2} itemHeightClassName="h-44" decorative />
      </div>
    );
  }

  if (!analytics) {
    return null;
  }

  return (
    <div data-testid="feedback-tab-mount" className="space-y-5">
      <FeedbackKpis analytics={analytics} />
      <RatingDistributionCard ratingDistribution={analytics.ratingDistribution} />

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
