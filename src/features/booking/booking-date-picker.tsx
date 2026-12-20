import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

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
  label: string;
  dates: string[];
}

function formatMonthLabel(monthKey: string): string {
  const parts = monthKey.split('-');
  if (parts.length !== 2) {
    return monthKey;
  }
  const monthNumber = Number(parts[1]);
  return `Tháng ${monthNumber}/${parts[0]}`;
}

function groupDatesByMonth(windowDates: readonly string[]): MonthPage[] {
  const pages: MonthPage[] = [];
  const byMonth = new Map<string, MonthPage>();

  for (const dateIso of windowDates) {
    const month = dateIso.slice(0, 7);
    let page = byMonth.get(month);
    if (!page) {
      page = {
        month,
        label: formatMonthLabel(month),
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

/**
 * Date picker placed after `Điểm phục vụ` in Step 1. Pages dates by calendar
 * month (at most one month per page) bounded by `maxAdvanceBookingDays` and
 * disables dates that have no eligible Time Slots or Service Point shift.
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
  const [requestedPageIndex, setRequestedPageIndex] = useState(0);

  const activePageIndex =
    monthPages.length === 0 ? 0 : Math.min(requestedPageIndex, monthPages.length - 1);
  const activePage = monthPages[activePageIndex] ?? null;
  const activeMonth = activePage?.month ?? null;

  useEffect(() => {
    if (activeMonth && onVisibleMonthChange) {
      onVisibleMonthChange(activeMonth);
    }
  }, [activeMonth, onVisibleMonthChange]);

  const visibleDates = activePage?.dates ?? [];
  const hasEnabledDateInWindow =
    enabledDates === null ? windowDates.length > 0 : windowDates.some((d) => enabledDates.has(d));
  const hasEnabledDateInMonth =
    enabledDates === null ? visibleDates.length > 0 : visibleDates.some((d) => enabledDates.has(d));

  return (
    <section aria-labelledby={headingId} className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Calendar className="h-4 w-4 text-nt-tenant-brand" strokeWidth={1.5} aria-hidden="true" />
          <h2 id={headingId} className="text-sm font-semibold text-nt-ink">
            Chọn ngày hẹn
          </h2>
        </div>

        {monthPages.length > 1 && activePage ? (
          <div className="flex items-center gap-1" aria-label="Chuyển tháng">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-[44px] min-w-[44px] px-2"
              aria-label="Tháng trước"
              disabled={activePageIndex === 0}
              onClick={() => setRequestedPageIndex(Math.max(0, activePageIndex - 1))}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
            <span className="font-tabular min-w-[104px] text-center text-xs font-semibold text-nt-ink">
              {activePage.label}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-[44px] min-w-[44px] px-2"
              aria-label="Tháng sau"
              disabled={activePageIndex >= monthPages.length - 1}
              onClick={() =>
                setRequestedPageIndex(Math.min(monthPages.length - 1, activePageIndex + 1))
              }
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        ) : null}
      </div>

      {isLoadingAvailability ? (
        <p role="status" className="text-xs text-nt-ink-muted">
          Đang kiểm tra ngày còn khung giờ trống...
        </p>
      ) : null}

      {!isLoadingAvailability && !hasEnabledDateInWindow && monthPages.length <= 1 ? (
        <p className="rounded-nt-pane border border-nt-rule bg-nt-well px-3.5 py-3 text-sm text-nt-ink-muted">
          {emptyMessage}
        </p>
      ) : (
        <>
          {!isLoadingAvailability && !hasEnabledDateInMonth ? (
            <p className="rounded-nt-pane border border-nt-rule bg-nt-well px-3.5 py-2.5 text-sm text-nt-ink-muted">
              {emptyMessage}
            </p>
          ) : null}
          <div
            role="radiogroup"
            aria-labelledby={headingId}
            className="grid grid-cols-3 gap-2 sm:grid-cols-4"
          >
            {visibleDates.map((dateIso) => {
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
                  disabled={disabled || isLoadingAvailability || !isDateAvailable}
                  onClick={() => onSelectDate(dateIso)}
                  className={cn(
                    'flex min-h-[48px] flex-col items-center justify-center rounded-nt-control border px-2 py-2 text-center transition-colors duration-150 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-nt-tenant-brand/25 disabled:cursor-not-allowed disabled:border-nt-rule disabled:bg-nt-well disabled:text-nt-ink-subtle disabled:opacity-60',
                    isSelected
                      ? 'border-nt-tenant-brand bg-nt-brand-wash text-nt-ink'
                      : 'border-nt-rule-strong bg-nt-customer-card text-nt-ink hover:border-nt-rule-strong'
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
        </>
      )}
    </section>
  );
}
