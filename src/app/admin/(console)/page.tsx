import { Suspense } from 'react';

import { PlatformOverviewScreen } from '@/features/platform/platform-overview-screen';

export const dynamic = 'force-dynamic';

export default function AdminOverviewPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl rounded-nt-pane border border-nt-rule bg-nt-platform-surface p-6 text-sm text-nt-ink-muted">
          Đang tải tổng quan nền tảng...
        </div>
      }
    >
      <PlatformOverviewScreen />
    </Suspense>
  );
}
