'use client';

import { ConnectionStatusBadge } from '@/components/ui/connection-status-badge';
import type { SseConnectionSnapshot } from '@/lib/sse/types';

export interface SseConnectionStatusProps extends SseConnectionSnapshot {
  onRefresh: () => void;
}

/**
 * Connection badge shared by attended SSE surfaces. The manual `Làm mới`
 * action appears only after recovery settles to `lost`; live, reconnecting, and
 * terminal states keep the two-label badge alone.
 */
export function SseConnectionStatus({ state, label, onRefresh }: SseConnectionStatusProps) {
  return (
    <ConnectionStatusBadge label={label} onRefresh={state === 'lost' ? onRefresh : undefined} />
  );
}
