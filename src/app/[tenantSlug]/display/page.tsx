import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { ErrorBoundary } from '@/components/ui/error-boundary';
import { DiscoveryUnavailable } from '@/features/discovery/discovery-unavailable';
import { fetchTenantProfile } from '@/features/discovery/tenant-profile';
import { LobbyDisplayBoard } from '@/features/lobby/lobby-display-board';
import { fetchInitialLobbyDisplay } from '@/features/lobby/lobby-display-snapshot';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Bảng hiển thị hàng đợi',
};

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
    if (profileResult.status === 404) {
      notFound();
    }
    return (
      <DiscoveryUnavailable
        surface="lobby"
        status={profileResult.status}
        message={profileResult.message}
        eyebrow="Màn hình sảnh chờ"
        title="Màn hình sảnh chờ tạm gián đoạn"
        description="Nền tảng đang tự động kết nối lại bảng gọi số. Quý khách vui lòng chờ trong giây lát."
      />
    );
  }

  const initialDisplay = await fetchInitialLobbyDisplay(profileResult.profile.tenantCode);

  return (
    <ErrorBoundary mode="lobby">
      <LobbyDisplayBoard
        tenantCode={profileResult.profile.tenantCode}
        tenantName={profileResult.profile.tenantName}
        initialDisplay={initialDisplay}
      />
    </ErrorBoundary>
  );
}
