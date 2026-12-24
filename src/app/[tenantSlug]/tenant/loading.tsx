import { KpiGridSkeleton, Skeleton, TableSkeleton } from '@/components/ui/skeleton';

/**
 * Route-segment loading boundary for Tenant Administrator routes under `/<tenantSlug>/tenant/*`.
 * Preserves Operational mode surface tokens (`bg-nt-paper`, `bg-nt-surface`).
 */
export default function TenantAdminLoading() {
  return (
    <main data-mode="operational" className="flex-1 bg-nt-paper px-4 py-6 text-nt-ink sm:px-6">
      <div className="mx-auto max-w-[1120px] space-y-6">
        <div aria-hidden="true" className="space-y-2 border-b border-nt-rule pb-4">
          <div className="flex items-center gap-2">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-5 w-28" />
          </div>
          <Skeleton className="h-7 w-56" />
        </div>

        <KpiGridSkeleton count={4} columns={4} label="Đang tải cổng quản trị cơ sở..." />
        <TableSkeleton rows={5} columns={6} decorative />
      </div>
    </main>
  );
}
