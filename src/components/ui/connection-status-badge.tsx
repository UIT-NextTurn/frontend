import { cva } from 'class-variance-authority';
import type { ComponentProps } from 'react';

import type { SseStatusLabel } from '@/lib/sse/types';
import { cn } from '@/lib/utils';

/** The only two connection labels allowed by ADR-0002. */
export const connectionStatusLabels = {
  syncing: 'Đang đồng bộ',
  disconnected: 'Mất kết nối',
} as const;

const connectionStatusBadgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-nt-control border px-2 py-0.5 text-xs font-semibold leading-[1.45] whitespace-nowrap',
  {
    variants: {
      label: {
        syncing: 'border-nt-brand-border bg-nt-brand-wash text-nt-brand',
        disconnected: 'border-nt-crimson-border bg-nt-crimson-wash text-nt-crimson-ink',
      },
    },
    defaultVariants: {
      label: 'syncing',
    },
  }
);

const connectionStatusDotVariants = cva('h-1.5 w-1.5 shrink-0 rounded-full', {
  variants: {
    label: {
      syncing: 'bg-nt-brand',
      disconnected: 'bg-nt-crimson-ink',
    },
  },
  defaultVariants: {
    label: 'syncing',
  },
});

const refreshButtonClassName =
  'inline-flex min-h-11 items-center justify-center rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm font-semibold text-nt-ink transition-colors hover:bg-nt-well focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-nt-brand';

export interface ConnectionStatusBadgeProps extends Omit<ComponentProps<'span'>, 'children'> {
  label: SseStatusLabel;
  /** Attended surfaces may expose `Làm mới`; the Lobby leaves this unset. */
  onRefresh?: () => void;
  refreshLabel?: string;
}

/**
 * Renders the two-label live connection badge. The optional refresh action is
 * a separate control so the badge itself never grows a third label.
 */
export function ConnectionStatusBadge({
  label,
  onRefresh,
  refreshLabel = 'Làm mới',
  className,
  ...props
}: ConnectionStatusBadgeProps) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)} {...props}>
      <span
        role="status"
        aria-live="polite"
        data-connection-status={label}
        className={connectionStatusBadgeVariants({ label })}
      >
        <span aria-hidden="true" className={connectionStatusDotVariants({ label })} />
        <span>{connectionStatusLabels[label]}</span>
      </span>
      {onRefresh ? (
        <button type="button" onClick={onRefresh} className={refreshButtonClassName}>
          {refreshLabel}
        </button>
      ) : null}
    </span>
  );
}
