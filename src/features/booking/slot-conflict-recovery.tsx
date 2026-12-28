import { TriangleExclamationPoint, Clock } from 'lucide-react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

import type { TimeSlot } from './booking.schema';
import { formatSlotTimeRange } from './slot-filtering';

export interface SlotConflictRecoveryProps {
  message: string;
  alternatives: readonly TimeSlot[];
  isDisabled?: boolean;
  onSelectAlternative: (slot: TimeSlot) => void;
}

/**
 * Conflict recovery banner for `409 APPT_002` or `CAL_014` displaying plain
 * Vietnamese guidance and one-tap nearest eligible alternative Time Slots.
 */
export function SlotConflictRecovery({
  message,
  alternatives,
  isDisabled = false,
  onSelectAlternative,
}: SlotConflictRecoveryProps) {
  return (
    <Alert variant="warning" className="space-y-3">
      <TriangleExclamationPoint className="h-4 w-4" aria-hidden="true" />
      <AlertTitle>Khung giờ vừa thay đổi</AlertTitle>
      <AlertDescription className="space-y-3">
        <p>{message}</p>
        {alternatives.length > 0 ? (
          <div className="space-y-1.5">
            <p className="text-xs font-semibold">Khung giờ liền kề phù hợp:</p>
            <div className="flex flex-wrap gap-2">
              {alternatives.map((slot) => (
                <Button
                  key={slot.id}
                  type="button"
                  variant="secondary"
                  size="lg"
                  disabled={isDisabled}
                  onClick={() => onSelectAlternative(slot)}
                  className="min-h-[48px] border-nt-amber-ink bg-nt-customer-card font-tabular text-nt-ink hover:bg-nt-well"
                >
                  <Clock className="h-4 w-4 text-nt-tenant-brand-ink" aria-hidden="true" />
                  <span>{formatSlotTimeRange(slot.slotStart, slot.slotEnd)}</span>
                </Button>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-xs">
            Không còn khung giờ liền kề phù hợp trong ngày này. Vui lòng chọn khung giờ hoặc ngày
            khác.
          </p>
        )}
      </AlertDescription>
    </Alert>
  );
}
