import { BoardSkeleton, Skeleton } from '@/components/ui/skeleton';

/**
 * Route-segment loading boundary for Counter Staff routes under `/<tenantSlug>/counter/*`.
 * Preserves Operational mode surface tokens (`bg-nt-paper`, `bg-nt-surface`).
 */
export default function CounterLoading() {
  return (
    <main data-mode="operational" className="flex-1 bg-nt-paper px-4 py-5 text-nt-ink sm:px-6">
      <div className="space-y-4">
        <div
          aria-hidden="true"
          className="flex flex-wrap items-center justify-between gap-3 rounded-nt-pane border border-nt-rule bg-nt-surface px-4 py-3"
        >
          <div className="space-y-1.5">
            <Skeleton className="h-5 w-44" />
            <Skeleton className="h-3.5 w-64 max-w-full" />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-9 w-28" />
            <Skeleton className="h-9 w-24" />
          </div>
        </div>

        <BoardSkeleton
          columns={3}
          cardsPerColumn={3}
          showDock
          label="Đang tải bảng điều phối quầy..."
        />
      </div>
    </main>
  );
}
