import { KpiGridSkeleton, Skeleton, TableSkeleton } from '@/components/ui/skeleton';

/**
 * Route-segment loading boundary for Platform Governance console routes under `/admin/(console)/*`.
 * Preserves Platform Governance surface tokens (`bg-nt-platform-surface`).
 */
export default function AdminConsoleLoading() {
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div aria-hidden="true" className="space-y-2 border-b border-nt-rule pb-4">
        <Skeleton className="h-7 w-60" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>

      <KpiGridSkeleton
        count={4}
        columns={4}
        surface="platform"
        label="Đang tải cổng quản trị nền tảng..."
      />
      <TableSkeleton rows={6} columns={6} surface="platform" decorative />
    </div>
  );
}
