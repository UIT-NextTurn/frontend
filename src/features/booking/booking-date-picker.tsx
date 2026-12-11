import { Calendar } from 'lucide-react';
import { useId } from 'react';

import { cn } from '@/lib/utils';

export interface BookingDatePickerProps {
  windowDates: readonly string[];
  enabledDates: ReadonlySet<string> | null;
  selectedDate: string | null;
  disabled?: boolean;
  onSelectDate: (date: string) => void;
}

function formatDateOptionLabel(dateIso: string): { weekday: string; dayMonth: string } {
  const parts = dateIso.split('-');
  if (parts.length !== 3) {
    return { weekday: '', dayMonth: dateIso };
  }
  const date = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
  const weekday = new Intl.DateTimeFormat('vi-VN', {
    weekday: 'short',
    timeZone: 'UTC',
  }).format(date);
  const dayMonth = `${parts[2]}/${parts[1]}`;
  return { weekday, dayMonth };
}

/**
 * Date picker placed after `Điểm phục vụ` in Step 1. Bounded by
 * `maxAdvanceBookingDays` and disables dates where an explicit Service Point
 * has no scheduled shift in the directory.
 */
export function BookingDatePicker({
  windowDates,
  enabledDates,
  selectedDate,
  disabled = false,
  onSelectDate,
}: BookingDatePickerProps) {
  const headingId = useId();

  const hasEnabledDate =
    enabledDates === null ? windowDates.length > 0 : windowDates.some((d) => enabledDates.has(d));

  return (
    <section aria-labelledby={headingId} className="space-y-2.5">
      <div className="flex items-center gap-2">
        <Calendar className="h-4 w-4 text-nt-tenant-brand" strokeWidth={1.5} aria-hidden="true" />
        <h2 id={headingId} className="text-sm font-semibold text-nt-ink">
          Chọn ngày hẹn
        </h2>
      </div>

      {!hasEnabledDate ? (
        <p className="rounded-nt-pane border border-nt-rule bg-nt-well px-3.5 py-3 text-sm text-nt-ink-muted">
          Điểm phục vụ đã chọn chưa có lịch trực phù hợp trong khoảng thời gian mở đặt.
        </p>
      ) : (
        <div
          role="radiogroup"
          aria-labelledby={headingId}
          className="grid grid-cols-3 gap-2 sm:grid-cols-4"
        >
          {windowDates.map((dateIso) => {
            const isDateAvailable = enabledDates === null || enabledDates.has(dateIso);
            const isSelected = selectedDate === dateIso;
            const { weekday, dayMonth } = formatDateOptionLabel(dateIso);

            return (
              <button
                key={dateIso}
                type="button"
                role="radio"
                aria-checked={isSelected}
                aria-label={`${weekday} ${dayMonth} (${dateIso})`}
                disabled={disabled || !isDateAvailable}
                onClick={() => onSelectDate(dateIso)}
                className={cn(
                  'flex min-h-[48px] flex-col items-center justify-center rounded-nt-control border px-2 py-2 text-center transition-colors duration-150 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-nt-tenant-brand/25 disabled:cursor-not-allowed disabled:border-nt-rule disabled:bg-nt-well disabled:text-nt-ink-subtle disabled:opacity-60',
                  isSelected
                    ? 'border-nt-tenant-brand bg-nt-brand-wash text-nt-ink'
                    : 'border-nt-rule bg-nt-customer-card text-nt-ink hover:border-nt-rule-strong'
                )}
              >
                <span className="text-[11px] font-medium capitalize text-nt-ink-muted">
                  {weekday}
                </span>
                <span className="font-tabular text-sm font-semibold">{dayMonth}</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
