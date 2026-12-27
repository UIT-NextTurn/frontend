'use client';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TenantAdminApiError } from '@/features/tenant-admin/tenant-admin-api';
import { cn } from '@/lib/utils';

export interface TenantQueryErrorAlertProps {
  error: unknown;
  fallbackMessage: string;
  onRetry: () => void;
  isRetrying?: boolean;
  className?: string;
}

/**
 * Shared destructive error alert with retry action for Tenant Administrator
 * `useQuery` failure states.
 */
export function TenantQueryErrorAlert({
  error,
  fallbackMessage,
  onRetry,
  isRetrying = false,
  className,
}: TenantQueryErrorAlertProps) {
  const message =
    error instanceof TenantAdminApiError && error.message.trim().length > 0
      ? error.message
      : fallbackMessage;

  return (
    <Alert
      variant="destructive"
      className={cn('flex flex-wrap items-center justify-between gap-3', className)}
    >
      <AlertDescription>{message}</AlertDescription>
      <Button type="button" variant="secondary" size="sm" disabled={isRetrying} onClick={onRetry}>
        {isRetrying ? 'Đang thử lại…' : 'Thử lại'}
      </Button>
    </Alert>
  );
}
