import { DiscoveryUnavailable } from '@/features/discovery/discovery-unavailable';
import { fetchTenantProfile } from '@/features/discovery/tenant-profile';
import { TicketRecoveryScreen } from '@/features/tickets/ticket-recovery-screen';

export const dynamic = 'force-dynamic';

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
    return <DiscoveryUnavailable message={profileResult.message} />;
  }

  return (
    <TicketRecoveryScreen
      tenantSlug={profileResult.profile.tenantCode}
      tenantName={profileResult.profile.tenantName}
    />
  );
}
