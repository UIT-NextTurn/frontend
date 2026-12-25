'use client';

import { ChevronDown, Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useId } from 'react';

import { Button } from '@/components/ui/button';
import { AppointmentLookupForm } from '@/features/appointments/appointment-lookup-form';
import { syncVerifiedAppointmentToLedger } from '@/lib/ledger/customer-ledger';
import { cn } from '@/lib/utils';

export interface AccountLookupPanelProps {
  tenantSlug: string;
  expanded: boolean;
  onToggle: () => void;
}

/**
 * Collapsible `Tra cứu lịch hẹn khác` panel reused on `/<tenantSlug>/account`.
 * A successful lookup syncs the verified Appointment into the authenticated
 * Customer's device ledger in the background and navigates to the confirmation route.
 */
export function AccountLookupPanel({ tenantSlug, expanded, onToggle }: AccountLookupPanelProps) {
  const panelId = useId();
  const router = useRouter();

  return (
    <section className="rounded-nt-ticket border border-nt-rule bg-nt-customer-card">
      <Button
        type="button"
        variant="ghost"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={onToggle}
        className="h-auto w-full justify-between px-5 py-3 text-left"
      >
        <span className="inline-flex items-center gap-2 text-sm font-bold text-nt-ink">
          <Search
            className="h-4 w-4 shrink-0 text-nt-tenant-brand-ink"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          Tra cứu lịch hẹn khác
        </span>
        <ChevronDown
          className={cn(
            'h-5 w-5 shrink-0 text-nt-ink-muted transition-transform duration-150 motion-reduce:transition-none',
            expanded ? 'rotate-180' : ''
          )}
          strokeWidth={1.5}
          aria-hidden="true"
        />
      </Button>

      {expanded ? (
        <div id={panelId} className="border-t border-nt-rule px-5 py-4">
          <p className="mb-4 text-sm text-nt-ink-muted">
            Dùng mã lịch hẹn và số điện thoại đã đặt để xem lịch hẹn không lưu trên thiết bị này.
          </p>
          <AppointmentLookupForm
            tenantSlug={tenantSlug}
            onResolved={(data) => {
              void syncVerifiedAppointmentToLedger(tenantSlug, data.appointment);
              router.push(
                `/${encodeURIComponent(tenantSlug)}/appointments/${encodeURIComponent(
                  data.appointment.appointmentCode
                )}`
              );
            }}
          />
        </div>
      ) : null}
    </section>
  );
}
