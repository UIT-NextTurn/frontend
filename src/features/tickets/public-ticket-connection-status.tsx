'use client';

/**
 * Public Queue Ticket connection badge. The manual `Làm mới` action appears
 * only after recovery settles to `lost`; live and transient reconnecting states
 * keep the two-label badge alone.
 */
export {
  SseConnectionStatus as PublicTicketConnectionStatus,
  type SseConnectionStatusProps as PublicTicketConnectionStatusProps,
} from '@/components/ui/sse-connection-status';
