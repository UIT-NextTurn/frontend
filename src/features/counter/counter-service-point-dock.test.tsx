import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { CounterReservationEvaluation } from './counter-appointment-reservation';
import {
  CounterServicePointDock,
  type CounterServicePointDockProps,
} from './counter-service-point-dock';
import type { CounterServicePointLoad } from './counter-snapshot.schema';

function makeServicePoint(
  overrides: Partial<CounterServicePointLoad> = {}
): CounterServicePointLoad {
  return {
    staffId: 'sp-lan',
    staffCode: 'SP-01',
    fullName: 'Bác sĩ Lan',
    busyServingCount: 0,
    servedCountToday: 3,
    available: true,
    ...overrides,
  };
}

const evaluation: CounterReservationEvaluation = {
  todayWorkDate: '2026-12-20',
  reservationsByProviderId: {
    'sp-reserved': {
      appointmentId: 'apt-1',
      providerId: 'sp-reserved',
      slotStartMs: Date.UTC(2026, 11, 20, 10, 0, 0),
      slotStartLabel: '10:00',
      windowStartMs: Date.UTC(2026, 11, 20, 9, 44, 0),
      windowEndMs: Date.UTC(2026, 11, 20, 10, 10, 0),
    },
  },
  commitmentsByProviderId: {
    'sp-committed': {
      ticketId: 't-call',
      providerId: 'sp-committed',
      status: 'CALLING',
    },
  },
};

function buildProps(
  overrides: Partial<CounterServicePointDockProps> = {}
): CounterServicePointDockProps {
  return {
    servicePoints: [
      makeServicePoint(),
      makeServicePoint({
        staffId: 'sp-unavailable',
        fullName: 'Bác sĩ Bình',
        available: false,
        busyServingCount: 1,
        servedCountToday: 2,
      }),
      makeServicePoint({ staffId: 'sp-reserved', fullName: 'Bác sĩ Dũng' }),
      makeServicePoint({ staffId: 'sp-committed', fullName: 'Bác sĩ Em' }),
    ],
    evaluation,
    selectedProviderId: null,
    isOverrideLocked: false,
    onSelectProvider: jest.fn(),
    ...overrides,
  };
}

describe('CounterServicePointDock', () => {
  it('lists service points with availability, workload counts, reservation, and commitment labels', () => {
    render(<CounterServicePointDock {...buildProps()} />);

    expect(
      screen.getByRole('complementary', { name: 'Điểm phục vụ khả dụng' })
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Điểm phục vụ khả dụng' })).toBeInTheDocument();
    const collapseButton = screen.getByRole('button', { name: 'Thu gọn Điểm phục vụ khả dụng' });
    expect(collapseButton.className).toContain('min-h-[44px]');
    expect(collapseButton.className).toContain('min-w-6');
    expect(screen.getByTestId('service-point-dock').className).toContain('w-[260px]');
    const dockHeader = screen.getByTestId('service-point-dock').firstElementChild as HTMLElement;
    expect(dockHeader.className).toContain('min-h-[60px]');
    expect(dockHeader.className).toContain('items-center');
    expect(dockHeader.className).toContain('border-b');

    const available = screen.getByTestId('service-point-sp-lan');
    expect(within(available).getByText('Bác sĩ Lan')).toBeInTheDocument();
    expect(within(available).getByText('Khả dụng')).toBeInTheDocument();
    expect(within(available).getByText('Đang phục vụ: 0')).toBeInTheDocument();
    expect(within(available).getByText('Đã phục vụ hôm nay: 3')).toBeInTheDocument();
    expect(available).toBeEnabled();

    const unavailable = screen.getByTestId('service-point-sp-unavailable');
    expect(within(unavailable).getByText('Không khả dụng')).toBeInTheDocument();
    expect(within(unavailable).getByText('Đang phục vụ: 1')).toBeInTheDocument();
    expect(within(unavailable).getByText('Đã phục vụ hôm nay: 2')).toBeInTheDocument();
    expect(unavailable).toBeDisabled();

    const reserved = screen.getByTestId('service-point-sp-reserved');
    expect(within(reserved).getByText('Sắp có lịch hẹn 10:00')).toBeInTheDocument();
    expect(within(reserved).getByText('Không khả dụng')).toBeInTheDocument();
    expect(reserved).toBeDisabled();

    const committed = screen.getByTestId('service-point-sp-committed');
    expect(within(committed).getByText('Đang giữ chỗ cho lịch hẹn')).toBeInTheDocument();
    expect(within(committed).getByText('Không khả dụng')).toBeInTheDocument();
    expect(committed).toBeDisabled();
  });

  it('keeps a Service Point committed to a WAITING appointed ticket disabled and unselectable', async () => {
    const user = userEvent.setup();
    const onSelectProvider = jest.fn();
    const waitingEvaluation: CounterReservationEvaluation = {
      todayWorkDate: '2026-12-20',
      reservationsByProviderId: {},
      commitmentsByProviderId: {
        'sp-lan': { ticketId: 't-wait', providerId: 'sp-lan', status: 'WAITING' },
      },
    };
    render(
      <CounterServicePointDock
        {...buildProps({
          servicePoints: [makeServicePoint()],
          evaluation: waitingEvaluation,
          onSelectProvider,
        })}
      />
    );

    const item = screen.getByTestId('service-point-sp-lan');
    expect(item).toHaveAttribute('data-state', 'committed');
    expect(item).toHaveAttribute('data-selected', 'false');
    expect(item).toBeDisabled();
    expect(within(item).getByText('Không khả dụng')).toBeInTheDocument();
    expect(within(item).getByText('Đang giữ chỗ cho lịch hẹn')).toBeInTheDocument();

    await user.click(item);
    expect(onSelectProvider).not.toHaveBeenCalled();
  });

  it('defaults to automatic balancing and selects or clears an explicit Service Point', async () => {
    const user = userEvent.setup();
    const onSelectProvider = jest.fn();
    const { rerender } = render(<CounterServicePointDock {...buildProps({ onSelectProvider })} />);

    const autoButton = screen.getByTestId('service-point-auto');
    expect(autoButton).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('service-point-sp-lan')).toHaveAttribute('aria-pressed', 'false');

    await user.click(screen.getByTestId('service-point-sp-lan'));
    expect(onSelectProvider).toHaveBeenCalledWith('sp-lan');

    await user.click(autoButton);
    expect(onSelectProvider).toHaveBeenCalledWith(null);

    await user.click(screen.getByTestId('service-point-sp-unavailable'));
    await user.click(screen.getByTestId('service-point-sp-reserved'));
    expect(onSelectProvider).toHaveBeenCalledTimes(2);

    rerender(
      <CounterServicePointDock
        {...buildProps({ onSelectProvider, selectedProviderId: 'sp-lan' })}
      />
    );
    expect(screen.getByTestId('service-point-auto')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('service-point-sp-lan')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Đang chọn')).toBeInTheDocument();
  });

  it('keeps an explicit selection visible while locked by a reservation and shows the helper', () => {
    render(<CounterServicePointDock {...buildProps({ selectedProviderId: 'sp-reserved' })} />);

    const reserved = screen.getByTestId('service-point-sp-reserved');
    expect(reserved).toHaveAttribute('data-selected', 'true');
    expect(reserved).toBeDisabled();
    expect(screen.getByTestId('dock-selection-helper')).toHaveTextContent(
      'Điểm phục vụ sắp có lịch hẹn 10:00 - chọn người khác hoặc Tự động cân bằng'
    );
  });

  it('shows the unavailability helper when the selected Service Point is missing', () => {
    render(<CounterServicePointDock {...buildProps({ selectedProviderId: 'sp-missing' })} />);

    expect(screen.getByTestId('dock-selection-helper')).toHaveTextContent(
      'Điểm phục vụ đang chọn hiện không khả dụng - chọn Điểm phục vụ khác hoặc Tự động cân bằng.'
    );
  });

  it('locks the auto and service point selection controls for an appointed ticket', () => {
    render(
      <CounterServicePointDock
        {...buildProps({
          selectedProviderId: 'sp-reserved',
          isOverrideLocked: true,
        })}
      />
    );

    expect(screen.getByTestId('dock-override-lock-message')).toHaveTextContent(
      'Phiếu đặt hẹn khóa chọn Điểm phục vụ.'
    );
    expect(screen.getByTestId('service-point-auto')).toBeDisabled();
    expect(screen.getByTestId('service-point-sp-lan')).toBeDisabled();
    expect(screen.queryByTestId('dock-selection-helper')).not.toBeInTheDocument();
  });

  it('shows an empty state when a Service has no service points', () => {
    render(<CounterServicePointDock {...buildProps({ servicePoints: [] })} />);

    expect(screen.getByText('Chưa có Điểm phục vụ khả dụng.')).toBeInTheDocument();
  });

  it('collapses and expands the dock', async () => {
    const user = userEvent.setup();
    render(<CounterServicePointDock {...buildProps()} />);

    await user.click(screen.getByRole('button', { name: 'Thu gọn Điểm phục vụ khả dụng' }));
    expect(screen.getByRole('button', { name: 'Mở Điểm phục vụ khả dụng' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(
      screen.queryByRole('heading', { name: 'Điểm phục vụ khả dụng' })
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Mở Điểm phục vụ khả dụng' }));
    expect(screen.getByRole('heading', { name: 'Điểm phục vụ khả dụng' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thu gọn Điểm phục vụ khả dụng' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
  });

  it('can start collapsed', async () => {
    const user = userEvent.setup();
    render(<CounterServicePointDock {...buildProps({ initialCollapsed: true })} />);

    expect(
      screen.getByRole('complementary', { name: 'Điểm phục vụ khả dụng' })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mở Điểm phục vụ khả dụng' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Mở Điểm phục vụ khả dụng' }));
    expect(screen.getByRole('heading', { name: 'Điểm phục vụ khả dụng' })).toBeInTheDocument();
  });

  it('retains keyboard focus on the exact same toggle button and preserves the <aside> landmark across collapse and expand cycles', async () => {
    const user = userEvent.setup();
    render(<CounterServicePointDock {...buildProps()} />);

    const dock = screen.getByTestId('service-point-dock');
    expect(dock.tagName).toBe('ASIDE');

    const toggleButton = screen.getByRole('button', { name: 'Thu gọn Điểm phục vụ khả dụng' });
    toggleButton.focus();
    expect(toggleButton).toHaveFocus();

    // Collapse via Enter
    await user.keyboard('{Enter}');
    expect(screen.getByTestId('service-point-dock')).toBe(dock);
    expect(
      screen.getByRole('complementary', { name: 'Điểm phục vụ khả dụng' })
    ).toBeInTheDocument();
    expect(toggleButton).toHaveAttribute('aria-expanded', 'false');
    expect(toggleButton).toHaveAccessibleName('Mở Điểm phục vụ khả dụng');
    expect(document.activeElement).toBe(toggleButton);

    // Expand via Space
    await user.keyboard(' ');
    expect(screen.getByTestId('service-point-dock')).toBe(dock);
    expect(toggleButton).toHaveAttribute('aria-expanded', 'true');
    expect(toggleButton).toHaveAccessibleName('Thu gọn Điểm phục vụ khả dụng');
    expect(document.activeElement).toBe(toggleButton);
  });
});
