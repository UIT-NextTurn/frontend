'use client';

import { TriangleExclamationPoint, RefreshCw } from 'lucide-react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { CardListSkeleton } from '@/components/ui/skeleton';
import { CustomerPageHeader } from '@/features/customer/customer-page-header';
import { CustomerMainSurface } from '@/features/customer/customer-web-shell-context';
import { cn } from '@/lib/utils';

import { BookingPolicyBanner } from './booking-policy-banner';
import { resolveDiscoveryErrorMessage } from './discovery-api';
import type { PublicService } from './discovery.schemas';
import { ServiceDiscoveryList } from './service-discovery-list';
import { useServiceDiscovery } from './use-service-discovery';

export type DiscoveryPresentation = 'web' | 'widget';

export interface ServiceDiscoveryScreenProps {
  tenantSlug: string;
  tenantName: string;
  presentation?: DiscoveryPresentation;
  onSelectService?: (service: PublicService) => void;
}

/**
 * Customer Service discovery surface. It renders the verified Tenant name, the
 * booking policy banner, and the keyword-filtered Service list, and carries no
 * web navigation or footer chrome so `/<tenantSlug>/widget` can mount it as-is.
 */
export function ServiceDiscoveryScreen({
  tenantSlug,
  tenantName,
  presentation = 'web',
  onSelectService,
}: ServiceDiscoveryScreenProps) {
  const { servicesQuery, bookingPolicyQuery } = useServiceDiscovery(tenantSlug);
  const isWidget = presentation === 'widget';

  return (
    <CustomerMainSurface
      data-presentation={presentation}
      className={cn(
        'bg-nt-customer-canvas',
        isWidget ? 'px-3 py-4' : 'min-h-screen px-4 py-8 sm:px-6'
      )}
    >
      <div className="mx-auto w-full max-w-[640px] space-y-5">
        <CustomerPageHeader
          tenantName={tenantName}
          title="Chọn dịch vụ đặt hẹn"
          description="Chọn dịch vụ để xem khung giờ trống và đặt lịch hẹn."
        />

        {bookingPolicyQuery.isPending ? (
          <CardListSkeleton
            count={1}
            itemHeightClassName="h-10"
            surface="customer"
            compact
            label="Đang tải chính sách đặt hẹn..."
          />
        ) : null}

        {bookingPolicyQuery.isError ? (
          <Alert variant="destructive" className="space-y-3">
            <TriangleExclamationPoint className="h-4 w-4" aria-hidden="true" />
            <AlertTitle>Không thể tải chính sách đặt hẹn</AlertTitle>
            <AlertDescription className="space-y-3">
              <p>{resolveDiscoveryErrorMessage(bookingPolicyQuery.error)}</p>
              <Button
                type="button"
                variant="secondary"
                size="default"
                onClick={() => void bookingPolicyQuery.refetch()}
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Tải lại chính sách
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}

        {bookingPolicyQuery.data ? (
          <BookingPolicyBanner settings={bookingPolicyQuery.data} />
        ) : null}

        <ServiceDiscoveryList
          tenantSlug={tenantSlug}
          services={servicesQuery.data}
          isPending={servicesQuery.isPending}
          errorMessage={
            servicesQuery.isError ? resolveDiscoveryErrorMessage(servicesQuery.error) : null
          }
          onRetry={() => void servicesQuery.refetch()}
          onSelectService={onSelectService}
        />
      </div>
    </CustomerMainSurface>
  );
}
