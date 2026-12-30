import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { TimeSlot } from './booking.schema';
import { TimeSlotGrid } from './time-slot-grid';

function makeSlot(overrides: Partial<TimeSlot> = {}): TimeSlot {
  return {
    id: 'slot-1',
    serviceId: 'svc-1',
    serviceName: 'Khám tổng quát',
    workDate: '2026-12-12',
    slotStart: '09:00:00',
    slotEnd: '09:30:00',
    capacityPerSlot: 2,
    bookedCount: 0,
    availableCount: 2,
    status: 'AVAILABLE',
    ...overrides,
  };
}

describe('TimeSlotGrid', () => {
  it('renders eligible slots with >=48px touch targets, filters when availableServicePointIds is present, and keeps slots when omitted', async () => {
    const user = userEvent.setup();
    const onSelectSlot = jest.fn();
    const now = new Date('2026-12-12T06:00:00.000Z');

    render(
      <TimeSlotGrid
        slots={[
          makeSlot({
            id: 'slot-match',
            slotStart: '09:00:00',
            slotEnd: '09:30:00',
            availableCount: 1,
            availableServicePointIds: ['sp-1'],
          }),
          makeSlot({
            id: 'slot-other-sp',
            slotStart: '09:30:00',
            slotEnd: '10:00:00',
            availableCount: 2,
            availableServicePointIds: ['sp-2'],
          }),
          makeSlot({
            id: 'slot-missing-sp-field',
            slotStart: '10:00:00',
            slotEnd: '10:30:00',
            availableCount: 2,
          }),
        ]}
        selectedServicePointId="sp-1"
        minLeadTimeHours={2}
        now={now}
        onSelectSlot={onSelectSlot}
      />
    );

    const matchingButton = screen.getByRole('button', { name: /09:00 - 09:30/i });
    expect(matchingButton).toBeEnabled();
    expect(matchingButton.className).toMatch(/min-h-\[48px\]/);
    expect(screen.queryByRole('button', { name: /09:30 - 10:00/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /10:00 - 10:30/i })).toBeEnabled();

    await user.click(matchingButton);
    expect(onSelectSlot).toHaveBeenCalledWith(expect.objectContaining({ id: 'slot-match' }));
  });

  it('disables slots violating minLeadTimeHours and supports read-only isDisabled mode', async () => {
    const user = userEvent.setup();
    const onSelectSlot = jest.fn();
    const now = new Date('2026-12-12T07:30:00.000Z');

    const { rerender } = render(
      <TimeSlotGrid
        slots={[
          makeSlot({ id: 'soon', slotStart: '09:00:00', slotEnd: '09:30:00' }),
          makeSlot({ id: 'ok', slotStart: '10:00:00', slotEnd: '10:30:00' }),
        ]}
        selectedServicePointId={null}
        minLeadTimeHours={2}
        now={now}
        onSelectSlot={onSelectSlot}
      />
    );

    expect(screen.getByRole('button', { name: /09:00 - 09:30/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /10:00 - 10:30/i })).toBeEnabled();

    rerender(
      <TimeSlotGrid
        slots={[makeSlot({ id: 'ok', slotStart: '10:00:00', slotEnd: '10:30:00' })]}
        selectedServicePointId={null}
        minLeadTimeHours={2}
        now={now}
        isDisabled={true}
        onSelectSlot={onSelectSlot}
      />
    );

    const okBtn = screen.getByRole('button', { name: /10:00 - 10:30/i });
    expect(okBtn).toBeDisabled();
    await user.click(okBtn);
    expect(onSelectSlot).not.toHaveBeenCalled();
  });

  it('renders empty state when APPT_009 or no slots match', () => {
    render(
      <TimeSlotGrid
        slots={[]}
        selectedServicePointId={null}
        emptyMessage="Dịch vụ hiện không còn khung giờ trống cho ngày đã chọn."
        onSelectSlot={jest.fn()}
      />
    );

    expect(
      screen.getByText('Dịch vụ hiện không còn khung giờ trống cho ngày đã chọn.')
    ).toBeInTheDocument();
  });

  it('renders non-color selection indicators only on the selected slot button', () => {
    const slots = [
      makeSlot({ id: 'slot-1', slotStart: '09:00:00', slotEnd: '09:30:00' }),
      makeSlot({ id: 'slot-2', slotStart: '10:00:00', slotEnd: '10:30:00' }),
    ];

    const { rerender } = render(
      <TimeSlotGrid
        slots={slots}
        selectedSlotId="slot-1"
        selectedServicePointId={null}
        onSelectSlot={jest.fn()}
      />
    );

    const firstButton = screen.getByRole('button', { name: /09:00 - 09:30/i });
    const secondButton = screen.getByRole('button', { name: /10:00 - 10:30/i });

    expect(firstButton).toHaveAttribute('aria-pressed', 'true');
    expect(firstButton.className).toMatch(/\bring-1\b/);
    expect(firstButton.className).toMatch(/\bring-inset\b/);
    expect(firstButton.className).toMatch(/\bring-nt-tenant-brand-border\b/);
    expect(firstButton.className).toMatch(/\bforced-colors:border-2\b/);

    const firstIndicator = firstButton.querySelector('[data-selected-indicator="true"]');
    expect(firstIndicator).not.toBeNull();
    expect(firstIndicator).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('09:00 - 09:30').parentElement?.className).toMatch(/\bfont-bold\b/);

    expect(secondButton).toHaveAttribute('aria-pressed', 'false');
    expect(secondButton.className).not.toMatch(/\bring-1\b/);
    expect(secondButton.querySelector('[data-selected-indicator="true"]')).toBeNull();
    expect(screen.getByText('10:00 - 10:30').parentElement?.className).toMatch(/\bfont-medium\b/);

    rerender(
      <TimeSlotGrid
        slots={slots}
        selectedSlotId="slot-2"
        selectedServicePointId={null}
        onSelectSlot={jest.fn()}
      />
    );

    expect(firstButton).toHaveAttribute('aria-pressed', 'false');
    expect(firstButton.querySelector('[data-selected-indicator="true"]')).toBeNull();
    expect(screen.getByText('09:00 - 09:30').parentElement?.className).toMatch(/\bfont-medium\b/);

    expect(secondButton).toHaveAttribute('aria-pressed', 'true');
    const secondIndicator = secondButton.querySelector('[data-selected-indicator="true"]');
    expect(secondIndicator).not.toBeNull();
    expect(secondIndicator).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('10:00 - 10:30').parentElement?.className).toMatch(/\bfont-bold\b/);
  });

  it('passes timeZone to filterEligibleTimeSlots for fallback slots without slotStartAt', () => {
    // 2026-12-12T16:00:00Z is 08:00 in America/Los_Angeles (-08:00) and 23:00 in Asia/Ho_Chi_Minh (+07:00).
    // A 10:00 local slot without slotStartAt is 2h away in LA (enabled) but expired in UTC/ICT (disabled).
    const now = new Date('2026-12-12T16:00:00.000Z');
    const slot = makeSlot({
      id: 'slot-la-1000',
      workDate: '2026-12-12',
      slotStart: '10:00:00',
      slotEnd: '10:30:00',
    });

    const { rerender } = render(
      <TimeSlotGrid
        slots={[slot]}
        selectedServicePointId={null}
        minLeadTimeHours={2}
        now={now}
        timeZone="America/Los_Angeles"
        onSelectSlot={jest.fn()}
      />
    );
    expect(screen.getByRole('button', { name: /10:00 - 10:30/i })).toBeEnabled();

    rerender(
      <TimeSlotGrid
        slots={[slot]}
        selectedServicePointId={null}
        minLeadTimeHours={2}
        now={now}
        timeZone="Asia/Ho_Chi_Minh"
        onSelectSlot={jest.fn()}
      />
    );
    expect(screen.getByRole('button', { name: /10:00 - 10:30/i })).toBeDisabled();
  });
});
