'use client';

import { Star } from 'lucide-react';

import { QueryErrorBanner } from '@/components/ui/query-error-banner';
import { ScrollableRegion } from '@/components/ui/scrollable-region';
import { TableSkeleton } from '@/components/ui/skeleton';
import { RATING_STARS } from '@/features/tenant-admin/analytics/analytics-model';
import { TablePagination } from '@/features/tenant-admin/components/table-pagination';
import { clampPage, type PageSize, type PaginatedResult } from '@/lib/bff/pagination';
import { cn } from '@/lib/utils';

import {
  FEEDBACK_EMPTY_MESSAGE,
  formatFeedbackComment,
  formatFeedbackTimestamp,
  getCriteriaTags,
} from './feedback-model';
import type { FeedbackItem } from './feedback.schema';

export interface FeedbackTableProps {
  data: PaginatedResult<FeedbackItem> | undefined;
  isLoading: boolean;
  errorMessage: string | null;
  onRetry?: () => void;
  isRetrying?: boolean;
  page: number;
  size: PageSize;
  onPageChange: (nextPage: number) => void;
  onSizeChange: (nextSize: PageSize) => void;
}

function RatingBadge({ score, negative }: { score: number; negative: boolean }) {
  return (
    <span
      data-testid="feedback-rating-badge"
      data-negative={negative ? 'true' : 'false'}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-nt-control border px-2 py-0.5 text-xs font-semibold',
        negative
          ? 'border-nt-crimson-border bg-nt-crimson-wash text-nt-crimson-ink'
          : 'border-nt-brand-border bg-nt-brand-wash text-nt-brand'
      )}
    >
      <span aria-hidden="true" className="inline-flex items-center gap-0.5">
        {RATING_STARS.map((star) => (
          <Star
            key={star}
            className={cn('h-3 w-3', star <= score ? 'fill-current' : 'opacity-30')}
            strokeWidth={1.5}
          />
        ))}
      </span>
      <span>{score}/5</span>
    </span>
  );
}

/**
 * Paginated Customer Feedback table. Renders ticket, customer, service, and
 * Service Point (Điểm phục vụ) context plus the star badge with negative
 * highlight, criteria tags, trimmed comment text, and browser-local
 * UTC-converted timestamp.
 */
export function FeedbackTable({
  data,
  isLoading,
  errorMessage,
  onRetry,
  isRetrying,
  page,
  size,
  onPageChange,
  onSizeChange,
}: FeedbackTableProps) {
  if (errorMessage) {
    return (
      <QueryErrorBanner
        message={errorMessage}
        onRetry={onRetry}
        isRetrying={isRetrying}
        data-testid="feedback-list-error"
      />
    );
  }

  if (isLoading && !data) {
    return <TableSkeleton rows={5} columns={5} label="Đang tải danh sách đánh giá trải nghiệm…" />;
  }

  if (!data) {
    return null;
  }

  if (data.items.length === 0) {
    return (
      <section
        data-testid="feedback-empty-state"
        className="rounded-nt-pane border border-nt-rule bg-nt-surface p-6 text-sm text-nt-ink-muted"
      >
        {FEEDBACK_EMPTY_MESSAGE}
      </section>
    );
  }

  return (
    <section className="overflow-hidden rounded-nt-pane border border-nt-rule bg-nt-surface focus-within:overflow-visible">
      <ScrollableRegion
        aria-label="Bảng danh sách đánh giá trải nghiệm"
        className="rounded-t-nt-pane"
      >
        <table className="min-w-full divide-y divide-nt-rule text-sm">
          <caption className="sr-only">Danh sách đánh giá trải nghiệm</caption>
          <thead>
            <tr className="bg-nt-well text-left text-xs uppercase tracking-wide text-nt-ink-muted">
              <th scope="col" className="px-3 py-2 font-semibold">
                Mã phiếu
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Khách hàng
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Dịch vụ
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Điểm phục vụ
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Mức sao
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Tiêu chí
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Nhận xét
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Thời gian
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-nt-rule">
            {data.items.map((row) => {
              const tags = getCriteriaTags(row.criteriaRatings);
              const comment = formatFeedbackComment(row.comment);
              const timestamp = formatFeedbackTimestamp(row.createdAt);
              return (
                <tr
                  key={row.id}
                  data-testid="feedback-row"
                  data-negative={row.negativeFlag ? 'true' : 'false'}
                  className={cn(row.negativeFlag && 'bg-nt-crimson-wash/40')}
                >
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-nt-ink">
                    {row.ticketCode || '—'}
                  </td>
                  <td className="px-3 py-2">
                    <div className="font-medium text-nt-ink">{row.customerName || '—'}</div>
                    {row.customerPhone && (
                      <div className="font-mono text-xs text-nt-ink-muted">{row.customerPhone}</div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-nt-ink">{row.serviceName || '—'}</td>
                  <td className="px-3 py-2 text-nt-ink">{row.providerName || '—'}</td>
                  <td className="whitespace-nowrap px-3 py-2">
                    <RatingBadge score={row.ratingScore} negative={row.negativeFlag} />
                  </td>
                  <td className="px-3 py-2">
                    {tags.length > 0 ? (
                      <ul className="flex flex-wrap gap-1">
                        {tags.map((tag) => (
                          <li
                            key={tag}
                            data-testid="feedback-criteria-tag"
                            className="inline-flex items-center rounded-nt-instrument border border-nt-rule bg-nt-well px-1.5 py-0.5 text-[11px] text-nt-ink-muted"
                          >
                            {tag}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="max-w-[280px] px-3 py-2 text-nt-ink">{comment || '—'}</td>
                  <td className="whitespace-nowrap px-3 py-2 font-tabular text-xs text-nt-ink-muted">
                    {timestamp}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollableRegion>
      <TablePagination
        page={clampPage(page, data.totalPages)}
        size={size}
        totalElements={data.totalElements}
        totalPages={data.totalPages}
        onPageChange={onPageChange}
        onSizeChange={onSizeChange}
      />
    </section>
  );
}
