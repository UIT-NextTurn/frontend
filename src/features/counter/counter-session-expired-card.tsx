'use client';

import {
  PortalSessionExpiredCard,
  type PortalSessionExpiredCardProps,
} from '@/features/auth/portal-session-expired-card';

export interface CounterSessionExpiredCardProps {
  tenantCode?: string | null;
  nextPath?: string | null;
  description?: string;
  onRetry?: () => void;
  testId?: string;
}

/**
 * Displays a Vietnamese session-expired recovery card linking Counter Staff to
 * `/login` with `reason=expired`, `tenantCode`, and the active route preserved.
 */
export function CounterSessionExpiredCard({
  tenantCode,
  nextPath,
  description,
  onRetry,
  testId = 'counter-session-expired-card',
}: CounterSessionExpiredCardProps) {
  const cardProps: PortalSessionExpiredCardProps = {
    portal: 'tenant',
    tenantCode,
    nextPath,
    description,
    onRetry,
    testId,
  };

  return <PortalSessionExpiredCard {...cardProps} />;
}
