import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { CustomerWebShell } from '@/features/customer/customer-web-shell';
import { DiscoveryUnavailable } from '@/features/discovery/discovery-unavailable';
import { fetchTenantProfile } from '@/features/discovery/tenant-profile';
import { TicketRecoveryScreen } from '@/features/tickets/ticket-recovery-screen';
import { resolveTenantBranding } from '@/lib/tenant/branding';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Tra cứu phiếu thứ tự — NextTurn',
};

interface TicketRecoverPageProps {
  params: Promise<{ tenantSlug: string }>;
}

/**
 * Queue Ticket recovery page (`/<tenantSlug>/tickets/recover`).
 */
export default async function TicketRecoverPage({ params }: TicketRecoverPageProps) {
  const { tenantSlug } = await params;
  const profileResult = await fetchTenantProfile(tenantSlug);
  if (!profileResult.ok) {
    if (profileResult.status === 404) {
      notFound();
    }
    return <DiscoveryUnavailable message={profileResult.message} />;
  }

  const branding = resolveTenantBranding(profileResult.profile.tenantCode);

  return (
    <CustomerWebShell
      tenantSlug={profileResult.profile.tenantCode}
      tenantName={profileResult.profile.tenantName}
      tenantLogo={branding.logo}
    >
      <TicketRecoveryScreen
        tenantSlug={profileResult.profile.tenantCode}
        tenantName={profileResult.profile.tenantName}
      />
    </CustomerWebShell>
  );
}
