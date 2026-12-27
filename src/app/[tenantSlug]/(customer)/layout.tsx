import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { CustomerWebShell } from '@/features/customer/customer-web-shell';
import { DiscoveryUnavailable } from '@/features/discovery/discovery-unavailable';
import { fetchTenantProfile } from '@/features/discovery/tenant-profile';
import { resolveTenantBranding } from '@/lib/tenant/branding';

export interface CustomerRouteLayoutProps {
  children: ReactNode;
  params: Promise<{ tenantSlug: string }>;
}

/**
 * Shared public Customer route group layout (`src/app/[tenantSlug]/(customer)`).
 * Resolves the verified Tenant profile and branding once at the layout boundary
 * and mounts `CustomerWebShell` for all nine public Customer routes while
 * keeping operational, Lobby Display, and embedded Widget routes unaffected.
 */
export default async function CustomerRouteLayout({ children, params }: CustomerRouteLayoutProps) {
  const { tenantSlug } = await params;
  const profileResult = await fetchTenantProfile(tenantSlug);

  if (!profileResult.ok) {
    if (profileResult.status === 404) {
      notFound();
    }
    return (
      <DiscoveryUnavailable
        surface="customer"
        status={profileResult.status}
        message={profileResult.message}
      />
    );
  }

  const branding = resolveTenantBranding(tenantSlug);

  return (
    <CustomerWebShell
      tenantSlug={tenantSlug}
      tenantName={profileResult.profile.tenantName}
      tenantLogo={branding.logo}
    >
      {children}
    </CustomerWebShell>
  );
}
