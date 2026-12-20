import { cn } from '@/lib/utils';

export type OperationalEntityStatus = 'ACTIVE' | 'INACTIVE';

export interface TenantStatusBadgeProps {
  status: OperationalEntityStatus;
  className?: string;
}

/**
 * Semantic status pill for ACTIVE / INACTIVE operational entities
 * (Services, Staff, Service Points, Reception Points).
 */
export function TenantStatusBadge({ status, className }: TenantStatusBadgeProps) {
  const isActive = status === 'ACTIVE';

  return (
    <span
      data-status={status}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-nt-control border px-2 py-0.5 text-xs font-semibold whitespace-nowrap',
        isActive
          ? 'border-nt-brand-border bg-nt-brand-wash text-nt-brand'
          : 'border-nt-rule bg-nt-well text-nt-ink-muted',
        className
      )}
    >
      <span
        aria-hidden="true"
        className={cn('h-1.5 w-1.5 rounded-full', isActive ? 'bg-nt-brand' : 'bg-nt-ink-subtle')}
      />
      <span>{isActive ? 'Hoạt động' : 'Ngừng hoạt động'}</span>
    </span>
  );
}
