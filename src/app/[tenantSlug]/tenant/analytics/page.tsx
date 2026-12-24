import type { Metadata } from 'next';
import { Suspense } from 'react';

import { CardListSkeleton, KpiGridSkeleton } from '@/components/ui/skeleton';
import { TenantAnalyticsScreen } from '@/features/tenant-admin/analytics/analytics-screen';
import { getServerAuthCookies } from '@/lib/auth/session-cookies';

export const metadata: Metadata = {
  title: 'Phân tích và báo cáo — NextTurn',
};

export interface TenantAnalyticsPageProps {
  params: Promise<{ tenantSlug: string }>;
}

/**
 * Tenant Administrator Analytics and reports page at `/<tenantSlug>/tenant/analytics`.
 * Authorization is enforced by `TenantAdminLayout`.
 */
export default async function TenantAnalyticsPage({ params }: TenantAnalyticsPageProps) {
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
              Phân tích và báo cáo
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
              <KpiGridSkeleton count={4} columns={4} label="Đang tải dữ liệu phân tích…" />
              <CardListSkeleton count={2} columns={2} itemHeightClassName="h-44" decorative />
            </div>
          }
        >
          <TenantAnalyticsScreen tenantSlug={tenantSlug} />
        </Suspense>
      </div>
    </main>
  );
}
