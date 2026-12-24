'use client';

import { LobbyAutoRecoveryView } from '@/components/ui/lobby-auto-recovery-view';

export interface LobbyDisplayErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

/**
 * Unattended Lobby Display error boundary (`/[tenantSlug]/display`) rendered
 * in the dark Lobby TV palette with automatic bounded-backoff recovery.
 */
export default function LobbyDisplayError({ reset }: LobbyDisplayErrorProps) {
  return <LobbyAutoRecoveryView onRetry={reset} />;
}
