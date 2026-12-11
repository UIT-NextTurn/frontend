import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { formatVnd } from '@/lib/format/vnd';

import type { PublicService } from './discovery.schemas';

export interface ServiceCardProps {
  service: PublicService;
  tenantSlug: string;
  onSelectService?: (service: PublicService) => void;
}

/**
 * One bookable Service. The primary action either routes to the Tenant booking
 * page or invokes the injected selection callback so the Widget can keep the
 * flow inside the iframe.
 */
export function ServiceCard({ service, tenantSlug, onSelectService }: ServiceCardProps) {
  const actionLabel = `Đặt lịch hẹn cho ${service.serviceName}`;

  return (
    <article className="space-y-3 rounded-nt-pane border border-nt-rule bg-nt-customer-card p-4">
      <div className="space-y-1">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-base font-semibold leading-[1.38] text-nt-ink">
            {service.serviceName}
          </h3>
          <p className="font-tabular text-base font-bold text-nt-ink">{formatVnd(service.price)}</p>
        </div>
        <p className="text-xs text-nt-ink-muted">
          Thời lượng:{' '}
          <span className="font-tabular font-semibold text-nt-ink-muted">
            {service.standardDuration} phút
          </span>
        </p>
      </div>

      {onSelectService ? (
        <Button
          size="lg"
          className="w-full"
          aria-label={actionLabel}
          onClick={() => onSelectService(service)}
        >
          Đặt lịch hẹn
        </Button>
      ) : (
        <Button asChild size="lg" className="w-full">
          <Link
            href={`/${tenantSlug}/book?serviceId=${encodeURIComponent(service.id)}`}
            aria-label={actionLabel}
          >
            Đặt lịch hẹn
          </Link>
        </Button>
      )}
    </article>
  );
}
