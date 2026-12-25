import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { Calendar } from './calendar';

function getDayButton(isoDate: string): HTMLButtonElement {
  const button = document.querySelector<HTMLButtonElement>(`button[data-day="${isoDate}"]`);
  if (!button) {
    throw new Error(`Day button for ${isoDate} was not rendered`);
  }
  return button;
}

describe('Calendar', () => {
  it('renders Vietnamese month and weekday labels with native grid and button semantics', () => {
    render(
      <Calendar
        mode="single"
        selected={new Date(2026, 11, 12)}
        month={new Date(2026, 11, 1)}
        startMonth={new Date(2026, 11, 1)}
        endMonth={new Date(2026, 11, 1)}
        weekStartsOn={1}
        showOutsideDays={false}
      />
    );

    expect(screen.getByText('Tháng 12/2026')).toBeInTheDocument();
    expect(
      ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((label) => screen.getByText(label))
    ).toHaveLength(7);

    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    expect(screen.queryAllByRole('radio')).toHaveLength(0);

    const grid = screen.getByRole('grid');
    expect(grid.className).toContain('table-fixed');

    const dayButton = getDayButton('2026-12-12');
    expect(dayButton).not.toHaveAttribute('role');
    expect(dayButton).toHaveAttribute('aria-pressed', 'true');
    expect(dayButton).toHaveAccessibleName(/Thứ Bảy/i);

    const selectedCell = dayButton.closest('td');
    expect(selectedCell).toHaveAttribute('role', 'gridcell');
    expect(selectedCell).toHaveAttribute('aria-selected', 'true');

    const unselectedButton = getDayButton('2026-12-15');
    expect(unselectedButton).not.toHaveAttribute('aria-pressed');
    expect(unselectedButton.closest('td')).not.toHaveAttribute('aria-selected', 'true');
  });

  it('renders responsive day touch targets styled with Civic Porcelain tokens', () => {
    render(
      <Calendar
        mode="single"
        month={new Date(2026, 11, 1)}
        startMonth={new Date(2026, 11, 1)}
        endMonth={new Date(2026, 11, 1)}
        weekStartsOn={1}
        showOutsideDays={false}
      />
    );

    const dayButton = getDayButton('2026-12-15');
    expect(dayButton.className).toContain('min-h-[44px]');
    expect(dayButton.className).toContain('w-full');
    expect(dayButton.className).toContain('min-w-[36px]');
    expect(dayButton.className).toContain('sm:min-w-[44px]');
    expect(dayButton.className).toContain('rounded-nt-control');
    expect(dayButton.className).not.toMatch(/#[0-9a-f]{3,8}/i);

    const previousButton = screen.getByRole('button', { name: 'Tháng trước' });
    const nextButton = screen.getByRole('button', { name: 'Tháng sau' });
    expect(previousButton.className).toContain('h-11');
    expect(previousButton.className).toContain('w-11');
    expect(nextButton.className).toContain('h-11');
    expect(nextButton.className).toContain('w-11');
  });

  it('pages one month at a time within startMonth and endMonth bounds', async () => {
    const user = userEvent.setup();
    const onMonthChange = jest.fn();
    const { rerender } = render(
      <Calendar
        mode="single"
        month={new Date(2026, 11, 1)}
        startMonth={new Date(2026, 11, 1)}
        endMonth={new Date(2027, 0, 1)}
        weekStartsOn={1}
        showOutsideDays={false}
        onMonthChange={onMonthChange}
      />
    );

    expect(screen.getByText('Tháng 12/2026')).toBeInTheDocument();
    expect(screen.getAllByText(/Tháng \d+\/\d{4}/)).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Tháng trước' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
    expect(screen.getByRole('button', { name: 'Tháng sau' })).not.toHaveAttribute('aria-disabled');

    await user.click(screen.getByRole('button', { name: 'Tháng sau' }));
    expect(onMonthChange).toHaveBeenCalledTimes(1);
    expect(onMonthChange.mock.calls[0]?.[0]).toEqual(new Date(2027, 0, 1));

    rerender(
      <Calendar
        mode="single"
        month={new Date(2027, 0, 1)}
        startMonth={new Date(2026, 11, 1)}
        endMonth={new Date(2027, 0, 1)}
        weekStartsOn={1}
        showOutsideDays={false}
        onMonthChange={onMonthChange}
      />
    );

    expect(screen.getByText('Tháng 1/2027')).toBeInTheDocument();
    expect(screen.getAllByText(/Tháng \d+\/\d{4}/)).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Tháng sau' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );
    expect(screen.getByRole('button', { name: 'Tháng trước' })).not.toHaveAttribute(
      'aria-disabled'
    );
  });

  it('supports keyboard arrow navigation between day buttons', async () => {
    const user = userEvent.setup();
    render(
      <Calendar
        mode="single"
        month={new Date(2026, 11, 1)}
        startMonth={new Date(2026, 11, 1)}
        endMonth={new Date(2026, 11, 1)}
        weekStartsOn={1}
        showOutsideDays={false}
      />
    );

    const day15 = getDayButton('2026-12-15');
    act(() => {
      day15.focus();
    });
    expect(day15).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(getDayButton('2026-12-16')).toHaveFocus();

    await user.keyboard('{ArrowDown}');
    expect(getDayButton('2026-12-23')).toHaveFocus();
  });

  it('exposes a single tab stop for the month grid and shows a non-color checkmark icon on the selected day', () => {
    render(
      <Calendar
        mode="single"
        selected={new Date(2026, 11, 15)}
        month={new Date(2026, 11, 1)}
        startMonth={new Date(2026, 11, 1)}
        endMonth={new Date(2026, 11, 1)}
        weekStartsOn={1}
        showOutsideDays={false}
      />
    );

    const allDayButtons = within(screen.getByRole('grid')).getAllByRole('button');
    const tabbableDays = allDayButtons.filter((button) => button.getAttribute('tabindex') === '0');
    expect(tabbableDays).toHaveLength(1);
    expect(tabbableDays[0]).toBe(getDayButton('2026-12-15'));

    const selectedDay = getDayButton('2026-12-15');
    expect(selectedDay).toHaveAttribute('aria-pressed', 'true');
    const indicator = selectedDay.querySelector('[data-selected-indicator="true"]');
    expect(indicator).not.toBeNull();
    expect(indicator).toHaveAttribute('aria-hidden', 'true');
    expect(getDayButton('2026-12-16').querySelector('[data-selected-indicator="true"]')).toBeNull();
  });
});
