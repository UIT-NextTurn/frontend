'use client';

import { ChevronDown, Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useId } from 'react';

import { AppointmentLookupForm } from '@/features/appointments/appointment-lookup-form';
import { cn } from '@/lib/utils';

export interface AccountLookupPanelProps {
  tenantSlug: string;
  expanded: boolean;
  onToggle: () => void;
}

/**
 * Collapsible `Tra cứu lịch hẹn khác` panel reused on `/<tenantSlug>/account`.
 * A successful lookup navigates to the confirmation route without touching the
 * device ledger.
 */
export function AccountLookupPanel({ tenantSlug, expanded, onToggle }: AccountLookupPanelProps) {
  const panelId = useId();
  const router = useRouter();

  return (
    <section className="rounded-nt-ticket border border-nt-rule bg-nt-customer-card">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={onToggle}
        className="flex min-h-[44px] w-full items-center justify-between gap-3 px-5 py-3 text-left focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-nt-tenant-brand/25"
      >
        <span className="inline-flex items-center gap-2 text-sm font-bold text-nt-ink">
          <Search
            className="h-4 w-4 shrink-0 text-nt-tenant-brand"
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
      </button>

      {expanded ? (
        <div id={panelId} className="border-t border-nt-rule px-5 py-4">
          <p className="mb-4 text-sm text-nt-ink-muted">
            Dùng mã lịch hẹn và số điện thoại đã đặt để xem lịch hẹn không lưu trên thiết bị này.
          </p>
          <AppointmentLookupForm
            tenantSlug={tenantSlug}
            onResolved={(data) => {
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
