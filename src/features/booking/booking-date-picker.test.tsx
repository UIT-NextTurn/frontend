import { render, screen } from '@testing-library/react';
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

    const day1 = screen.getByRole('radio', { name: /2026-12-11/ });
    const day2 = screen.getByRole('radio', { name: /2026-12-12/ });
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

    expect(screen.getByRole('radio', { name: /2026-12-11/ })).toBeDisabled();
    expect(screen.getByRole('radio', { name: /2026-12-12/ })).toBeDisabled();
    expect(screen.getByRole('radio', { name: /2026-12-13/ })).toBeEnabled();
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
    expect(screen.getByRole('radio', { name: /2026-12-30/ })).toBeDisabled();
    expect(screen.getByRole('radio', { name: /2026-12-31/ })).toBeEnabled();
    expect(screen.queryByRole('radio', { name: /2027-01-01/ })).not.toBeInTheDocument();
    expect(onVisibleMonthChange).toHaveBeenCalledWith('2026-12');

    await user.click(screen.getByRole('button', { name: 'Tháng sau' }));

    expect(screen.getByText('Tháng 1/2027')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /2027-01-01/ })).toBeDisabled();
    expect(screen.getByRole('radio', { name: /2027-01-02/ })).toBeEnabled();
    expect(onVisibleMonthChange).toHaveBeenCalledWith('2027-01');
  });
});
