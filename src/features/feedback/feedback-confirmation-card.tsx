'use client';

import { CheckCircle2, Star } from 'lucide-react';
import Link from 'next/link';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { FEEDBACK_RATING_LABELS } from '@/features/feedback/star-rating';
import { focusRing } from '@/lib/focus-ring';
import { cn } from '@/lib/utils';

export interface FeedbackConfirmationCardProps {
  ratingScore: number;
  tenantSlug?: string;
}

/**
 * Terminal success card. Once shown, the Customer Feedback form is replaced
 * entirely so the same feedback cannot be submitted twice from this page.
 */
export function FeedbackConfirmationCard({
  ratingScore,
  tenantSlug,
}: FeedbackConfirmationCardProps) {
  const label = FEEDBACK_RATING_LABELS[ratingScore] ?? '';

  return (
    <Card className="rounded-nt-ticket">
      <CardHeader className="space-y-3">
        <div className="flex h-12 w-12 items-center justify-center rounded-full border border-nt-moss-border bg-nt-moss-wash text-nt-moss-ink">
          <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
        </div>
        <CardTitle as="h1" className="text-lg">
          Cảm ơn bạn đã đánh giá
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-2 text-nt-amber-ink">
          <span
            role="img"
            aria-label={`${ratingScore} trên 5 sao`}
            className="inline-flex items-center gap-2"
          >
            {[1, 2, 3, 4, 5].map((score) => (
              <Star
                key={score}
                className="h-5 w-5"
                aria-hidden="true"
                fill={score <= ratingScore ? 'currentColor' : 'none'}
              />
            ))}
          </span>
          <span className="text-sm font-medium text-nt-ink">{label}</span>
        </div>
        <p className="text-sm leading-relaxed text-nt-ink-muted">
          Đánh giá của bạn đã được ghi nhận và không thể gửi lại cho lượt phục vụ này.
        </p>
        {tenantSlug ? (
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href={`/${encodeURIComponent(tenantSlug)}`}
              className={cn(
                'inline-flex min-h-[44px] items-center justify-center rounded-nt-control bg-nt-tenant-brand px-4 py-2 text-sm font-semibold text-nt-tenant-brand-contrast transition-colors hover:bg-nt-tenant-brand/90',
                focusRing()
              )}
            >
              Về trang dịch vụ
            </Link>
            <Link
              href={`/${encodeURIComponent(tenantSlug)}/book`}
              className={cn(
                'inline-flex min-h-[44px] items-center justify-center rounded-nt-control border border-nt-rule-strong bg-nt-surface px-4 py-2 text-sm font-semibold text-nt-ink transition-colors hover:bg-nt-paper',
                focusRing()
              )}
            >
              Đặt lịch hẹn mới
            </Link>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
