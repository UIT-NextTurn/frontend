'use client';

import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react';
import { useEffect, useRef } from 'react';
import {
  DayPicker,
  type ChevronProps,
  type ClassNames,
  type DayButtonProps,
  type DayPickerProps,
  type Formatters,
  type Labels,
  UI,
} from 'react-day-picker';
import { vi } from 'react-day-picker/locale/vi';

import { cn } from '@/lib/utils';

export type CalendarProps = DayPickerProps;

const VIETNAMESE_WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'] as const;

const calendarClassNames: Partial<ClassNames> = {
  [UI.Root]: '',
  [UI.Months]: 'relative flex flex-col gap-2',
  [UI.Month]: 'w-full space-y-2',
  [UI.Nav]: 'absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-1',
  [UI.PreviousMonthButton]:
    'inline-flex h-11 w-11 items-center justify-center rounded-nt-control border border-nt-rule-strong bg-nt-customer-card text-nt-ink transition-colors duration-150 hover:bg-nt-well focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-nt-tenant-brand/25 aria-disabled:pointer-events-none aria-disabled:opacity-40 motion-reduce:transition-none',
  [UI.NextMonthButton]:
    'inline-flex h-11 w-11 items-center justify-center rounded-nt-control border border-nt-rule-strong bg-nt-customer-card text-nt-ink transition-colors duration-150 hover:bg-nt-well focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-nt-tenant-brand/25 aria-disabled:pointer-events-none aria-disabled:opacity-40 motion-reduce:transition-none',
  [UI.Chevron]: 'h-4 w-4',
  [UI.MonthCaption]: 'flex h-11 items-center justify-center px-12',
  [UI.CaptionLabel]: 'font-tabular text-sm font-semibold text-nt-ink',
  [UI.MonthGrid]: 'w-full border-collapse',
  [UI.Weekdays]: '',
  [UI.Weekday]: 'pb-1.5 text-center text-[11px] font-semibold text-nt-ink-muted',
  [UI.Weeks]: '',
  [UI.Week]: '',
  [UI.Day]: 'p-0 text-center align-middle',
  [UI.DayButton]: '',
};

const defaultFormatters: Partial<Formatters> = {
  formatCaption: (date) => `Tháng ${date.getMonth() + 1}/${date.getFullYear()}`,
  formatWeekdayName: (weekday) => VIETNAMESE_WEEKDAYS[weekday.getDay()] ?? '',
};

const defaultLabels: Partial<Labels> = {
  labelPrevious: () => 'Tháng trước',
  labelNext: () => 'Tháng sau',
  labelNav: () => 'Chuyển tháng',
};

function CalendarChevron({ orientation = 'right', className }: ChevronProps) {
  const Icon =
    orientation === 'left'
      ? ChevronLeft
      : orientation === 'up'
        ? ChevronUp
        : orientation === 'down'
          ? ChevronDown
          : ChevronRight;

  return <Icon className={cn('h-4 w-4', className)} strokeWidth={1.5} aria-hidden="true" />;
}

function CalendarDayButton({
  day,
  modifiers,
  className,
  children,
  ...buttonProps
}: DayButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (modifiers.focused) {
      ref.current?.focus();
    }
  }, [modifiers.focused]);

  return (
    <button
      {...buttonProps}
      ref={ref}
      type="button"
      role="radio"
      disabled={Boolean(modifiers.disabled) || Boolean(buttonProps.disabled)}
      aria-checked={modifiers.selected ? 'true' : 'false'}
      data-day={day.isoDate}
      data-today={modifiers.today ? 'true' : undefined}
      className={cn(
        'relative inline-flex h-11 min-h-[44px] w-11 min-w-[44px] items-center justify-center rounded-nt-control border border-transparent text-sm font-medium text-nt-ink transition-colors duration-150 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-nt-tenant-brand/25 motion-reduce:transition-none',
        !modifiers.disabled && 'hover:border-nt-rule-strong hover:bg-nt-well',
        modifiers.today && !modifiers.selected && 'border-nt-rule-strong',
        modifiers.selected && 'border-nt-tenant-brand bg-nt-brand-wash font-semibold text-nt-ink',
        modifiers.disabled &&
          'cursor-not-allowed border-nt-rule bg-nt-well text-nt-ink-subtle opacity-60',
        'aria-disabled:pointer-events-none aria-disabled:cursor-not-allowed aria-disabled:border-nt-rule aria-disabled:bg-nt-well aria-disabled:text-nt-ink-subtle aria-disabled:opacity-60',
        className
      )}
    >
      <span>{children}</span>
      {modifiers.selected ? (
        <Check
          data-selected-indicator="true"
          className="pointer-events-none absolute top-0.5 right-0.5 h-3 w-3 text-nt-tenant-brand"
          strokeWidth={2.5}
          aria-hidden="true"
        />
      ) : null}
    </button>
  );
}

/**
 * Standard themed Calendar primitive built on `react-day-picker` with Civic
 * Porcelain `--nt-*` tokens, Vietnamese captions and weekday headings, and
 * >= 44x44px day touch targets.
 */
export function Calendar(inputProps: CalendarProps) {
  const {
    'aria-label': ariaLabel,
    'aria-labelledby': ariaLabelledBy,
    className,
    classNames,
    components,
    formatters,
    labels,
    locale = vi,
    ...dayPickerProps
  } = inputProps;

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      className="w-full overflow-x-auto"
    >
      <DayPicker
        locale={locale}
        weekStartsOn={1}
        showOutsideDays={false}
        classNames={{ ...calendarClassNames, ...classNames }}
        formatters={{ ...defaultFormatters, ...formatters }}
        labels={{ ...defaultLabels, ...labels }}
        components={{
          Chevron: CalendarChevron,
          DayButton: CalendarDayButton,
          ...components,
        }}
        className={cn('w-full font-sans text-nt-ink', className)}
        {...dayPickerProps}
      />
    </div>
  );
}
