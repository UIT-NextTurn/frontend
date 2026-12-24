import type { Metadata } from 'next';
import { Suspense } from 'react';

import { KpiGridSkeleton, TableSkeleton } from '@/components/ui/skeleton';
import { PlatformOverviewScreen } from '@/features/platform/platform-overview-screen';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Tổng quan nền tảng — NextTurn',
};

export default function AdminOverviewPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl space-y-6">
          <KpiGridSkeleton
            count={4}
            columns={4}
            surface="platform"
            label="Đang tải tổng quan nền tảng..."
          />
          <TableSkeleton rows={5} columns={5} surface="platform" decorative />
        </div>
      }
    >
      <PlatformOverviewScreen />
    </Suspense>
  );
}
