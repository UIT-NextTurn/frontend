import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { LiveAnnouncerProvider } from '@/components/ui/live-announcer';

import { HoldCountdownBanner } from './hold-countdown-banner';
import { SlotConflictRecovery } from './slot-conflict-recovery';

describe('HoldCountdownBanner and SlotConflictRecovery', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('uses role="timer" without per-second aria-live spam, announces milestones, warns before expiry, and supports extending or releasing', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-12T08:00:00.000Z'));
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const onRelease = jest.fn();
    const onExtend = jest.fn();
    const onExpired = jest.fn();

    render(
      <LiveAnnouncerProvider>
        <HoldCountdownBanner
          holdingExpiresAt="2026-12-12 08:01:05"
          slotLabel="09:00 - 09:30"
          onRelease={onRelease}
          onExtend={onExtend}
          onExpired={onExpired}
        />
      </LiveAnnouncerProvider>
    );

    const timer = screen.getByRole('timer', { name: 'Thời gian giữ chỗ còn lại' });
    expect(timer).toHaveTextContent('01:05');
    expect(timer).not.toHaveAttribute('aria-live');
    expect(screen.getByRole('status')).toHaveTextContent('');
    expect(screen.getByRole('alert')).toHaveTextContent('');

    // Tick to 01:02 -> still above 60s milestone, zero speech spam
    act(() => {
      jest.advanceTimersByTime(3_000);
    });
    expect(timer).toHaveTextContent('01:02');
    expect(screen.getByRole('status')).toHaveTextContent('');
    expect(screen.getByRole('alert')).toHaveTextContent('');

    // Tick to 01:00 -> 60s polite milestone + visual expiry warning appears
    act(() => {
      jest.advanceTimersByTime(2_000);
    });
    expect(timer).toHaveTextContent('01:00');
    expect(screen.getByRole('status')).toHaveTextContent(/còn 60 giây/i);
    expect(screen.getByText(/Sắp hết thời gian giữ chỗ/i)).toBeInTheDocument();

    // User can extend the hold
    await user.click(screen.getByRole('button', { name: 'Gia hạn giữ chỗ' }));
    expect(onExtend).toHaveBeenCalledTimes(1);

    // Tick to 00:30 -> 30s assertive milestone
    act(() => {
      jest.advanceTimersByTime(30_000);
    });
    expect(timer).toHaveTextContent('00:30');
    expect(screen.getByRole('alert')).toHaveTextContent(/còn 30 giây/i);

    await user.click(screen.getByRole('button', { name: 'Hủy giữ chỗ' }));
    expect(onRelease).toHaveBeenCalledTimes(1);

    // Expire at 00:00
    act(() => {
      jest.advanceTimersByTime(30_000);
    });
    expect(onExpired).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alert')).toHaveTextContent(/hết hạn/i);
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

  it('offsets HoldCountdownBanner below the sticky customer header in web mode, keeps top-2 in widget mode, and syncs --nt-sticky-hold-banner-height', () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-12T08:00:00.000Z'));

    const { rerender, unmount } = render(
      <LiveAnnouncerProvider>
        <HoldCountdownBanner
          holdingExpiresAt="2026-12-12 08:05:00"
          slotLabel="09:00 - 09:30"
          presentation="web"
          onRelease={jest.fn()}
          onExpired={jest.fn()}
        />
      </LiveAnnouncerProvider>
    );

    const webBanner = screen.getByTestId('hold-countdown-banner');
    expect(webBanner.className).toContain(
      'top-[calc(var(--nt-customer-header-height,4rem)+0.5rem)]'
    );
    expect(webBanner.className).not.toContain('top-2');
    expect(document.documentElement.style.getPropertyValue('--nt-sticky-hold-banner-height')).toBe(
      '5.5rem'
    );

    rerender(
      <LiveAnnouncerProvider>
        <HoldCountdownBanner
          holdingExpiresAt="2026-12-12 08:05:00"
          slotLabel="09:00 - 09:30"
          presentation="widget"
          onRelease={jest.fn()}
          onExpired={jest.fn()}
        />
      </LiveAnnouncerProvider>
    );

    const widgetBanner = screen.getByTestId('hold-countdown-banner');
    expect(widgetBanner.className).toContain('top-2');
    expect(widgetBanner.className).not.toContain('--nt-customer-header-height');

    unmount();
    expect(document.documentElement.style.getPropertyValue('--nt-sticky-hold-banner-height')).toBe(
      ''
    );
  });
});
