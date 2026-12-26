import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';

import { Button } from './button';
import { Tooltip, TooltipProvider } from './tooltip';

function renderWithTooltipProvider(ui: ReactNode) {
  return render(
    <TooltipProvider delayDuration={0} disableHoverableContent={false}>
      {ui}
    </TooltipProvider>
  );
}

describe('Tooltip', () => {
  it('opens in a portal on pointer hover, binds aria-describedby dynamically, remains open when hovering content, and closes on unhover', async () => {
    const user = userEvent.setup();

    const { container } = renderWithTooltipProvider(
      <Tooltip testId="locked-tooltip" content="Chưa đủ điều kiện vắng mặt">
        <Button aria-disabled="true">Vắng mặt</Button>
      </Tooltip>
    );

    const trigger = screen.getByRole('button', { name: 'Vắng mặt' });

    expect(trigger).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    await user.hover(trigger);

    const tooltip = await screen.findByRole('tooltip');
    const content = screen.getByTestId('locked-tooltip');

    expect(tooltip).toHaveTextContent('Chưa đủ điều kiện vắng mặt');
    expect(container).not.toContainElement(content);
    expect(document.body).toContainElement(content);
    expect(content.className).not.toContain('pointer-events-none');

    const describedById = trigger.getAttribute('aria-describedby');
    expect(describedById).toBeTruthy();
    expect(tooltip).toHaveAttribute('id', describedById!);

    await user.hover(content);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();

    await user.unhover(content);
    await user.pointer({ target: document.body, coords: { x: 200, y: 200 } });
    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });
    expect(trigger).not.toHaveAttribute('aria-describedby');
  });

  it('opens on keyboard focus, dismisses on Escape while keeping trigger focus, and closes on blur', async () => {
    const user = userEvent.setup();

    renderWithTooltipProvider(
      <>
        <Tooltip content="Thông tin bổ sung">
          <Button>Thao tác</Button>
        </Tooltip>
        <Button>Tiếp theo</Button>
      </>
    );

    const trigger = screen.getByRole('button', { name: 'Thao tác' });

    await user.tab();
    expect(trigger).toHaveFocus();

    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent('Thông tin bổ sung');
    expect(trigger).toHaveAttribute('aria-describedby', tooltip.id);

    await user.keyboard('{Escape}');
    expect(trigger).toHaveFocus();
    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });

    await user.tab();
    expect(screen.getByRole('button', { name: 'Tiếp theo' })).toHaveFocus();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('dismisses a hover-opened tooltip on Escape without moving the pointer', async () => {
    const user = userEvent.setup();

    renderWithTooltipProvider(
      <Tooltip content="Lý do khóa">
        <Button>Khóa</Button>
      </Tooltip>
    );

    const trigger = screen.getByRole('button', { name: 'Khóa' });

    await user.hover(trigger);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Lý do khóa');

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });
  });

  it('renders children directly without tooltip or aria-describedby when disabled', async () => {
    const user = userEvent.setup();

    renderWithTooltipProvider(
      <Tooltip content="Ẩn" disabled>
        <Button>Bình thường</Button>
      </Tooltip>
    );

    const trigger = screen.getByRole('button', { name: 'Bình thường' });
    await user.hover(trigger);

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(trigger).not.toHaveAttribute('aria-describedby');
  });

  it('wraps popup content within narrow viewports and renders trigger directly without an extra wrapper span', async () => {
    const user = userEvent.setup();

    const { container } = renderWithTooltipProvider(
      <Tooltip
        testId="wrap-tooltip-content"
        content="Lịch hẹn không thuộc dịch vụ gắn với Điểm tiếp đón."
      >
        <Button>Check-in nhanh</Button>
      </Tooltip>
    );

    const trigger = screen.getByRole('button', { name: 'Check-in nhanh' });
    expect(trigger.parentElement).toBe(container);

    await user.hover(trigger);

    const popupBody = await screen.findByTestId('wrap-tooltip-content');
    expect(popupBody.className).toContain('max-w-[min(18rem,calc(100vw-2rem))]');
    expect(popupBody.className).toContain('whitespace-normal');
    expect(popupBody.className).toContain('break-words');
    expect(popupBody.className).not.toContain('whitespace-nowrap');
  });
});
