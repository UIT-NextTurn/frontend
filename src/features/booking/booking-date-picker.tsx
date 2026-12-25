import { Calendar as CalendarIcon } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Labels } from 'react-day-picker';

import { Calendar } from '@/components/ui/calendar';

export interface BookingDatePickerProps {
  windowDates: readonly string[];
  enabledDates: ReadonlySet<string> | null;
  selectedDate: string | null;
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

function formatMonthKey(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

function parseMonthKey(monthKey: string): Date | null {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    return null;
  }
  return new Date(year, month - 1, 1);
}

function formatIsoDate(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseIsoDate(dateIso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null;
  }
  return date;
}

function groupDatesByMonth(windowDates: readonly string[]): MonthPage[] {
  const pages: MonthPage[] = [];
  const byMonth = new Map<string, MonthPage>();

  for (const dateIso of [...windowDates].sort()) {
    const month = dateIso.slice(0, 7);
    let page = byMonth.get(month);
    if (!page) {
      page = {
        month,
        dates: [],
      };
      byMonth.set(month, page);
      pages.push(page);
    }
    page.dates.push(dateIso);
  }

  return pages;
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
  disabled = false,
  isLoadingAvailability = false,
  emptyMessage = 'Điểm phục vụ đã chọn chưa có lịch trực phù hợp trong khoảng thời gian mở đặt.',
  onVisibleMonthChange,
  onSelectDate,
}: BookingDatePickerProps) {
  const headingId = useId();
  const monthPages = useMemo(() => groupDatesByMonth(windowDates), [windowDates]);
  const windowDateSet = useMemo(() => new Set(windowDates), [windowDates]);
  const [visibleMonth, setVisibleMonth] = useState<string | null>(null);
  const reportedMonthRef = useRef<string | null>(null);

  const monthKeys = useMemo(() => new Set(monthPages.map((page) => page.month)), [monthPages]);
  const selectedMonth = selectedDate ? selectedDate.slice(0, 7) : null;
  const firstMonth = monthPages[0]?.month ?? null;
  const lastMonth = monthPages[monthPages.length - 1]?.month ?? null;

  const activeMonth =
    visibleMonth && monthKeys.has(visibleMonth)
      ? visibleMonth
      : selectedMonth && monthKeys.has(selectedMonth)
        ? selectedMonth
        : firstMonth;

  useEffect(() => {
    if (!activeMonth) {
      reportedMonthRef.current = null;
      return;
    }
    if (!onVisibleMonthChange || reportedMonthRef.current === activeMonth) {
      return;
    }
    reportedMonthRef.current = activeMonth;
    onVisibleMonthChange(activeMonth);
  }, [activeMonth, onVisibleMonthChange]);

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
              onMonthChange={(nextMonth) => setVisibleMonth(formatMonthKey(nextMonth))}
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
