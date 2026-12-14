import type { Metadata } from 'next';
import Link from 'next/link';

import { LogoutButton } from '@/features/auth/logout-button';
import { authorizeTenantPortal } from '@/features/auth/tenant-portal-shell';
import { TenantWidgetSetupScreen } from '@/features/widget/tenant-widget-setup-screen';
import { loadTenantWidgetSetup } from '@/lib/widget/widget-setup';

export const metadata: Metadata = {
  title: 'Tích hợp Widget đặt lịch - NextTurn',
};

export interface TenantWidgetSetupPageProps {
  params: Promise<{ tenantSlug: string }>;
}

/**
 * Read-only `Tenant Administrator` Widget setup route at `/<tenantSlug>/tenant/widget`.
 * Enforces Tenant-scoped `TENANT_ADMIN` authorization and renders a standalone minimal
 * Operational wrapper ready to adopt the `TRK-08A` Tenant Administrator layout later.
 */
export default async function TenantWidgetSetupPage({ params }: TenantWidgetSetupPageProps) {
  const { tenantSlug } = await params;
  const authorization = await authorizeTenantPortal({
    tenantSlug,
    requiredRole: 'TENANT_ADMIN',
  });

  if (!authorization.authorized) {
    return authorization.deniedView;
  }

  const setup = await loadTenantWidgetSetup(tenantSlug);
  const { session } = authorization;

  return (
    <main data-mode="operational" className="min-h-screen bg-nt-paper text-nt-ink">
      <header className="border-b border-nt-rule bg-nt-surface">
        <div className="mx-auto flex max-w-[960px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center rounded-nt-control border border-nt-brand-border bg-nt-brand-wash px-2.5 py-1 text-xs font-semibold text-nt-brand">
              Quản trị viên cơ sở
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-nt-instrument border border-nt-rule bg-nt-well px-2.5 py-1 font-mono text-xs text-nt-ink-muted">
              <span>Mã cơ sở:</span>
              <strong className="font-semibold text-nt-ink">{session.tenantCode}</strong>
            </span>
            <Link
              href={`/${encodeURIComponent(tenantSlug)}/tenant`}
              className="text-xs font-medium text-nt-brand underline-offset-4 hover:underline"
            >
              Tổng quan cơ sở
            </Link>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs font-medium text-nt-ink-muted">{session.fullName}</span>
            <LogoutButton />
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-[960px] px-4 py-8 sm:px-6">
        <TenantWidgetSetupScreen setup={setup} />
      </div>
    </main>
  );
}
