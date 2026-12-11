'use client';

import { ConnectionStatusBadge } from '@/components/ui/connection-status-badge';
import type { SseConnectionSnapshot } from '@/lib/sse/lifecycle';

export interface PublicTicketConnectionStatusProps extends SseConnectionSnapshot {
  onRefresh: () => void;
}

/**
 * Public Queue Ticket connection badge. The manual `Làm mới` action appears
 * only after recovery settles to `lost`; live and transient reconnecting states
 * keep the two-label badge alone.
 */
export function PublicTicketConnectionStatus({
  state,
  label,
  onRefresh,
}: PublicTicketConnectionStatusProps) {
  return (
    <ConnectionStatusBadge label={label} onRefresh={state === 'lost' ? onRefresh : undefined} />
  );
}
