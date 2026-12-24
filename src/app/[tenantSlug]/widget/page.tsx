import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { ErrorBoundary } from '@/components/ui/error-boundary';
import { DiscoveryUnavailable } from '@/features/discovery/discovery-unavailable';
import { fetchTenantProfile } from '@/features/discovery/tenant-profile';
import { WidgetShell } from '@/features/widget/widget-shell';
import { getWidgetTenantPublicConfig } from '@/lib/widget/widget-config';

export const metadata: Metadata = {
  title: 'Widget đặt lịch hẹn — NextTurn',
};

export interface TenantWidgetPageProps {
  params: Promise<{ tenantSlug: string }>;
}

/**
 * Embeddable Widget entry route at `/<tenantSlug>/widget`.
 * Verifies the Tenant is active server-side and passes only public
 * `allowedOrigins` metadata to the client handshake shell.
 */
export default async function TenantWidgetPage({ params }: TenantWidgetPageProps) {
  const { tenantSlug } = await params;
  const profileResult = await fetchTenantProfile(tenantSlug);

  if (!profileResult.ok) {
    if (profileResult.status === 404) {
      notFound();
    }
    return <DiscoveryUnavailable message={profileResult.message} />;
  }

  const publicConfig = getWidgetTenantPublicConfig(tenantSlug);

  return (
    <ErrorBoundary mode="widget">
      <WidgetShell
        tenantSlug={tenantSlug}
        tenantName={profileResult.profile.tenantName}
        allowedOrigins={publicConfig.allowedOrigins}
        configured={publicConfig.configured}
      />
    </ErrorBoundary>
  );
}
