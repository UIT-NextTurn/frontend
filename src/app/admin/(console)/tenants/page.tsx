import { Suspense } from 'react';

import { TenantLifecycleScreen } from '@/features/platform/tenant-lifecycle-screen';

export const dynamic = 'force-dynamic';

export default function AdminTenantsPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl rounded-nt-pane border border-nt-rule bg-nt-platform-surface p-6 text-sm text-nt-ink-muted">
          Đang tải danh sách cơ sở...
        </div>
      }
    >
      <TenantLifecycleScreen />
    </Suspense>
  );
}
