import type { Metadata } from 'next';
import { Suspense } from 'react';

import { TableSkeleton } from '@/components/ui/skeleton';
import { TenantLifecycleScreen } from '@/features/platform/tenant-lifecycle-screen';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Quản lý cơ sở — NextTurn',
};

export default function AdminTenantsPage() {
  return (
    <Suspense
      fallback={
        <TableSkeleton
          rows={6}
          columns={6}
          surface="platform"
          label="Đang tải danh sách cơ sở..."
          className="mx-auto max-w-6xl"
        />
      }
    >
      <TenantLifecycleScreen />
    </Suspense>
  );
}
