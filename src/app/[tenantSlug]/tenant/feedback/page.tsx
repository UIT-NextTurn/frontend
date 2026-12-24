import type { Metadata } from 'next';
import { Suspense } from 'react';

import { KpiGridSkeleton, TableSkeleton } from '@/components/ui/skeleton';
import { TenantFeedbackScreen } from '@/features/tenant-admin/feedback/feedback-screen';
import { getServerAuthCookies } from '@/lib/auth/session-cookies';

export const metadata: Metadata = {
  title: 'Đánh giá trải nghiệm — NextTurn',
};

export interface TenantFeedbackPageProps {
  params: Promise<{ tenantSlug: string }>;
}

/**
 * Tenant Administrator Customer Feedback monitor page at `/<tenantSlug>/tenant/feedback`.
 * Authorization is enforced by `TenantAdminLayout`.
 */
export default async function TenantFeedbackPage({ params }: TenantFeedbackPageProps) {
  const { tenantSlug } = await params;
  const { session } = await getServerAuthCookies();
  const tenantCode = session?.tenantCode ?? tenantSlug;
  const fullName = session?.fullName ?? '';
  const email = session?.email ?? '';

  return (
    <main data-mode="operational" className="flex-1 bg-nt-paper px-4 py-6 text-nt-ink sm:px-6">
      <div className="mx-auto max-w-[1120px] space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-nt-rule pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-nt-control border border-nt-brand-border bg-nt-brand-wash px-2.5 py-0.5 text-xs font-semibold text-nt-brand">
                Quản trị viên cơ sở
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-nt-instrument border border-nt-rule bg-nt-well px-2 py-0.5 font-mono text-xs text-nt-ink-muted">
                <span>Mã cơ sở:</span>
                <strong className="font-semibold text-nt-ink">{tenantCode}</strong>
              </span>
            </div>
            <h1 className="text-xl font-semibold tracking-tight text-nt-ink">
              Đánh giá trải nghiệm
            </h1>
          </div>

          {(fullName || email) && (
            <div className="text-right text-xs text-nt-ink-muted">
              {fullName && <p className="font-semibold text-nt-ink">{fullName}</p>}
              {email && <p className="font-mono">{email}</p>}
            </div>
          )}
        </header>

        <Suspense
          fallback={
            <div className="space-y-5">
              <KpiGridSkeleton count={4} columns={4} label="Đang tải đánh giá trải nghiệm…" />
              <TableSkeleton rows={5} columns={5} decorative />
            </div>
          }
        >
          <TenantFeedbackScreen tenantSlug={tenantSlug} />
        </Suspense>
      </div>
    </main>
  );
}
