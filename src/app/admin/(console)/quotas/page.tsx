import { Suspense } from 'react';

import { TableSkeleton } from '@/components/ui/skeleton';
import { QuotaWatchboardScreen } from '@/features/platform/quota-watchboard-screen';

export const dynamic = 'force-dynamic';

export default function AdminQuotasPage() {
  return (
    <Suspense
      fallback={
        <TableSkeleton
          rows={6}
          columns={6}
          surface="platform"
          label="Đang tải bảng giám sát hạn ngạch..."
          className="mx-auto max-w-6xl"
        />
      }
    >
      <QuotaWatchboardScreen />
    </Suspense>
  );
}
