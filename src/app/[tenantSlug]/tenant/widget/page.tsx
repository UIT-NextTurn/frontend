import type { Metadata } from 'next';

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
 * Renders inside `TenantAdminLayout` (`TenantAdminShell`), which owns the persistent
 * navigation rail, facility badge, and logout controls.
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

  return (
    <main data-mode="operational" className="flex-1 bg-nt-paper text-nt-ink">
      <div className="mx-auto w-full max-w-[960px] px-4 py-8 sm:px-6">
        <TenantWidgetSetupScreen setup={setup} />
      </div>
    </main>
  );
}
