import { tz } from '@date-fns/tz';
import { format, isValid, parse } from 'date-fns';
import { Calendar as CalendarIcon } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Labels } from 'react-day-picker';

import { Calendar } from '@/components/ui/calendar';

export interface BookingDatePickerProps {
  windowDates: readonly string[];
  enabledDates: ReadonlySet<string> | null;
  selectedDate: string | null;
  visibleMonth?: string | null;
  disabled?: boolean;
  isLoadingAvailability?: boolean;
  emptyMessage?: string;
  onVisibleMonthChange?: (month: string) => void;
  onSelectDate: (date: string) => void;
}

interface MonthPage {
  month: string;
  dates: string[];
}

const LOCAL_REFERENCE_DATE = new Date(2000, 0, 1);
const UTC = tz('UTC');

function formatMonthKey(date: Date): string {
  return format(date, 'yyyy-MM');
}

function parseMonthKey(monthKey: string): Date | null {
  if (!/^\d{4}-\d{2}$/.test(monthKey)) {
    return null;
  }
  const parsed = parse(monthKey, 'yyyy-MM', LOCAL_REFERENCE_DATE);
  return isValid(parsed) ? parsed : null;
}

function formatIsoDate(date: Date): string {
  return format(date, 'yyyy-MM-dd');
}

function parseIsoDate(dateIso: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) {
    return null;
  }
  const parsed = parse(dateIso, 'yyyy-MM-dd', LOCAL_REFERENCE_DATE);
  return isValid(parsed) ? parsed : null;
}

function groupDatesByMonth(windowDates: readonly string[]): MonthPage[] {
  const grouped = Object.groupBy([...windowDates].sort(), (dateIso) => dateIso.slice(0, 7));
  return Object.entries(grouped).map(([month, dates]) => ({
    month,
    dates: dates ?? [],
  }));
}

function formatDateOptionLabel(dateIso: string): { weekday: string; dayMonth: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) {
    return { weekday: '', dayMonth: dateIso };
  }
  const date = parse(dateIso, 'yyyy-MM-dd', new Date(0), { in: UTC });
  if (!isValid(date)) {
    return { weekday: '', dayMonth: dateIso };
  }
  const weekday = new Intl.DateTimeFormat('vi-VN', {
    weekday: 'short',
    timeZone: 'UTC',
  }).format(date);
  const dayMonth = format(date, 'dd/MM', { in: UTC });
  return { weekday, dayMonth };
}

const bookingCalendarLabels: Partial<Labels> = {
  labelDayButton: (date) => {
    const isoDate = formatIsoDate(date);
    const { weekday, dayMonth } = formatDateOptionLabel(isoDate);
    return `${weekday} ${dayMonth} (${isoDate})`;
  },
};

/**
 * Date picker placed after `Điểm phục vụ` in Step 1. Renders one calendar
 * month per page through the themed `Calendar` primitive, bounded by the
 * `windowDates` window generated from `maxAdvanceBookingDays`, and disables
 * dates that have no eligible Time Slots or Service Point shift.
 */
export function BookingDatePicker({
  windowDates,
  enabledDates,
  selectedDate,
  visibleMonth: controlledVisibleMonth,
  disabled = false,
  isLoadingAvailability = false,
  emptyMessage = 'Điểm phục vụ đã chọn chưa có lịch trực phù hợp trong khoảng thời gian mở đặt.',
  onVisibleMonthChange,
  onSelectDate,
}: BookingDatePickerProps) {
  const headingId = useId();
  const monthPages = useMemo(() => groupDatesByMonth(windowDates), [windowDates]);
  const windowDateSet = useMemo(() => new Set(windowDates), [windowDates]);
  const [internalVisibleMonth, setInternalVisibleMonth] = useState<string | null>(null);
  const reportedMonthRef = useRef<string | null>(null);
  const isControlled = controlledVisibleMonth !== undefined;

  const monthKeys = useMemo(() => new Set(monthPages.map((page) => page.month)), [monthPages]);
  const selectedMonth = selectedDate ? selectedDate.slice(0, 7) : null;
  const firstMonth = monthPages[0]?.month ?? null;
  const lastMonth = monthPages[monthPages.length - 1]?.month ?? null;

  const effectiveVisibleMonth = isControlled ? controlledVisibleMonth : internalVisibleMonth;
  const activeMonth =
    effectiveVisibleMonth && monthKeys.has(effectiveVisibleMonth)
      ? effectiveVisibleMonth
      : selectedMonth && monthKeys.has(selectedMonth)
        ? selectedMonth
        : firstMonth;

  useEffect(() => {
    if (isControlled) {
      return;
    }
    if (!activeMonth) {
      reportedMonthRef.current = null;
      return;
    }
    if (!onVisibleMonthChange || reportedMonthRef.current === activeMonth) {
      return;
    }
    reportedMonthRef.current = activeMonth;
    onVisibleMonthChange(activeMonth);
  }, [isControlled, activeMonth, onVisibleMonthChange]);

  const activeMonthDate = activeMonth ? parseMonthKey(activeMonth) : null;
  const startMonth = firstMonth ? parseMonthKey(firstMonth) : null;
  const endMonth = lastMonth ? parseMonthKey(lastMonth) : null;
  const selectedDateValue = selectedDate ? parseIsoDate(selectedDate) : null;

  function isDateAvailable(dateIso: string): boolean {
    if (!windowDateSet.has(dateIso)) {
      return false;
    }
    if (enabledDates !== null && !enabledDates.has(dateIso)) {
      return false;
    }
    return true;
  }

  function isDayDisabled(date: Date): boolean {
    if (disabled || isLoadingAvailability) {
      return true;
    }
    return !isDateAvailable(formatIsoDate(date));
  }

  function handleCalendarSelect(triggerDate: Date): void {
    const dateIso = formatIsoDate(triggerDate);
    if (disabled || isLoadingAvailability || !isDateAvailable(dateIso)) {
      return;
    }
    onSelectDate(dateIso);
  }

  const visibleMonthDates = activeMonth
    ? (monthPages.find((page) => page.month === activeMonth)?.dates ?? [])
    : [];
  const hasEnabledDateInMonth =
    enabledDates === null
      ? visibleMonthDates.length > 0
      : visibleMonthDates.some((dateIso) => enabledDates.has(dateIso));

  return (
    <section aria-labelledby={headingId} className="space-y-2.5">
      <div className="flex items-center gap-2">
        <CalendarIcon
          className="h-4 w-4 text-nt-tenant-brand-ink"
          strokeWidth={1.5}
          aria-hidden="true"
        />
        <h2 id={headingId} className="text-sm font-semibold text-nt-ink">
          Chọn ngày hẹn
        </h2>
      </div>

      {isLoadingAvailability ? (
        <p role="status" className="text-xs text-nt-ink-muted">
          Đang kiểm tra ngày còn khung giờ trống...
        </p>
      ) : null}

      {monthPages.length === 0 ? (
        !isLoadingAvailability ? (
          <p className="rounded-nt-pane border border-nt-rule bg-nt-well px-3.5 py-3 text-sm text-nt-ink-muted">
            {emptyMessage}
          </p>
        ) : null
      ) : (
        <>
          {!isLoadingAvailability && !hasEnabledDateInMonth ? (
            <p className="rounded-nt-pane border border-nt-rule bg-nt-well px-3.5 py-2.5 text-sm text-nt-ink-muted">
              {emptyMessage}
            </p>
          ) : null}
          {activeMonthDate && startMonth && endMonth ? (
            <Calendar
              mode="single"
              selected={selectedDateValue ?? undefined}
              month={activeMonthDate}
              startMonth={startMonth}
              endMonth={endMonth}
              numberOfMonths={1}
              weekStartsOn={1}
              showOutsideDays={false}
              disabled={isDayDisabled}
              labels={bookingCalendarLabels}
              aria-labelledby={headingId}
              onMonthChange={(nextMonth) => {
                const nextMonthKey = formatMonthKey(nextMonth);
                if (isControlled) {
                  onVisibleMonthChange?.(nextMonthKey);
                } else {
                  setInternalVisibleMonth(nextMonthKey);
                }
              }}
              onSelect={(selected, triggerDate) => {
                void selected;
                handleCalendarSelect(triggerDate);
              }}
            />
          ) : null}
        </>
      )}
    </section>
  );
}
