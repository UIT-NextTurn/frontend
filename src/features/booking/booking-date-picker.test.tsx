import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { BookingDatePicker } from './booking-date-picker';

describe('BookingDatePicker', () => {
  it('enables all windowDates when enabledDates is null and restricts dates for an explicit Service Point', async () => {
    const user = userEvent.setup();
    const onSelectDate = jest.fn();

    const { rerender } = render(
      <BookingDatePicker
        windowDates={['2026-12-11', '2026-12-12', '2026-12-13']}
        enabledDates={null}
        selectedDate={null}
        onSelectDate={onSelectDate}
      />
    );

    const day1 = screen.getByRole('button', { name: /2026-12-11/ });
    const day2 = screen.getByRole('button', { name: /2026-12-12/ });
    expect(day1).toBeEnabled();
    expect(day2).toBeEnabled();

    await user.click(day2);
    expect(onSelectDate).toHaveBeenCalledWith('2026-12-12');

    rerender(
      <BookingDatePicker
        windowDates={['2026-12-11', '2026-12-12', '2026-12-13']}
        enabledDates={new Set(['2026-12-13'])}
        selectedDate={null}
        onSelectDate={onSelectDate}
      />
    );

    expect(screen.getByRole('button', { name: /2026-12-11/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /2026-12-12/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /2026-12-13/ })).toBeEnabled();
  });

  it('shows an empty message when the selected Service Point has no dates in window', () => {
    render(
      <BookingDatePicker
        windowDates={['2026-12-11', '2026-12-12']}
        enabledDates={new Set()}
        selectedDate={null}
        onSelectDate={jest.fn()}
      />
    );

    expect(screen.getByText(/Điểm phục vụ đã chọn chưa có lịch trực phù hợp/i)).toBeInTheDocument();
  });

  it('pages dates by calendar month (at most one month per page) and notifies visible month changes', async () => {
    const user = userEvent.setup();
    const onVisibleMonthChange = jest.fn();

    render(
      <BookingDatePicker
        windowDates={['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']}
        enabledDates={new Set(['2026-12-31', '2027-01-02'])}
        selectedDate={null}
        onVisibleMonthChange={onVisibleMonthChange}
        onSelectDate={jest.fn()}
      />
    );

    expect(screen.getByText('Tháng 12/2026')).toBeInTheDocument();
    expect(screen.getAllByText(/Tháng \d+\/\d{4}/)).toHaveLength(1);
    expect(screen.getByRole('button', { name: /2026-12-30/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /2026-12-31/ })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /2027-01-01/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tháng trước' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
    expect(onVisibleMonthChange).toHaveBeenCalledWith('2026-12');

    await user.click(screen.getByRole('button', { name: 'Tháng sau' }));

    expect(screen.getByText('Tháng 1/2027')).toBeInTheDocument();
    expect(screen.getAllByText(/Tháng \d+\/\d{4}/)).toHaveLength(1);
    expect(screen.getByRole('button', { name: /2027-01-01/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /2027-01-02/ })).toBeEnabled();
    expect(screen.getByRole('button', { name: /2027-01-03/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Tháng sau' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
    expect(onVisibleMonthChange).toHaveBeenCalledWith('2027-01');
  });

  it('bounds selectable dates by today and maxAdvanceBookingDays window dates', async () => {
    const user = userEvent.setup();
    const onSelectDate = jest.fn();

    render(
      <BookingDatePicker
        windowDates={['2026-12-23', '2026-12-24', '2026-12-25']}
        enabledDates={null}
        selectedDate={null}
        onSelectDate={onSelectDate}
      />
    );

    expect(screen.getByRole('button', { name: /2026-12-22/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /2026-12-23/ })).toBeEnabled();
    expect(screen.getByRole('button', { name: /2026-12-25/ })).toBeEnabled();
    expect(screen.getByRole('button', { name: /2026-12-26/ })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /2026-12-26/ }));
    expect(onSelectDate).not.toHaveBeenCalled();
  });

  it('disables dates without available Time Slots and prevents clicking them', async () => {
    const user = userEvent.setup();
    const onSelectDate = jest.fn();

    render(
      <BookingDatePicker
        windowDates={['2026-12-11', '2026-12-12', '2026-12-13']}
        enabledDates={new Set(['2026-12-13'])}
        selectedDate={null}
        onSelectDate={onSelectDate}
      />
    );

    const noSlotDay = screen.getByRole('button', { name: /2026-12-12/ });
    expect(noSlotDay).toBeDisabled();
    await user.click(noSlotDay);
    expect(onSelectDate).not.toHaveBeenCalled();

    const availableDay = screen.getByRole('button', { name: /2026-12-13/ });
    await user.click(availableDay);
    expect(onSelectDate).toHaveBeenCalledWith('2026-12-13');
  });

  it('notifies onVisibleMonthChange exactly once per visible month for prefetching', async () => {
    const user = userEvent.setup();
    const onVisibleMonthChange = jest.fn();
    const baseProps = {
      windowDates: ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'],
      enabledDates: new Set(['2026-12-31', '2027-01-02']),
      onSelectDate: jest.fn(),
    } as const;

    const { rerender } = render(
      <BookingDatePicker
        {...baseProps}
        selectedDate={null}
        onVisibleMonthChange={onVisibleMonthChange}
      />
    );

    expect(onVisibleMonthChange).toHaveBeenCalledTimes(1);
    expect(onVisibleMonthChange).toHaveBeenLastCalledWith('2026-12');

    rerender(
      <BookingDatePicker
        {...baseProps}
        selectedDate="2026-12-31"
        onVisibleMonthChange={onVisibleMonthChange}
      />
    );
    expect(onVisibleMonthChange).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Tháng sau' }));
    expect(onVisibleMonthChange).toHaveBeenCalledTimes(2);
    expect(onVisibleMonthChange).toHaveBeenLastCalledWith('2027-01');
  });

  it('keeps the calendar visible with progressive availability loading instead of a full-grid spinner', () => {
    const { rerender } = render(
      <BookingDatePicker
        windowDates={['2026-12-11', '2026-12-12', '2026-12-13']}
        enabledDates={null}
        selectedDate={null}
        isLoadingAvailability
        onSelectDate={jest.fn()}
      />
    );

    expect(screen.getByText('Đang kiểm tra ngày còn khung giờ trống...')).toBeInTheDocument();
    expect(screen.getByText('Tháng 12/2026')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /2026-12-12/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /2026-12-12/ })).toBeDisabled();
    expect(screen.queryByText(/Điểm phục vụ đã chọn chưa có lịch trực/)).not.toBeInTheDocument();

    rerender(
      <BookingDatePicker
        windowDates={['2026-12-11', '2026-12-12', '2026-12-13']}
        enabledDates={new Set(['2026-12-12'])}
        selectedDate={null}
        isLoadingAvailability={false}
        onSelectDate={jest.fn()}
      />
    );

    expect(screen.queryByText('Đang kiểm tra ngày còn khung giờ trống...')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /2026-12-12/ })).toBeEnabled();
    expect(screen.getByRole('button', { name: /2026-12-13/ })).toBeDisabled();
  });

  it('renders Vietnamese labels and responsive touch targets with selected state', () => {
    render(
      <BookingDatePicker
        windowDates={['2026-12-11', '2026-12-12']}
        enabledDates={null}
        selectedDate="2026-12-12"
        onSelectDate={jest.fn()}
      />
    );

    expect(screen.getByText('Tháng 12/2026')).toBeInTheDocument();
    expect(screen.getByText('T2')).toBeInTheDocument();

    const selectedDay = screen.getByRole('button', { name: /Thứ 7 12\/12 \(2026-12-12\)/ });
    expect(selectedDay).toHaveAttribute('aria-pressed', 'true');
    expect(selectedDay.closest('[role="gridcell"]')).toHaveAttribute('aria-selected', 'true');
    expect(selectedDay.className).toContain('min-h-[44px]');
    expect(selectedDay.className).toContain('min-w-[36px]');
    expect(selectedDay.className).toContain('sm:min-w-[44px]');
  });

  it('supports keyboard arrow navigation and Enter selection', async () => {
    const user = userEvent.setup();
    const onSelectDate = jest.fn();

    render(
      <BookingDatePicker
        windowDates={['2026-12-11', '2026-12-12', '2026-12-13']}
        enabledDates={null}
        selectedDate={null}
        onSelectDate={onSelectDate}
      />
    );

    const day12 = screen.getByRole('button', { name: /2026-12-12/ });
    act(() => {
      day12.focus();
    });
    expect(day12).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('button', { name: /2026-12-13/ })).toHaveFocus();

    await user.keyboard('{Enter}');
    expect(onSelectDate).toHaveBeenCalledWith('2026-12-13');
  });

  it('exposes one tab stop for the entire date grid, skips disabled dates with arrows, and shows a non-color checkmark on the selected date', async () => {
    const user = userEvent.setup();

    render(
      <BookingDatePicker
        windowDates={['2026-12-11', '2026-12-12', '2026-12-13']}
        enabledDates={new Set(['2026-12-11', '2026-12-13'])}
        selectedDate="2026-12-11"
        onSelectDate={jest.fn()}
      />
    );

    const allDayButtons = within(screen.getByRole('grid')).getAllByRole('button');
    expect(allDayButtons.length).toBeGreaterThanOrEqual(28);
    const tabbableDays = allDayButtons.filter((button) => button.getAttribute('tabindex') === '0');
    expect(tabbableDays).toHaveLength(1);

    const day11 = screen.getByRole('button', { name: /2026-12-11/ });
    const day13 = screen.getByRole('button', { name: /2026-12-13/ });
    expect(tabbableDays[0]).toBe(day11);

    const indicator = day11.querySelector('[data-selected-indicator="true"]');
    expect(indicator).not.toBeNull();
    expect(indicator).toHaveAttribute('aria-hidden', 'true');
    expect(day13.querySelector('[data-selected-indicator="true"]')).toBeNull();

    act(() => {
      day11.focus();
    });
    await user.keyboard('{ArrowRight}');
    expect(day13).toHaveFocus();
  });

  it('renders controlled visibleMonth, reacts to parent updates, and emits onVisibleMonthChange on prev/next navigation', async () => {
    const user = userEvent.setup();
    const onVisibleMonthChange = jest.fn();
    const windowDates = ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'];
    const enabledDates = new Set(['2026-12-31', '2027-01-02']);

    const { rerender } = render(
      <BookingDatePicker
        windowDates={windowDates}
        enabledDates={enabledDates}
        selectedDate={null}
        visibleMonth="2027-01"
        onVisibleMonthChange={onVisibleMonthChange}
        onSelectDate={jest.fn()}
      />
    );

    expect(screen.getByText('Tháng 1/2027')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /2027-01-02/ })).toBeEnabled();
    expect(onVisibleMonthChange).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Tháng trước' }));
    expect(onVisibleMonthChange).toHaveBeenCalledTimes(1);
    expect(onVisibleMonthChange).toHaveBeenLastCalledWith('2026-12');
    // Still controlled at 2027-01 until parent updates visibleMonth
    expect(screen.getByText('Tháng 1/2027')).toBeInTheDocument();

    rerender(
      <BookingDatePicker
        windowDates={windowDates}
        enabledDates={enabledDates}
        selectedDate={null}
        visibleMonth="2026-12"
        onVisibleMonthChange={onVisibleMonthChange}
        onSelectDate={jest.fn()}
      />
    );

    expect(screen.getByText('Tháng 12/2026')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /2026-12-31/ })).toBeEnabled();
    expect(onVisibleMonthChange).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Tháng sau' }));
    expect(onVisibleMonthChange).toHaveBeenCalledTimes(2);
    expect(onVisibleMonthChange).toHaveBeenLastCalledWith('2027-01');
  });

  it('falls back to selectedMonth or firstMonth when controlled visibleMonth is null or out-of-window without calling onVisibleMonthChange', () => {
    const onVisibleMonthChange = jest.fn();
    const windowDates = ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'];
    const enabledDates = new Set(['2026-12-31', '2027-01-02']);

    const { rerender } = render(
      <BookingDatePicker
        windowDates={windowDates}
        enabledDates={enabledDates}
        selectedDate={null}
        visibleMonth={null}
        onVisibleMonthChange={onVisibleMonthChange}
        onSelectDate={jest.fn()}
      />
    );

    expect(screen.getByText('Tháng 12/2026')).toBeInTheDocument();
    expect(onVisibleMonthChange).not.toHaveBeenCalled();

    rerender(
      <BookingDatePicker
        windowDates={windowDates}
        enabledDates={enabledDates}
        selectedDate="2027-01-02"
        visibleMonth={null}
        onVisibleMonthChange={onVisibleMonthChange}
        onSelectDate={jest.fn()}
      />
    );

    expect(screen.getByText('Tháng 1/2027')).toBeInTheDocument();
    expect(onVisibleMonthChange).not.toHaveBeenCalled();

    rerender(
      <BookingDatePicker
        windowDates={windowDates}
        enabledDates={enabledDates}
        selectedDate={null}
        visibleMonth="2028-05"
        onVisibleMonthChange={onVisibleMonthChange}
        onSelectDate={jest.fn()}
      />
    );

    expect(screen.getByText('Tháng 12/2026')).toBeInTheDocument();
    expect(onVisibleMonthChange).not.toHaveBeenCalled();
  });
});
