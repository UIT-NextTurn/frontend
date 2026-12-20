import type { Metadata } from 'next';

import { TenantAdminOverviewScreen } from '@/features/tenant-admin/overview/overview-screen';
import { getServerAuthCookies } from '@/lib/auth/session-cookies';

export const metadata: Metadata = {
  title: 'Quản trị viên cơ sở — NextTurn',
};

export interface TenantRouteProps {
  params: Promise<{ tenantSlug: string }>;
}

/**
 * Tenant Administrator Live Operations Overview at `/<tenantSlug>/tenant`.
 * Authorization is enforced by `TenantAdminLayout`.
 */
export default async function TenantAdminPage({ params }: TenantRouteProps) {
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
            <h1 className="text-xl font-semibold tracking-tight text-nt-ink">Tổng quan cơ sở</h1>
          </div>

          {(fullName || email) && (
            <div className="text-right text-xs text-nt-ink-muted">
              {fullName && <p className="font-semibold text-nt-ink">{fullName}</p>}
              {email && <p className="font-mono">{email}</p>}
            </div>
          )}
        </header>

        <TenantAdminOverviewScreen tenantSlug={tenantSlug} />
      </div>
    </main>
  );
}
