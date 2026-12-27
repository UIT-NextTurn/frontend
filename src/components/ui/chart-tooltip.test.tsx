import { act, fireEvent, render, screen } from '@testing-library/react';

import { ChartTooltip, type ChartTooltipItem, useChartTooltip } from './chart-tooltip';

interface SamplePoint {
  label: string;
  value: number;
}

function ChartTooltipHarness({
  items,
  closeDelayMs,
  disabled = false,
}: {
  items: ReadonlyArray<ChartTooltipItem<SamplePoint>>;
  closeDelayMs?: number;
  disabled?: boolean;
}) {
  const tooltip = useChartTooltip<SamplePoint>({ closeDelayMs });

  return (
    <div className="relative h-40 w-80">
      <svg viewBox="0 0 100 100" role="img" aria-label="Biểu đồ thử nghiệm">
        {items.map((item) => (
          <rect
            key={item.id}
            data-testid={`trigger-${item.id}`}
            x={item.xPercent}
            y={item.yPercent}
            width="10"
            height="10"
            aria-label={item.data.label}
            {...tooltip.getTriggerProps(item, { disabled })}
          />
        ))}
      </svg>
      <ChartTooltip {...tooltip.tooltipProps} testId="chart-tooltip">
        {tooltip.activeItem ? (
          <div>
            <span>{tooltip.activeItem.data.label}</span>
            <span>{tooltip.activeItem.data.value}</span>
          </div>
        ) : null}
      </ChartTooltip>
    </div>
  );
}

describe('ChartTooltip & useChartTooltip', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('opens on hover, binds aria-describedby, persists when hovering tooltip content, and closes after leaving', () => {
    render(
      <ChartTooltipHarness
        items={[{ id: 'mid', data: { label: 'Điểm giữa', value: 42 }, xPercent: 50, yPercent: 50 }]}
      />
    );

    const trigger = screen.getByTestId('trigger-mid');
    expect(trigger).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    fireEvent.mouseEnter(trigger);

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('Điểm giữa');
    expect(tooltip).toHaveTextContent('42');
    expect(tooltip).toHaveAttribute('data-align-x', 'center');
    expect(tooltip).toHaveAttribute('data-align-y', 'top');
    expect(tooltip.className).not.toContain('pointer-events-none');
    expect(trigger).toHaveAttribute('aria-describedby', tooltip.id);

    // Leaving trigger and entering tooltip within grace window keeps tooltip open (SC 1.4.13 Hoverable)
    fireEvent.mouseLeave(trigger);
    act(() => {
      jest.advanceTimersByTime(60);
    });
    fireEvent.mouseEnter(tooltip);
    act(() => {
      jest.advanceTimersByTime(200);
    });
    expect(screen.getByRole('tooltip')).toBeInTheDocument();

    // Leaving tooltip closes after grace window
    fireEvent.mouseLeave(tooltip);
    act(() => {
      jest.advanceTimersByTime(150);
    });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(trigger).not.toHaveAttribute('aria-describedby');
  });

  it('opens on keyboard focus, dismisses on Escape while keeping trigger focus, and closes on blur', () => {
    render(
      <ChartTooltipHarness
        items={[{ id: 'p1', data: { label: 'Ngày 1', value: 15 }, xPercent: 50, yPercent: 60 }]}
      />
    );

    const trigger = screen.getByTestId('trigger-p1');
    act(() => {
      trigger.focus();
    });
    fireEvent.focus(trigger);

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('Ngày 1');
    expect(trigger).toHaveAttribute('aria-describedby', tooltip.id);

    // Dismiss via Escape without moving focus
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    // Re-open on focus and close on blur
    fireEvent.focus(trigger);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();

    fireEvent.blur(trigger);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('dismisses a hover-opened tooltip on Escape without moving the pointer', () => {
    render(
      <ChartTooltipHarness
        items={[{ id: 'p1', data: { label: 'Hover', value: 7 }, xPercent: 45, yPercent: 50 }]}
      />
    );

    fireEvent.mouseEnter(screen.getByTestId('trigger-p1'));
    expect(screen.getByRole('tooltip')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('clamps coordinates and adjusts alignment near left, right, and top edges', () => {
    render(
      <ChartTooltipHarness
        items={[
          {
            id: 'left-top',
            data: { label: 'Góc trái trên', value: 1 },
            xPercent: -10,
            yPercent: 5,
          },
          {
            id: 'right-bottom',
            data: { label: 'Góc phải dưới', value: 2 },
            xPercent: 120,
            yPercent: 90,
          },
        ]}
      />
    );

    fireEvent.mouseEnter(screen.getByTestId('trigger-left-top'));
    const leftTopTooltip = screen.getByRole('tooltip');
    expect(leftTopTooltip).toHaveAttribute('data-align-x', 'left');
    expect(leftTopTooltip).toHaveAttribute('data-align-y', 'bottom');
    expect(leftTopTooltip.style.left).toBe('0%');
    expect(leftTopTooltip.style.top).toBe('5%');
    expect(leftTopTooltip.style.transform).toBe('translate(0%, 8px)');

    fireEvent.mouseEnter(screen.getByTestId('trigger-right-bottom'));
    const rightBottomTooltip = screen.getByRole('tooltip');
    expect(rightBottomTooltip).toHaveAttribute('data-align-x', 'right');
    expect(rightBottomTooltip).toHaveAttribute('data-align-y', 'top');
    expect(rightBottomTooltip.style.left).toBe('100%');
    expect(rightBottomTooltip.style.top).toBe('90%');
    expect(rightBottomTooltip.style.transform).toBe('translate(-100%, calc(-100% - 8px))');
  });

  it('omits tabIndex and does not open when trigger is disabled', () => {
    render(
      <ChartTooltipHarness
        disabled
        items={[{ id: 'hidden', data: { label: 'Ẩn', value: 0 }, xPercent: 50, yPercent: 50 }]}
      />
    );

    const trigger = screen.getByTestId('trigger-hidden');
    expect(trigger).not.toHaveAttribute('tabindex');

    fireEvent.mouseEnter(trigger);
    fireEvent.focus(trigger);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('closes immediately on mouse leave when closeDelayMs is 0', () => {
    render(
      <ChartTooltipHarness
        closeDelayMs={0}
        items={[
          { id: 'instant', data: { label: 'Tức thì', value: 9 }, xPercent: 50, yPercent: 50 },
        ]}
      />
    );

    const trigger = screen.getByTestId('trigger-instant');
    fireEvent.mouseEnter(trigger);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();

    fireEvent.mouseLeave(trigger);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });
});
