'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

import type { FeedbackFilterState } from './feedback-model';
import { FEEDBACK_RATING_SCORES, type FeedbackRatingScore } from './feedback.schema';

export interface FeedbackFilterOption {
  value: string;
  label: string;
}

export interface FeedbackFilterToolbarProps {
  filters: FeedbackFilterState;
  dateError: string | null;
  services: FeedbackFilterOption[];
  providers: FeedbackFilterOption[];
  onRatingScoreChange: (value: FeedbackRatingScore | null) => void;
  onNegativeOnlyToggle: () => void;
  onServiceChange: (value: string) => void;
  onProviderChange: (value: string) => void;
  onFromDateChange: (value: string) => void;
  onToDateChange: (value: string) => void;
}

const SELECT_CLASSNAME =
  'h-11 rounded-nt-control border border-nt-rule bg-nt-surface px-3 text-sm text-nt-ink focus:border-nt-brand focus:outline-none';

/**
 * `nuqs`-backed filter toolbar for the Customer Feedback monitor. The star
 * filter is constrained strictly to 1..5 and the provider filter is labeled
 * Điểm phục vụ. No sort or direction controls are exposed.
 */
export function FeedbackFilterToolbar({
  filters,
  dateError,
  services,
  providers,
  onRatingScoreChange,
  onNegativeOnlyToggle,
  onServiceChange,
  onProviderChange,
  onFromDateChange,
  onToDateChange,
}: FeedbackFilterToolbarProps) {
  return (
    <section aria-label="Bộ lọc đánh giá trải nghiệm" className="space-y-3">
      <div className="flex flex-wrap items-end gap-3 rounded-nt-pane border border-nt-rule bg-nt-surface p-3.5">
        <label className="flex flex-col gap-1 text-xs font-medium text-nt-ink-muted">
          <span>Số sao</span>
          <select
            aria-label="Số sao"
            value={filters.ratingScore === null ? '' : String(filters.ratingScore)}
            onChange={(event) => {
              const value = event.target.value;
              const matched = FEEDBACK_RATING_SCORES.find((score) => String(score) === value);
              onRatingScoreChange(matched ?? null);
            }}
            className={SELECT_CLASSNAME}
          >
            <option value="">Tất cả mức sao</option>
            {FEEDBACK_RATING_SCORES.map((score) => (
              <option key={score} value={score}>
                {score} sao
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium text-nt-ink-muted">
          <span>Dịch vụ</span>
          <select
            aria-label="Dịch vụ"
            value={filters.serviceId ?? ''}
            onChange={(event) => onServiceChange(event.target.value)}
            className={SELECT_CLASSNAME}
          >
            <option value="">Tất cả dịch vụ</option>
            {filters.serviceId && !services.some((item) => item.value === filters.serviceId) && (
              <option value={filters.serviceId}>{filters.serviceId}</option>
            )}
            {services.map((service) => (
              <option key={service.value} value={service.value}>
                {service.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium text-nt-ink-muted">
          <span>Điểm phục vụ</span>
          <select
            aria-label="Điểm phục vụ"
            value={filters.providerId ?? ''}
            onChange={(event) => onProviderChange(event.target.value)}
            className={SELECT_CLASSNAME}
          >
            <option value="">Tất cả điểm phục vụ</option>
            {filters.providerId && !providers.some((item) => item.value === filters.providerId) && (
              <option value={filters.providerId}>{filters.providerId}</option>
            )}
            {providers.map((provider) => (
              <option key={provider.value} value={provider.value}>
                {provider.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium text-nt-ink-muted">
          <span>Từ ngày</span>
          <Input
            type="date"
            aria-label="Từ ngày"
            value={filters.fromDate ?? ''}
            onChange={(event) => onFromDateChange(event.target.value)}
            className="w-[160px]"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium text-nt-ink-muted">
          <span>Đến ngày</span>
          <Input
            type="date"
            aria-label="Đến ngày"
            value={filters.toDate ?? ''}
            onChange={(event) => onToDateChange(event.target.value)}
            className="w-[160px]"
          />
        </label>

        <Button
          type="button"
          variant="secondary"
          aria-pressed={filters.negativeOnly}
          data-testid="feedback-negative-toggle"
          onClick={onNegativeOnlyToggle}
          className={cn(
            filters.negativeOnly &&
              'border-nt-crimson-border bg-nt-crimson-wash text-nt-crimson-ink hover:bg-nt-crimson-wash'
          )}
        >
          Chỉ xem đánh giá tiêu cực
        </Button>

        {dateError && (
          <p
            role="alert"
            data-testid="feedback-date-error"
            className="w-full rounded-nt-control border border-nt-crimson-border bg-nt-crimson-wash px-3 py-2 text-sm text-nt-crimson-ink"
          >
            {dateError}
          </p>
        )}
      </div>
    </section>
  );
}
