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
});
