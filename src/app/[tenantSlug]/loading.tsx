import { CardListSkeleton, Skeleton } from '@/components/ui/skeleton';

/**
 * Route-segment loading boundary for Customer workflows under `/<tenantSlug>/*`.
 * Preserves Customer mode surface tokens (`bg-nt-customer-canvas`, `bg-nt-customer-card`).
 */
export default function TenantCustomerLoading() {
  return (
    <main className="min-h-screen bg-nt-customer-canvas px-4 py-6 text-nt-ink">
      <div className="mx-auto w-full max-w-[640px] space-y-5">
        <div aria-hidden="true" className="space-y-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-7 w-56" />
          <Skeleton className="h-4 w-72 max-w-full" />
        </div>

        <CardListSkeleton
          count={4}
          itemHeightClassName="h-16"
          surface="customer"
          label="Đang tải trang dịch vụ..."
        />
      </div>
    </main>
  );
}
