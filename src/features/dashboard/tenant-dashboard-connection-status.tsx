'use client';

/**
 * Tenant Dashboard connection badge. The manual `Làm mới` action appears only
 * after recovery settles to `lost`; live and transient reconnecting states keep
 * the two-label badge alone.
 */
export {
  SseConnectionStatus as TenantDashboardConnectionStatus,
  type SseConnectionStatusProps as TenantDashboardConnectionStatusProps,
} from '@/components/ui/sse-connection-status';
