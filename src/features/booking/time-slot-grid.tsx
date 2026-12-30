import { TriangleExclamationPoint, Check, Clock, RefreshCw } from 'lucide-react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { CardListSkeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

import type { TimeSlot } from './booking.schema';
import { filterEligibleTimeSlots, formatSlotTimeRange } from './slot-filtering';

export interface TimeSlotGridProps {
  slots: readonly TimeSlot[];
  selectedSlotId?: string | null;
  selectedServicePointId?: string | null;
  minLeadTimeHours?: number;
  now?: Date;
  timeZone?: string;
  isLoading?: boolean;
  isDisabled?: boolean;
  emptyMessage?: string;
  errorMessage?: string | null;
  onRetry?: () => void;
  onSelectSlot: (slot: TimeSlot) => void;
}

/**
 * Reusable provider-aware Time Slot grid shared across Step 2 booking,
 * Reschedule (`Ticket 06`), and embedded Widget (`TRK-04`) flows.
 */
export function TimeSlotGrid({
  slots,
  selectedSlotId = null,
  selectedServicePointId = null,
  minLeadTimeHours = 0,
  now,
  timeZone,
  isLoading = false,
  isDisabled = false,
  emptyMessage = 'Không còn khung giờ trống phù hợp cho lựa chọn hiện tại.',
  errorMessage = null,
  onRetry,
  onSelectSlot,
}: TimeSlotGridProps) {
  if (isLoading) {
    return (
      <CardListSkeleton
        count={6}
        columns={3}
        itemHeightClassName="h-11"
        surface="customer"
        compact
        label="Đang tải danh sách khung giờ trống..."
      />
    );
  }

  if (errorMessage) {
    return (
      <Alert variant="destructive" className="space-y-3">
        <TriangleExclamationPoint className="h-4 w-4" aria-hidden="true" />
        <AlertTitle>Không thể tải khung giờ</AlertTitle>
        <AlertDescription className="space-y-3">
          <p>{errorMessage}</p>
          {onRetry ? (
            <Button type="button" variant="secondary" size="default" onClick={onRetry}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Thử lại
            </Button>
          ) : null}
        </AlertDescription>
      </Alert>
    );
  }

  const { eligible, leadTimeBlocked } = filterEligibleTimeSlots(slots, {
    selectedServicePointId,
    minLeadTimeHours,
    now,
    timeZone,
  });

  if (eligible.length === 0 && leadTimeBlocked.length === 0) {
    return (
      <div className="rounded-nt-pane border border-nt-rule bg-nt-well px-4 py-4 text-sm text-nt-ink-muted">
        {emptyMessage}
      </div>
    );
  }

  const combinedSlots: Array<{ slot: TimeSlot; leadTimeBlocked: boolean }> = [
    ...eligible.map((slot) => ({ slot, leadTimeBlocked: false })),
    ...leadTimeBlocked.map((slot) => ({ slot, leadTimeBlocked: true })),
  ].sort((left, right) => left.slot.slotStart.localeCompare(right.slot.slotStart));

  return (
    <div className="space-y-3">
      {eligible.length === 0 && leadTimeBlocked.length > 0 ? (
        <p className="rounded-nt-pane border border-nt-amber-border bg-nt-amber-wash px-3.5 py-2.5 text-sm text-nt-amber-ink">
          Các khung giờ trong ngày này chưa đáp ứng thời gian đặt trước tối thiểu (
          {minLeadTimeHours} giờ). Vui lòng chọn ngày khác.
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        {combinedSlots.map(({ slot, leadTimeBlocked: isLeadBlocked }) => {
          const isSelected = selectedSlotId === slot.id;
          const timeRange = formatSlotTimeRange(slot.slotStart, slot.slotEnd);
          const buttonDisabled = isDisabled || isLeadBlocked;

          return (
            <Button
              key={slot.id}
              type="button"
              variant="outline"
              disabled={buttonDisabled}
              aria-pressed={isSelected}
              onClick={() => onSelectSlot(slot)}
              className={cn(
                'h-auto min-h-[48px] flex-col items-start justify-center gap-0.5 px-2.5 py-2 text-left font-normal disabled:border-nt-rule disabled:bg-nt-well disabled:text-nt-ink-subtle disabled:opacity-65',
                isSelected
                  ? 'border-nt-tenant-brand-border bg-nt-tenant-brand-wash text-nt-ink ring-1 ring-inset ring-nt-tenant-brand-border hover:bg-nt-tenant-brand-wash forced-colors:border-2'
                  : 'border-nt-rule-strong bg-nt-customer-card text-nt-ink hover:border-nt-tenant-brand-border'
              )}
            >
              <span className="flex w-full items-center justify-between gap-1">
                <span
                  className={cn(
                    'inline-flex items-center gap-1 whitespace-nowrap font-tabular text-xs',
                    isSelected ? 'font-bold' : 'font-medium'
                  )}
                >
                  <Clock
                    className="h-3.5 w-3.5 shrink-0 text-nt-tenant-brand-ink"
                    aria-hidden="true"
                  />
                  <span>{timeRange}</span>
                </span>
                {isSelected ? (
                  <span
                    aria-hidden="true"
                    className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-nt-tenant-brand-border bg-nt-tenant-brand text-nt-tenant-brand-contrast"
                  >
                    <Check
                      data-selected-indicator="true"
                      className="h-2.5 w-2.5"
                      strokeWidth={3}
                      aria-hidden="true"
                    />
                  </span>
                ) : null}
              </span>
              <span className="text-xs text-nt-ink-muted">
                {isLeadBlocked ? 'Chưa đủ giờ đặt trước' : `Còn ${slot.availableCount} chỗ`}
              </span>
            </Button>
          );
        })}
      </div>
    </div>
  );
}
