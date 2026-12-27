import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';

import type { CounterService } from './counter-snapshot.schema';
import {
  ActiveDeskStrip,
  resolveActiveDeskSpotlight,
  type ActiveDeskStripProps,
} from './active-desk-strip';
import type { CounterBoardTicket } from './counter-snapshot.schema';

const services: CounterService[] = [
  {
    id: 'svc-1',
    serviceCode: 'SVC-0001',
    serviceName: 'Khám tổng quát',
    standardDuration: 15,
    price: 150000,
    status: 'ACTIVE',
    createdAt: null,
    updatedAt: null,
  },
  {
    id: 'svc-2',
    serviceCode: 'SVC-0002',
    serviceName: 'Tư vấn',
    standardDuration: 30,
    price: 250000,
    status: 'ACTIVE',
    createdAt: null,
    updatedAt: null,
  },
];

function buildProps(overrides: Partial<ActiveDeskStripProps> = {}): ActiveDeskStripProps {
  const inputRef = overrides.callLabelInputRef ?? createRef<HTMLInputElement>();
  return {
    services,
    selectedServiceId: 'svc-1',
    onServiceChange: jest.fn(),
    callLabel: 'Quầy 02',
    onCallLabelChange: jest.fn(),
    onCallLabelBlur: jest.fn(),
    callLabelError: null,
    callLabelInputRef: inputRef,
    recentCallLabels: ['Quầy 01', 'Phòng 201'],
    onSelectRecentCallLabel: jest.fn(),
    shortcutsEnabled: true,
    onToggleShortcuts: jest.fn(),
    spotlight: null,
    countdownSeconds: 7,
    isRefreshing: false,
    onRefresh: jest.fn(),
    ...overrides,
  };
}

describe('ActiveDeskStrip', () => {
  it('renders the pinned wrapping strip with Service selector, Call Label input, recents, and countdown', () => {
    const props = buildProps();
    render(<ActiveDeskStrip {...props} />);

    const strip = screen.getByTestId('active-desk-strip');
    expect(strip.className).toContain('min-h-16');
    expect(strip.className).toContain('flex-wrap');
    expect(strip.className).not.toContain('overflow-x-auto');
    expect(strip.className).toContain('sticky');
    expect(strip.className).toContain('top-0');

    const serviceSelect = screen.getByLabelText('Dịch vụ đang phụ trách');
    expect(serviceSelect).toHaveValue('svc-1');
    expect(screen.getByRole('option', { name: 'Chọn dịch vụ' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Khám tổng quát' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Tư vấn' })).toBeInTheDocument();

    const callLabelInput = screen.getByLabelText('Quầy phục vụ');
    expect(callLabelInput).toHaveValue('Quầy 02');
    expect(callLabelInput).toHaveAttribute('maxlength', '50');
    expect(screen.getByRole('group', { name: 'Quầy phục vụ gần đây' })).toBeInTheDocument();
    const quickPickButton = screen.getByRole('button', { name: 'Quầy 01' });
    expect(quickPickButton).toBeInTheDocument();
    expect(quickPickButton.className).toContain('min-h-[44px]');
    expect(quickPickButton.className).toContain('min-w-6');
    expect(screen.getByText('Làm mới sau 7s')).toBeInTheDocument();
    expect(screen.getByTestId('refresh-countdown')).not.toHaveAttribute('aria-live');
    expect(screen.getByRole('button', { name: 'Làm mới' })).toBeEnabled();
  });

  it('emits Service selection changes including clearing the scope', async () => {
    const user = userEvent.setup();
    const props = buildProps();
    render(<ActiveDeskStrip {...props} />);

    const serviceSelect = screen.getByLabelText('Dịch vụ đang phụ trách');
    await user.selectOptions(serviceSelect, 'svc-2');
    expect(props.onServiceChange).toHaveBeenCalledWith('svc-2');

    await user.selectOptions(serviceSelect, '');
    expect(props.onServiceChange).toHaveBeenLastCalledWith(null);
  });

  it('emits Call Label edits, blur trimming, and recent quick-pick clicks', async () => {
    const user = userEvent.setup();
    const props = buildProps();
    const { rerender } = render(<ActiveDeskStrip {...props} />);

    const input = screen.getByLabelText('Quầy phục vụ');
    await user.type(input, '1');
    expect(props.onCallLabelChange).toHaveBeenCalledWith('Quầy 021');

    await user.tab();
    expect(props.onCallLabelBlur).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Phòng 201' }));
    expect(props.onSelectRecentCallLabel).toHaveBeenCalledWith('Phòng 201');

    rerender(<ActiveDeskStrip {...props} recentCallLabels={[]} />);
    expect(screen.queryByRole('group', { name: 'Quầy phục vụ gần đây' })).not.toBeInTheDocument();
  });

  it('opens the shortcut legend popover on trigger click and dismisses via Escape, outside click, and toggle', async () => {
    const user = userEvent.setup();
    render(<ActiveDeskStrip {...buildProps()} />);

    const trigger = screen.getByRole('button', { name: 'Phím tắt' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveAttribute('aria-controls');
    expect(screen.queryByTestId('shortcut-legend')).not.toBeInTheDocument();

    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const legend = screen.getByTestId('shortcut-legend');
    expect(legend).toHaveAttribute('id', trigger.getAttribute('aria-controls'));
    expect(legend).toHaveAttribute('aria-label', 'Phím tắt nhanh');
    for (const key of ['Alt+Enter', 'Alt+R', 'Alt+S', 'Alt+C', 'Alt+N']) {
      expect(within(legend).getByText(key).tagName).toBe('KBD');
    }

    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('shortcut-legend')).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    expect(screen.getByTestId('shortcut-legend')).toBeInTheDocument();
    await user.click(screen.getByTestId('refresh-countdown'));
    expect(screen.queryByTestId('shortcut-legend')).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await user.click(trigger);
    expect(screen.getByTestId('shortcut-legend')).toBeInTheDocument();
    await user.click(trigger);
    expect(screen.queryByTestId('shortcut-legend')).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('exposes non-modal disclosure semantics without role="dialog", closes on Tab focusout, and clamps to 320px viewport', async () => {
    const user = userEvent.setup();
    render(
      <div>
        <ActiveDeskStrip {...buildProps()} />
        <button type="button">Thẻ Kanban tiếp theo</button>
      </div>
    );

    const trigger = screen.getByRole('button', { name: 'Phím tắt' });
    expect(trigger).not.toHaveAttribute('aria-haspopup');

    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const legend = screen.getByTestId('shortcut-legend');
    expect(legend).not.toHaveAttribute('role', 'dialog');
    expect(legend.className).toContain('max-w-[calc(100vw-2rem)]');
    expect(legend.className).toContain('inset-x-4');

    // Tabbing away from the disclosure container dismisses the panel so focused controls stay visible
    await user.tab();
    expect(screen.queryByTestId('shortcut-legend')).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('shifts the shortcut legend back inside viewport bounds when bounding rect overflows left or right', async () => {
    const user = userEvent.setup();
    const originalInnerWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 320 });

    const rectSpy = jest
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        if (this.dataset.testid === 'shortcut-legend') {
          return {
            x: -20,
            y: 48,
            left: -20,
            top: 48,
            right: 236,
            bottom: 200,
            width: 256,
            height: 152,
            toJSON: () => ({}),
          };
        }
        return {
          x: 0,
          y: 0,
          left: 0,
          top: 0,
          right: 0,
          bottom: 0,
          width: 0,
          height: 0,
          toJSON: () => ({}),
        };
      });

    try {
      render(<ActiveDeskStrip {...buildProps()} />);
      await user.click(screen.getByRole('button', { name: 'Phím tắt' }));
      expect(screen.getByTestId('shortcut-legend')).toHaveStyle({ transform: 'translateX(36px)' });
    } finally {
      rectSpy.mockRestore();
      Object.defineProperty(window, 'innerWidth', {
        configurable: true,
        value: originalInnerWidth,
      });
    }
  });

  it('renders an accessible aria-pressed toggle for workstation shortcuts', async () => {
    const user = userEvent.setup();
    const onToggleShortcuts = jest.fn();
    const { rerender } = render(
      <ActiveDeskStrip {...buildProps({ shortcutsEnabled: true, onToggleShortcuts })} />
    );

    const toggle = screen.getByRole('button', { name: 'Dùng phím tắt' });
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await user.click(toggle);
    expect(onToggleShortcuts).toHaveBeenCalledTimes(1);

    rerender(<ActiveDeskStrip {...buildProps({ shortcutsEnabled: false, onToggleShortcuts })} />);
    expect(screen.getByRole('button', { name: 'Dùng phím tắt' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );

    await user.click(screen.getByRole('button', { name: 'Phím tắt' }));
    expect(
      within(screen.getByTestId('shortcut-legend')).getByText(
        'Phím tắt đang tắt trên máy trạm này.'
      )
    ).toBeInTheDocument();
  });

  it('shows the CALLING spotlight card with the snapshotted Call Label', () => {
    render(
      <ActiveDeskStrip
        {...buildProps({
          spotlight: {
            status: 'CALLING',
            ticketCode: 'B-001',
            counterLabel: 'Phòng 201',
            providerName: null,
          },
        })}
      />
    );

    const spotlight = screen.getByTestId('active-ticket-spotlight');
    expect(spotlight).toHaveAttribute('data-spotlight-status', 'CALLING');
    expect(within(spotlight).getByText('Đang gọi')).toBeInTheDocument();
    expect(within(spotlight).getByText('B-001')).toBeInTheDocument();
    expect(within(spotlight).getByText('Quầy phục vụ: Phòng 201')).toBeInTheDocument();
  });

  it('shows the SERVING spotlight card with the internal Service Point name', () => {
    render(
      <ActiveDeskStrip
        {...buildProps({
          spotlight: {
            status: 'SERVING',
            ticketCode: 'C-001',
            counterLabel: 'Quầy 02',
            providerName: '  Bác sĩ Lan  ',
          },
        })}
      />
    );

    const spotlight = screen.getByTestId('active-ticket-spotlight');
    expect(spotlight).toHaveAttribute('data-spotlight-status', 'SERVING');
    expect(spotlight.className).toContain('min-h-10');
    expect(within(spotlight).getByText('Đang phục vụ')).toBeInTheDocument();
    expect(within(spotlight).getByText('C-001')).toBeInTheDocument();
    expect(within(spotlight).getByText('Điểm phục vụ: Bác sĩ Lan')).toBeInTheDocument();
    expect(within(spotlight).queryByText(/Quầy phục vụ:/)).not.toBeInTheDocument();
  });

  it('omits optional spotlight metadata and hides the spotlight when no ticket is active', () => {
    const { rerender } = render(
      <ActiveDeskStrip
        {...buildProps({
          spotlight: {
            status: 'CALLING',
            ticketCode: 'B-002',
            counterLabel: '   ',
            providerName: null,
          },
        })}
      />
    );
    const spotlight = screen.getByTestId('active-ticket-spotlight');
    expect(within(spotlight).queryByText(/Quầy phục vụ:/)).not.toBeInTheDocument();
    expect(within(spotlight).queryByText(/Điểm phục vụ:/)).not.toBeInTheDocument();

    rerender(<ActiveDeskStrip {...buildProps({ spotlight: null })} />);
    expect(screen.queryByTestId('active-ticket-spotlight')).not.toBeInTheDocument();
  });

  it('resolves the spotlight from the active CALLING ticket, then the first SERVING ticket', () => {
    const makeTicket = (overrides: Partial<CounterBoardTicket> = {}): CounterBoardTicket => ({
      id: 't-1',
      ticketCode: 'A-001',
      sequenceNumber: 1,
      serviceId: 'svc-1',
      serviceCode: 'SVC-0001',
      serviceName: 'Khám tổng quát',
      customerType: 'WALK_IN',
      customerName: null,
      customerPhone: null,
      status: 'CALLING',
      priorityScore: 0,
      waitingMinutes: 0,
      recallCount: 0,
      version: 1,
      autoCompleted: false,
      actualDuration: null,
      counterStaffId: 'cs-1',
      counterStaffName: 'Lê Minh',
      counterLabel: 'Quầy 02',
      providerId: null,
      providerName: null,
      issuedAt: null,
      calledAt: null,
      servedAt: null,
      completedAt: null,
      callEligible: null,
      callIneligibilityReason: null,
      ...overrides,
    });
    const calling = makeTicket({ id: 't-call', ticketCode: 'B-001', counterLabel: 'Quầy 02' });
    const serving = makeTicket({
      id: 't-serve',
      ticketCode: 'C-001',
      status: 'SERVING',
      providerName: 'Bác sĩ Lan',
    });

    expect(resolveActiveDeskSpotlight([calling], [serving], null)).toEqual({
      status: 'CALLING',
      ticketCode: 'B-001',
      counterLabel: 'Quầy 02',
      providerName: null,
    });
    expect(resolveActiveDeskSpotlight([], [serving], null)).toEqual({
      status: 'SERVING',
      ticketCode: 'C-001',
      counterLabel: 'Quầy 02',
      providerName: 'Bác sĩ Lan',
    });
    expect(resolveActiveDeskSpotlight([], [], null)).toBeNull();
    expect(
      resolveActiveDeskSpotlight(
        [calling, makeTicket({ id: 't-call-2', ticketCode: 'B-002', counterStaffId: 'cs-2' })],
        [],
        null
      )
    ).toBeNull();
  });

  it('shows the Call Label validation message and marks the input invalid', () => {
    render(
      <ActiveDeskStrip
        {...buildProps({
          callLabel: '',
          callLabelError: 'Nhập quầy phục vụ trước khi gọi số',
        })}
      />
    );

    const input = screen.getByLabelText('Quầy phục vụ');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', 'counter-call-label-error');
    expect(screen.getByRole('alert')).toHaveTextContent('Nhập quầy phục vụ trước khi gọi số');
  });

  it('triggers manual refresh and disables the control while refreshing', async () => {
    const user = userEvent.setup();
    const props = buildProps();
    const { rerender } = render(<ActiveDeskStrip {...props} />);

    await user.click(screen.getByRole('button', { name: 'Làm mới' }));
    expect(props.onRefresh).toHaveBeenCalledTimes(1);

    rerender(<ActiveDeskStrip {...props} isRefreshing />);
    const button = screen.getByRole('button', { name: 'Làm mới' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');

    rerender(<ActiveDeskStrip {...props} countdownSeconds={10} />);
    expect(screen.getByText('Làm mới sau 10s')).toBeInTheDocument();
  });

  it('syncs --nt-counter-desk-strip-height when the sticky strip wraps and cleans up on unmount', () => {
    const originalResizeObserver = global.ResizeObserver;
    let observerCallback: ResizeObserverCallback | null = null;
    const disconnect = jest.fn();

    global.ResizeObserver = jest.fn().mockImplementation((callback: ResizeObserverCallback) => {
      observerCallback = callback;
      return { observe: jest.fn(), disconnect, unobserve: jest.fn() };
    }) as unknown as typeof ResizeObserver;

    const rectSpy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 1024,
      height: 64,
      top: 0,
      left: 0,
      bottom: 64,
      right: 1024,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    try {
      const { unmount } = render(<ActiveDeskStrip {...buildProps()} />);

      expect(
        document.documentElement.style.getPropertyValue('--nt-counter-desk-strip-height')
      ).toBe('64px');

      act(() => {
        observerCallback?.(
          [
            {
              borderBoxSize: [{ blockSize: 118, inlineSize: 768 }],
              contentRect: { height: 118 },
            } as unknown as ResizeObserverEntry,
          ],
          {} as ResizeObserver
        );
      });

      expect(
        document.documentElement.style.getPropertyValue('--nt-counter-desk-strip-height')
      ).toBe('118px');

      unmount();
      expect(disconnect).toHaveBeenCalledTimes(1);
      expect(
        document.documentElement.style.getPropertyValue('--nt-counter-desk-strip-height')
      ).toBe('');
    } finally {
      rectSpy.mockRestore();
      global.ResizeObserver = originalResizeObserver;
      document.documentElement.style.removeProperty('--nt-counter-desk-strip-height');
    }
  });

  it('updates the refresh countdown via subscribeCountdown without requiring parent rerenders', () => {
    let value = 10;
    const listeners = new Set<() => void>();
    const subscribeCountdown = (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    };
    const getCountdownSeconds = () => value;

    const props = buildProps({
      countdownSeconds: undefined,
      subscribeCountdown,
      getCountdownSeconds,
    });
    render(<ActiveDeskStrip {...props} />);
    expect(screen.getByTestId('refresh-countdown')).toHaveTextContent('Làm mới sau 10s');

    act(() => {
      value = 8;
      listeners.forEach((listener) => listener());
    });
    expect(screen.getByTestId('refresh-countdown')).toHaveTextContent('Làm mới sau 8s');
  });
});
