'use client';

import { LoaderCircle } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface QueryErrorBannerProps {
  message: string;
  onRetry?: () => void;
  isRetrying?: boolean;
  retryLabel?: string;
  retryingLabel?: string;
  onDismiss?: () => void;
  dismissLabel?: string;
  'data-testid'?: string;
  className?: string;
}

/**
 * Shared destructive error banner with optional inline retry and dismiss actions
 * for admin console query and mutation error states.
 */
export function QueryErrorBanner({
  message,
  onRetry,
  isRetrying = false,
  retryLabel = 'Thử lại',
  retryingLabel = 'Đang thử lại…',
  onDismiss,
  dismissLabel = 'Đóng',
  'data-testid': dataTestId,
  className,
}: QueryErrorBannerProps) {
  const hasActions = Boolean(onRetry || onDismiss);

  return (
    <Alert
      variant="destructive"
      data-testid={dataTestId}
      className={cn('flex flex-wrap items-center justify-between gap-3', className)}
    >
      <AlertDescription>{message}</AlertDescription>
      {hasActions && (
        <div className="flex items-center gap-2">
          {onRetry && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isRetrying}
              aria-busy={isRetrying ? 'true' : undefined}
              onClick={onRetry}
            >
              {isRetrying && (
                <LoaderCircle
                  className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              )}
              <span>{isRetrying ? retryingLabel : retryLabel}</span>
            </Button>
          )}
          {onDismiss && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onDismiss}
              className="text-xs text-nt-crimson-ink underline hover:bg-nt-crimson-border/20"
            >
              {dismissLabel}
            </Button>
          )}
        </div>
      )}
    </Alert>
  );
}
