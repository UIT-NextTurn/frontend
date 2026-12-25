import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { Button } from './button';
import { Tooltip } from './tooltip';

describe('Tooltip', () => {
  it('opens on pointer hover, remains open when hovering tooltip content without pointer-events-none, and closes on unhover', async () => {
    const user = userEvent.setup();

    render(
      <Tooltip id="locked-reason" testId="locked-tooltip" content="Chưa đủ điều kiện vắng mặt">
        <Button aria-describedby="locked-reason">Vắng mặt</Button>
      </Tooltip>
    );

    const trigger = screen.getByRole('button', { name: 'Vắng mặt' });
    const tooltip = screen.getByRole('tooltip');

    expect(tooltip).toHaveAttribute('id', 'locked-reason');
    expect(tooltip).toHaveAttribute('data-state', 'closed');
    expect(tooltip.className).toContain('hidden');
    expect(tooltip.className).not.toContain('pointer-events-none');

    await user.hover(trigger);
    expect(tooltip).toHaveAttribute('data-state', 'open');
    expect(tooltip.className).toContain('block');
    expect(tooltip.className).not.toContain('hidden');

    await user.hover(tooltip);
    expect(tooltip).toHaveAttribute('data-state', 'open');
    expect(tooltip.className).toContain('block');

    await user.unhover(tooltip);
    expect(tooltip).toHaveAttribute('data-state', 'closed');
    expect(tooltip.className).toContain('hidden');
  });

  it('opens on keyboard focus, dismisses on Escape while keeping trigger focus, and closes on blur', async () => {
    const user = userEvent.setup();

    render(
      <>
        <Tooltip id="focus-reason" content="Thông tin bổ sung">
          <Button aria-describedby="focus-reason">Thao tác</Button>
        </Tooltip>
        <Button>Tiếp theo</Button>
      </>
    );

    const trigger = screen.getByRole('button', { name: 'Thao tác' });
    const tooltip = screen.getByRole('tooltip');

    await user.tab();
    expect(trigger).toHaveFocus();
    expect(tooltip).toHaveAttribute('data-state', 'open');
    expect(tooltip.className).toContain('block');

    await user.keyboard('{Escape}');
    expect(trigger).toHaveFocus();
    expect(tooltip).toHaveAttribute('data-state', 'closed');
    expect(tooltip.className).toContain('hidden');

    await user.tab();
    expect(screen.getByRole('button', { name: 'Tiếp theo' })).toHaveFocus();
    expect(tooltip).toHaveAttribute('data-state', 'closed');
  });

  it('dismisses a hover-opened tooltip on Escape without moving the pointer', async () => {
    const user = userEvent.setup();

    render(
      <Tooltip id="hover-escape" content="Lý do khóa">
        <Button aria-describedby="hover-escape">Khóa</Button>
      </Tooltip>
    );

    const trigger = screen.getByRole('button', { name: 'Khóa' });
    const tooltip = screen.getByRole('tooltip');

    await user.hover(trigger);
    expect(tooltip).toHaveAttribute('data-state', 'open');

    await user.keyboard('{Escape}');
    expect(tooltip).toHaveAttribute('data-state', 'closed');
    expect(tooltip.className).toContain('hidden');
  });

  it('does not render role="tooltip" when disabled', () => {
    render(
      <Tooltip id="disabled-tip" content="Ẩn" disabled>
        <Button>Bình thường</Button>
      </Tooltip>
    );

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('wraps popup content within narrow viewports and renders no aria-disabled on the generic wrapper span', () => {
    render(
      <Tooltip
        id="wrap-reason"
        wrapperTestId="wrap-trigger-wrapper"
        content="Lịch hẹn không thuộc dịch vụ gắn với Điểm tiếp đón."
      >
        <Button aria-describedby="wrap-reason">Check-in nhanh</Button>
      </Tooltip>
    );

    const wrapper = screen.getByTestId('wrap-trigger-wrapper');
    expect(wrapper.tagName).toBe('SPAN');
    expect(wrapper).not.toHaveAttribute('aria-disabled');

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip.className).toContain('left-1/2');
    expect(tooltip.className).toContain('-translate-x-1/2');
    expect(tooltip.className).toContain('sm:left-0');
    expect(tooltip.className).toContain('sm:translate-x-0');
    expect(tooltip.className).toContain('max-w-[min(18rem,calc(100vw-2rem))]');

    const popupBody = tooltip.firstElementChild as HTMLElement;
    expect(popupBody.className).toContain('max-w-[min(18rem,calc(100vw-2rem))]');
    expect(popupBody.className).toContain('whitespace-normal');
    expect(popupBody.className).toContain('break-words');
    expect(popupBody.className).not.toContain('whitespace-nowrap');
  });
});
