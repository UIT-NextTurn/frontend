import { AlertTriangle } from 'lucide-react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { CustomerMainSurface } from '@/features/customer/customer-web-shell-context';

export interface DiscoveryUnavailableProps {
  message: string;
}

/**
 * Full-surface recovery state shown when the Tenant itself cannot be resolved
 * or is not active. It renders no discovery controls because there is no
 * validated Tenant to browse.
 */
export function DiscoveryUnavailable({ message }: DiscoveryUnavailableProps) {
  return (
    <CustomerMainSurface className="min-h-screen bg-nt-customer-canvas px-4 py-10 sm:px-6">
      <div className="mx-auto w-full max-w-[640px] space-y-4">
        <h1 className="text-[22px] font-bold leading-[1.28] text-nt-ink">
          Không thể mở trang đặt lịch
        </h1>
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          <AlertTitle>Cơ sở chưa sẵn sàng</AlertTitle>
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      </div>
    </CustomerMainSurface>
  );
}
