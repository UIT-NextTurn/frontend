import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { HoldCountdownBanner } from './hold-countdown-banner';
import { SlotConflictRecovery } from './slot-conflict-recovery';

describe('HoldCountdownBanner and SlotConflictRecovery', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('parses UTC holdingExpiresAt, counts down every second, releases on Hủy giữ chỗ, and fires onExpired at 0', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-12T08:00:00.000Z'));
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const onRelease = jest.fn();
    const onExpired = jest.fn();

    render(
      <HoldCountdownBanner
        holdingExpiresAt="2026-12-12 08:01:05"
        slotLabel="09:00 - 09:30"
        onRelease={onRelease}
        onExpired={onExpired}
      />
    );

    expect(screen.getByRole('status')).toHaveTextContent(/Giữ chỗ còn 01:05/i);

    act(() => {
      jest.advanceTimersByTime(5_000);
    });
    expect(screen.getByRole('status')).toHaveTextContent(/Giữ chỗ còn 01:00/i);

    await user.click(screen.getByRole('button', { name: 'Hủy giữ chỗ' }));
    expect(onRelease).toHaveBeenCalledTimes(1);

    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(onExpired).toHaveBeenCalledTimes(1);
  });

  it('renders plain Vietnamese conflict copy and one-tap nearest alternative buttons', async () => {
    const user = userEvent.setup();
    const onSelectAlternative = jest.fn();

    render(
      <SlotConflictRecovery
        message="Khung giờ này vừa được giữ chỗ bởi khách khác. Chọn khung giờ liền kề bên dưới."
        alternatives={[
          {
            id: 'alt-1',
            serviceId: 'svc-1',
            serviceName: 'Khám tổng quát',
            workDate: '2026-12-12',
            slotStart: '10:30:00',
            slotEnd: '11:00:00',
            capacityPerSlot: 2,
            bookedCount: 0,
            availableCount: 1,
            status: 'AVAILABLE',
          },
        ]}
        onSelectAlternative={onSelectAlternative}
      />
    );

    expect(screen.getByRole('alert')).toHaveTextContent('giữ chỗ bởi khách khác');
    const altBtn = screen.getByRole('button', { name: /10:30 - 11:00/i });
    await user.click(altBtn);
    expect(onSelectAlternative).toHaveBeenCalledWith(expect.objectContaining({ id: 'alt-1' }));
  });
});
