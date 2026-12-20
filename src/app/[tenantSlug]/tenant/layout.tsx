import type { ReactNode } from 'react';

import { authorizeTenantPortal } from '@/features/auth/tenant-portal-shell';
import { TenantAdminShell } from '@/features/tenant-admin/tenant-admin-shell';

export interface TenantAdminLayoutProps {
  params: Promise<{ tenantSlug: string }>;
  children: ReactNode;
}

/**
 * Server-guarded Operational layout for all Tenant Administrator routes under `/<tenantSlug>/tenant/*`.
 */
export default async function TenantAdminLayout({ params, children }: TenantAdminLayoutProps) {
  const { tenantSlug } = await params;
  const authorization = await authorizeTenantPortal({
    tenantSlug,
    requiredRole: 'TENANT_ADMIN',
  });

  if (!authorization.authorized) {
    return authorization.deniedView;
  }

  const { session } = authorization;

  return (
    <TenantAdminShell
      tenantSlug={tenantSlug}
      tenantCode={session.tenantCode ?? tenantSlug}
      fullName={session.fullName}
      email={session.email}
    >
      {children}
    </TenantAdminShell>
  );
}
