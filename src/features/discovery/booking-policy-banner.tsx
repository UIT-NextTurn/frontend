import { Clock } from 'lucide-react';

import type { BookingPolicySettings } from './discovery.schemas';
import { formatBookingPolicy } from './policy';

export interface BookingPolicyBannerProps {
  settings: BookingPolicySettings;
}

/**
 * Booking policy summary shown above the Customer Service list. It carries no
 * navigation chrome so the Widget can mount it directly.
 */
export function BookingPolicyBanner({ settings }: BookingPolicyBannerProps) {
  return (
    <section
      aria-label="Chính sách đặt hẹn"
      className="flex items-start gap-3 rounded-nt-pane border border-nt-brand-border bg-nt-brand-wash px-4 py-3"
    >
      <Clock className="mt-0.5 h-4 w-4 shrink-0 text-nt-tenant-brand-ink" aria-hidden="true" />
      <p className="text-sm leading-[1.58] text-nt-tenant-brand-ink">
        {formatBookingPolicy(settings)}
      </p>
    </section>
  );
}
