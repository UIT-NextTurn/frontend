'use client';

import { CalendarDays, Clock, RefreshCw } from 'lucide-react';
import Link from 'next/link';

import { Button } from '@/components/ui/button';
import {
  appointmentStatusLabels,
  formatAppointmentDate,
  formatSlotRange,
} from '@/features/appointments/appointment.schema';
import { FOCUS_RING_AFTER_DEFAULT } from '@/lib/focus-ring';
import type { CustomerLedgerEntry } from '@/lib/ledger/customer-ledger';
import { cn } from '@/lib/utils';

import type { LedgerSyncState } from './ledger-sync';

export interface AccountLedgerCardProps {
  tenantSlug: string;
  entry: CustomerLedgerEntry;
  state: LedgerSyncState;
  onRetry: () => void;
}

/**
 * Device-ledger Appointment summary. Live entries show the revalidated status,
 * failed entries keep the stored snapshot in a neutral stale state with an
 * inline `Thử đồng bộ lại` action that never navigates the card.
 */
export function AccountLedgerCard({ tenantSlug, entry, state, onRetry }: AccountLedgerCardProps) {
  const href = `/${encodeURIComponent(tenantSlug)}/appointments/${encodeURIComponent(
    entry.appointmentCode
  )}`;
  const isStale = state.status === 'stale';
  const displayWorkDate = state.status === 'live' ? state.appointment.workDate : entry.workDate;
  const displaySlotStart = state.status === 'live' ? state.appointment.slotStart : entry.slotStart;
  const displaySlotEnd = state.status === 'live' ? state.appointment.slotEnd : entry.slotEnd;

  return (
    <article
      data-testid={`ledger-card-${entry.appointmentCode}`}
      className={cn(
        'relative rounded-nt-ticket border bg-nt-customer-card p-4 text-nt-ink',
        isStale ? 'border-dashed border-nt-rule-strong' : 'border-nt-rule'
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="truncate text-sm font-bold text-nt-ink">
            <Link
              href={href}
              aria-label={`${entry.serviceName} — Xem lịch hẹn ${entry.appointmentCode}`}
              className={cn(
                "after:absolute after:inset-0 after:rounded-nt-ticket after:content-['']",
                FOCUS_RING_AFTER_DEFAULT
              )}
            >
              {entry.serviceName}
            </Link>
          </p>
          <p className="font-mono text-xs font-semibold tracking-wide text-nt-ink-muted">
            {entry.appointmentCode}
          </p>
        </div>
        <span
          className={cn(
            'inline-flex shrink-0 items-center rounded-nt-instrument border px-2 py-1 text-xs font-semibold',
            state.status === 'live'
              ? 'border-nt-moss-border bg-nt-moss-wash text-nt-moss-ink'
              : 'border-nt-rule bg-nt-well text-nt-ink-muted'
          )}
        >
          {state.status === 'pending'
            ? 'Đang đồng bộ...'
            : state.status === 'live'
              ? appointmentStatusLabels[state.appointment.status]
              : 'Chưa đồng bộ'}
        </span>
      </div>

      <div className="mt-3 space-y-1 text-sm text-nt-ink-muted">
        <p className="inline-flex items-center gap-1.5">
          <CalendarDays className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
          {formatAppointmentDate(displayWorkDate)}
        </p>
        <p className="inline-flex items-center gap-1.5">
          <Clock className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
          {formatSlotRange(displaySlotStart, displaySlotEnd)}
        </p>
        {entry.bookedFor === 'other' ? (
          <p className="text-xs text-nt-ink-subtle">Đặt cho người khác</p>
        ) : null}
      </div>

      {isStale ? (
        <div className="mt-3 flex flex-col gap-2 rounded-nt-control border border-nt-rule bg-nt-well px-3 py-3">
          <p className="text-xs text-nt-ink-muted">Không thể đồng bộ trạng thái</p>
          <Button
            type="button"
            variant="secondary"
            size="default"
            onClick={onRetry}
            className="relative z-10 min-h-[44px] w-full"
          >
            <RefreshCw className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            Thử đồng bộ lại
          </Button>
        </div>
      ) : null}
    </article>
  );
}
