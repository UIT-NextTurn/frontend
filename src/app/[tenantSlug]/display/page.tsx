import { DiscoveryUnavailable } from '@/features/discovery/discovery-unavailable';
import { fetchTenantProfile } from '@/features/discovery/tenant-profile';
import { LobbyDisplayBoard } from '@/features/lobby/lobby-display-board';
import { fetchInitialLobbyDisplay } from '@/features/lobby/lobby-display-snapshot';

export const dynamic = 'force-dynamic';

interface LobbyDisplayPageProps {
  params: Promise<{ tenantSlug: string }>;
}

/**
 * Unauthenticated waiting-room Lobby Display (`/<tenantSlug>/display`).
 */
export default async function LobbyDisplayPage({ params }: LobbyDisplayPageProps) {
  const { tenantSlug } = await params;
  const profileResult = await fetchTenantProfile(tenantSlug);

  if (!profileResult.ok) {
    return <DiscoveryUnavailable message={profileResult.message} />;
  }

  const initialDisplay = await fetchInitialLobbyDisplay(profileResult.profile.tenantCode);

  return (
    <LobbyDisplayBoard
      tenantCode={profileResult.profile.tenantCode}
      tenantName={profileResult.profile.tenantName}
      initialDisplay={initialDisplay}
    />
  );
}
