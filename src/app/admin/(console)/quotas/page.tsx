import { Suspense } from 'react';

import { QuotaWatchboardScreen } from '@/features/platform/quota-watchboard-screen';

export const dynamic = 'force-dynamic';

export default function AdminQuotasPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl rounded-nt-pane border border-nt-rule bg-nt-platform-surface p-6 text-sm text-nt-ink-muted">
          Đang tải bảng giám sát hạn ngạch...
        </div>
      }
    >
      <QuotaWatchboardScreen />
    </Suspense>
  );
}
