import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { LiveAnnouncerProvider } from '@/components/ui/live-announcer';
import type { ProjectedPublicTicket } from '@/lib/bff/public-projections';
import { TICKET_LEDGER_STORAGE_KEY } from '@/lib/ledger/ticket-ledger';
import { createMockEventSourceHarness } from '@test-support/mock-event-source';

import { CALLING_PULSE_DURATION_MS, PerforatedTicketView } from './perforated-ticket-view';

function makeTicket(overrides: Partial<ProjectedPublicTicket> = {}): ProjectedPublicTicket {
  return {
    ticketCode: 'A-042',
    sequenceNumber: 42,
    workDate: '2026-12-17',
    serviceId: 'svc-1',
    serviceCode: 'SVC-01',
    serviceName: 'Khám tổng quát',
    serviceStandardDuration: 15,
    appointmentCode: null,
    receptionPointId: 'rp-1',
    receptionPointName: 'Quầy tiếp đón chính',
    counterLabel: null,
    recallCount: 0,
    version: 1,
    autoCompleted: false,
    actualDuration: null,
    customerType: 'WALK_IN',
    status: 'WAITING',
    currentServingNumber: 'A-039',
    queuePosition: 3,
    peopleAheadCount: 2,
    estimatedWaitMinutes: 30,
    approachingTurnAlert: true,
    feedbackToken: null,
    feedbackExpiresAt: null,
    issuedAt: '2026-12-17T08:00:00',
    calledAt: null,
    servedAt: null,
    completedAt: null,
    ...overrides,
  };
}

interface RecordedNotification {
  title: string;
  options: NotificationOptions | undefined;
}

const originalNotificationDescriptor = Object.getOwnPropertyDescriptor(window, 'Notification');

function restoreNotification(): void {
  if (originalNotificationDescriptor) {
    Object.defineProperty(window, 'Notification', originalNotificationDescriptor);
    return;
  }

  Object.defineProperty(window, 'Notification', {
    value: undefined,
    configurable: true,
    writable: true,
  });
}

function installMockNotification(initialPermission: NotificationPermission) {
  const instances: RecordedNotification[] = [];

  class MockNotification {
    static permission: NotificationPermission = initialPermission;
    static requestPermission = jest.fn(async () => MockNotification.permission);

    constructor(title: string, options?: NotificationOptions) {
      instances.push({ title, options });
    }
  }

  Object.defineProperty(window, 'Notification', {
    value: MockNotification,
    configurable: true,
    writable: true,
  });

  return { MockNotification, instances };
}

describe('PerforatedTicketView', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    restoreNotification();
  });

  it('renders perforated card metrics, approaching alert, and hydrates transient feedbackToken via REST snapshot on live COMPLETED SSE', async () => {
    const harness = createMockEventSourceHarness();
    const fetchSnapshot = jest.fn(async () => ({
      ticketCode: 'A-042',
      status: 'COMPLETED' as const,
      currentServingNumber: 'A-042',
      queuePosition: 0,
      peopleAheadCount: 0,
      estimatedWaitMinutes: 0,
      approachingTurnAlert: false,
      counterLabel: 'Phòng 201',
      alertMessage: null,
      highPriorityCall: null,
      vibrateAlert: null,
      feedbackToken: 'fb-one-time-999',
      feedbackExpiresAt: '2026-12-18T08:00:00Z',
      timestamp: null,
    }));

    render(
      <PerforatedTicketView
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        initialTicket={makeTicket()}
        eventSourceFactory={harness.factory}
        fetchSnapshot={fetchSnapshot}
      />
    );

    expect(screen.getByText('A-042')).toBeInTheDocument();
    expect(screen.getByText('Khám tổng quát')).toBeInTheDocument();
    expect(screen.getByText('Vãng lai')).toBeInTheDocument();
    expect(screen.getByText('30 phút')).toBeInTheDocument();
    expect(screen.getByText('A-039')).toBeInTheDocument();
    expect(screen.getByText(/Sắp đến lượt của bạn/)).toBeInTheDocument();

    const source = harness.sources[0];
    expect(source).toBeDefined();

    // Live CALLING update
    act(() => {
      source?.emitOpen();
      source?.emitEvent(
        'TICKET_CALLED',
        JSON.stringify({
          ticketCode: 'A-042',
          status: 'CALLING',
          counterLabel: 'Phòng 201',
          peopleAheadCount: 0,
          estimatedWaitMinutes: 0,
          currentServingNumber: 'A-042',
          approachingTurnAlert: false,
        }),
        'boot-1:2'
      );
    });

    expect(screen.getByText(/Quầy phục vụ: Phòng 201/)).toBeInTheDocument();

    // Live COMPLETED SSE frame omits feedbackToken; final REST snapshot hydrates it cleanly
    await act(async () => {
      source?.emitEvent(
        'TICKET_COMPLETED',
        JSON.stringify({
          ticketCode: 'A-042',
          status: 'COMPLETED',
          counterLabel: 'Phòng 201',
          peopleAheadCount: 0,
          estimatedWaitMinutes: 0,
          currentServingNumber: 'A-042',
        }),
        'boot-1:3'
      );
    });

    expect(source?.closed).toBe(true);
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);
    expect(fetchSnapshot).toHaveBeenCalledWith({
      tenantCode: 'clinic-sai-gon',
      ticketCode: 'A-042',
    });

    const feedbackLink = await screen.findByRole('link', { name: /Đánh giá trải nghiệm/ });
    expect(feedbackLink).toHaveAttribute('href', '/clinic-sai-gon/feedback/fb-one-time-999');
    expect(feedbackLink).toHaveAttribute('rel', 'noreferrer');

    // Prominent primary button-styled link with >= 44px (min-h-12 = 48px) touch target
    expect(feedbackLink).toHaveTextContent(/Đánh giá trải nghiệm/);
    expect(feedbackLink.className).toContain('min-h-12');
    expect(feedbackLink.className).toContain('w-full');
    expect(feedbackLink.className).toContain('justify-center');
    expect(feedbackLink.className).toContain('bg-nt-tenant-brand');
    expect(feedbackLink.className).toContain('text-nt-tenant-brand-contrast');
    expect(feedbackLink.className).toContain('font-semibold');

    // Verify feedbackToken is NEVER persisted in localStorage or sessionStorage
    expect(window.localStorage.getItem(TICKET_LEDGER_STORAGE_KEY)).not.toContain('fb-one-time-999');
    expect(window.sessionStorage.length).toBe(0);
  });

  it('keeps showing the completed status banner if the final REST snapshot fails after TICKET_COMPLETED', async () => {
    const harness = createMockEventSourceHarness();
    const fetchSnapshot = jest.fn(async () => {
      throw new Error('network error');
    });

    render(
      <PerforatedTicketView
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        initialTicket={makeTicket({ status: 'SERVING', counterLabel: 'Phòng 201' })}
        eventSourceFactory={harness.factory}
        fetchSnapshot={fetchSnapshot}
      />
    );

    const source = harness.sources[0];
    await act(async () => {
      source?.emitOpen();
      source?.emitEvent(
        'TICKET_COMPLETED',
        JSON.stringify({
          ticketCode: 'A-042',
          status: 'COMPLETED',
          counterLabel: 'Phòng 201',
          peopleAheadCount: 0,
          estimatedWaitMinutes: 0,
          currentServingNumber: 'A-042',
        }),
        'boot-1:4'
      );
    });

    expect(source?.closed).toBe(true);
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-ticket-status-banner="COMPLETED"]')).toBeInTheDocument();
    expect(
      screen.getByText('Lượt phục vụ của bạn đã hoàn thành. Cảm ơn bạn đã sử dụng dịch vụ.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Đánh giá trải nghiệm/ })).not.toBeInTheDocument();
  });

  it('closes the stream without fetching a snapshot when TICKET_NO_SHOW arrives', () => {
    const harness = createMockEventSourceHarness();
    const fetchSnapshot = jest.fn();

    render(
      <PerforatedTicketView
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        initialTicket={makeTicket({ status: 'CALLING', counterLabel: 'Phòng 201' })}
        eventSourceFactory={harness.factory}
        fetchSnapshot={fetchSnapshot}
      />
    );

    const source = harness.sources[0];
    act(() => {
      source?.emitOpen();
      source?.emitEvent(
        'TICKET_NO_SHOW',
        JSON.stringify({
          ticketCode: 'A-042',
          status: 'NO_SHOW',
          counterLabel: 'Phòng 201',
          peopleAheadCount: 0,
          estimatedWaitMinutes: 0,
          currentServingNumber: 'A-043',
        }),
        'boot-1:5'
      );
    });

    expect(source?.closed).toBe(true);
    expect(fetchSnapshot).not.toHaveBeenCalled();
    expect(document.querySelector('[data-ticket-status-banner="NO_SHOW"]')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Đánh giá trải nghiệm/ })).not.toBeInTheDocument();
  });

  it('renders the COMPLETED feedback CTA as a prominent accessible link for an initial completed ticket', () => {
    render(
      <PerforatedTicketView
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        initialTicket={makeTicket({
          status: 'COMPLETED',
          currentServingNumber: 'A-042',
          peopleAheadCount: 0,
          estimatedWaitMinutes: 0,
          approachingTurnAlert: false,
          feedbackToken: 'fb-direct-123',
        })}
      />
    );

    const feedbackLink = screen.getByRole('link', { name: /Đánh giá trải nghiệm/ });
    expect(feedbackLink).toHaveAttribute('href', '/clinic-sai-gon/feedback/fb-direct-123');
    expect(feedbackLink).toHaveTextContent('Đánh giá trải nghiệm');
    expect(feedbackLink.className).toContain('min-h-12');
    expect(feedbackLink.className).toContain('bg-nt-tenant-brand');
    expect(feedbackLink.className).toContain('text-nt-tenant-brand-contrast');
    expect(window.localStorage.getItem(TICKET_LEDGER_STORAGE_KEY)).not.toContain('fb-direct-123');
    expect(window.sessionStorage.length).toBe(0);
  });

  it.each([null, '', '   '])(
    'hides the COMPLETED feedback CTA when feedbackToken is %j',
    (feedbackToken) => {
      render(
        <PerforatedTicketView
          tenantSlug="clinic-sai-gon"
          tenantName="Phòng khám Sài Gòn"
          initialTicket={makeTicket({
            status: 'COMPLETED',
            currentServingNumber: 'A-042',
            peopleAheadCount: 0,
            estimatedWaitMinutes: 0,
            approachingTurnAlert: false,
            feedbackToken,
          })}
        />
      );

      expect(screen.queryByRole('link', { name: /Đánh giá trải nghiệm/ })).not.toBeInTheDocument();
    }
  );

  it('shows the Turn Alert toggle while active and requests permission only after an explicit click', async () => {
    const { MockNotification, instances } = installMockNotification('default');
    const harness = createMockEventSourceHarness();
    const user = userEvent.setup();

    render(
      <PerforatedTicketView
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        initialTicket={makeTicket({ approachingTurnAlert: false })}
        eventSourceFactory={harness.factory}
      />
    );

    const toggle = screen.getByRole('button', { name: 'Thông báo đến lượt' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(toggle.className).toContain('min-h-11');
    expect(toggle.className).toContain('min-w-11');
    expect(screen.getByText(/Bật để nhận thông báo trên trình duyệt/)).toBeInTheDocument();
    expect(MockNotification.requestPermission).not.toHaveBeenCalled();
    expect(instances).toHaveLength(0);

    MockNotification.permission = 'granted';
    MockNotification.requestPermission.mockResolvedValueOnce('granted');

    await user.click(toggle);

    expect(MockNotification.requestPermission).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText('Thông báo đến lượt đang bật trên trình duyệt này.')
    ).toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-pressed', 'true');

    const source = harness.sources[0];
    act(() => {
      source?.emitOpen();
      source?.emitEvent(
        'queue-progress',
        JSON.stringify({
          ticketCode: 'A-042',
          status: 'WAITING',
          approachingTurnAlert: true,
          counterLabel: null,
          peopleAheadCount: 1,
          estimatedWaitMinutes: 15,
          currentServingNumber: 'A-041',
        }),
        'boot-1:1'
      );
    });

    expect(instances).toHaveLength(1);
    expect(instances[0]?.title).toBe('Sắp đến lượt của bạn');
  });

  it('fires approaching and CALLING Turn Alerts once when granted, persists across reloads, and unsubscribes on click', async () => {
    const { MockNotification, instances } = installMockNotification('granted');
    const harness = createMockEventSourceHarness();
    const user = userEvent.setup();

    const { unmount } = render(
      <PerforatedTicketView
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        initialTicket={makeTicket({ approachingTurnAlert: false })}
        eventSourceFactory={harness.factory}
      />
    );

    const toggle = screen.getByRole('button', { name: 'Thông báo đến lượt' });
    expect(MockNotification.requestPermission).not.toHaveBeenCalled();
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByText('Thông báo đến lượt đang bật trên trình duyệt này.')
    ).toBeInTheDocument();

    const source = harness.sources[0];
    const approachingPayload = JSON.stringify({
      ticketCode: 'A-042',
      status: 'WAITING',
      approachingTurnAlert: true,
      counterLabel: null,
      peopleAheadCount: 1,
      estimatedWaitMinutes: 15,
      currentServingNumber: 'A-041',
    });
    const callingPayload = JSON.stringify({
      ticketCode: 'A-042',
      status: 'CALLING',
      approachingTurnAlert: false,
      counterLabel: 'Phòng 201',
      peopleAheadCount: 0,
      estimatedWaitMinutes: 0,
      currentServingNumber: 'A-042',
    });

    act(() => {
      source?.emitOpen();
      source?.emitEvent('queue-progress', approachingPayload, 'boot-1:1');
    });
    expect(instances).toHaveLength(1);

    // Reconnect and redeliver the same approaching frame: no duplicate alert.
    act(() => {
      source?.emitError(0);
      source?.emitOpen();
      source?.emitEvent('queue-progress', approachingPayload, 'boot-1:2');
    });
    expect(instances).toHaveLength(1);

    // Clicking while enabled unsubscribes even though permission stays granted.
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(window.localStorage.getItem('nt.turn-alerts.v1')).toBe('disabled');

    // Remounting preserves the unsubscribed state.
    unmount();
    const remountHarness = createMockEventSourceHarness();
    render(
      <PerforatedTicketView
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        initialTicket={makeTicket({ approachingTurnAlert: false })}
        eventSourceFactory={remountHarness.factory}
      />
    );
    const remountedToggle = screen.getByRole('button', { name: 'Thông báo đến lượt' });
    expect(remountedToggle).toHaveAttribute('aria-pressed', 'false');

    // Re-subscribing persists enabled and fires CALLING once.
    await user.click(remountedToggle);
    expect(remountedToggle).toHaveAttribute('aria-pressed', 'true');
    expect(window.localStorage.getItem('nt.turn-alerts.v1')).toBe('enabled');

    act(() => {
      remountHarness.sources[0]?.emitOpen();
      remountHarness.sources[0]?.emitEvent('TICKET_CALLED', callingPayload, 'boot-2:1');
    });
    expect(instances).toHaveLength(2);
    expect(instances[1]?.title).toBe('Đến lượt bạn');
    expect(instances[1]?.options?.body).toContain('Phòng 201');

    // Reconnect and redeliver the same CALLING frame: no duplicate alert.
    act(() => {
      remountHarness.sources[0]?.emitError(0);
      remountHarness.sources[0]?.emitOpen();
      remountHarness.sources[0]?.emitEvent('TICKET_CALLED', callingPayload, 'boot-2:2');
    });
    expect(instances).toHaveLength(2);
  });

  it('shows blocked permission feedback and falls back to the in-page banner when denied', () => {
    const { MockNotification, instances } = installMockNotification('denied');
    const harness = createMockEventSourceHarness();

    render(
      <PerforatedTicketView
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        initialTicket={makeTicket({ approachingTurnAlert: true })}
        eventSourceFactory={harness.factory}
      />
    );

    const toggle = screen.getByRole('button', { name: 'Thông báo đến lượt' });
    expect(toggle).toBeDisabled();
    expect(
      screen.getByText(
        'Trình duyệt đang chặn thông báo đến lượt. Bạn vẫn sẽ thấy cảnh báo trên trang này.'
      )
    ).toBeInTheDocument();
    expect(screen.getByText(/Sắp đến lượt của bạn/)).toBeInTheDocument();

    const source = harness.sources[0];
    act(() => {
      source?.emitOpen();
      source?.emitEvent(
        'TICKET_CALLED',
        JSON.stringify({
          ticketCode: 'A-042',
          status: 'CALLING',
          approachingTurnAlert: false,
          counterLabel: 'Phòng 201',
          peopleAheadCount: 0,
          estimatedWaitMinutes: 0,
          currentServingNumber: 'A-042',
        }),
        'boot-1:1'
      );
    });

    expect(instances).toHaveLength(0);
    expect(MockNotification.requestPermission).not.toHaveBeenCalled();
    expect(
      screen.getByText(/Đến lượt bạn\. Vui lòng di chuyển tới Phòng 201\./)
    ).toBeInTheDocument();
  });

  it('degrades silently to the in-page banner when browser notifications are unsupported', () => {
    Object.defineProperty(window, 'Notification', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    const harness = createMockEventSourceHarness();

    render(
      <PerforatedTicketView
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        initialTicket={makeTicket({ approachingTurnAlert: true })}
        eventSourceFactory={harness.factory}
      />
    );

    expect(screen.queryByRole('button', { name: 'Thông báo đến lượt' })).not.toBeInTheDocument();
    expect(screen.getByText(/Sắp đến lượt của bạn/)).toBeInTheDocument();

    const source = harness.sources[0];
    act(() => {
      source?.emitOpen();
      source?.emitEvent(
        'TICKET_CALLED',
        JSON.stringify({
          ticketCode: 'A-042',
          status: 'CALLING',
          approachingTurnAlert: false,
          counterLabel: 'Phòng 201',
          peopleAheadCount: 0,
          estimatedWaitMinutes: 0,
          currentServingNumber: 'A-042',
        }),
        'boot-1:1'
      );
    });

    expect(
      screen.getByText(/Đến lượt bạn\. Vui lòng di chuyển tới Phòng 201\./)
    ).toBeInTheDocument();
  });

  it('hides the Turn Alert toggle for a completed ticket', () => {
    installMockNotification('granted');

    render(
      <PerforatedTicketView
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        initialTicket={makeTicket({
          status: 'COMPLETED',
          approachingTurnAlert: false,
          peopleAheadCount: 0,
          estimatedWaitMinutes: 0,
        })}
      />
    );

    expect(screen.queryByRole('button', { name: 'Thông báo đến lượt' })).not.toBeInTheDocument();
  });

  it('stops CALLING pulse after 5 seconds, supports manual pause toggle, and announces copy-link politely', async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    try {
      const harness = createMockEventSourceHarness();
      render(
        <LiveAnnouncerProvider>
          <PerforatedTicketView
            tenantSlug="clinic-sai-gon"
            tenantName="Phòng khám Sài Gòn"
            initialTicket={makeTicket({ status: 'CALLING', counterLabel: 'Phòng 201' })}
            eventSourceFactory={harness.factory}
          />
        </LiveAnnouncerProvider>
      );

      const statusBanner = document.querySelector('[data-ticket-status-banner="CALLING"]');
      expect(statusBanner).toHaveAttribute('data-pulse-active', 'true');
      expect(statusBanner?.className).toContain('relative');
      expect(statusBanner?.className).toContain('after:animate-nt-calling-pulse');
      expect(statusBanner?.className).toContain('motion-reduce:after:animate-none');
      expect(statusBanner?.className).not.toContain('animate-pulse');

      // Manual pause control stops pulse immediately
      const pausePulseBtn = screen.getByRole('button', { name: 'Dừng nhấp nháy' });
      expect(pausePulseBtn).toHaveAttribute('aria-pressed', 'false');
      await user.click(pausePulseBtn);
      expect(statusBanner).toHaveAttribute('data-pulse-active', 'false');
      expect(statusBanner?.className).not.toContain('after:animate-nt-calling-pulse');
      expect(statusBanner?.className).not.toContain('animate-pulse');

      // Re-enabling starts pulse, then 5-second timer stops it automatically
      await user.click(screen.getByRole('button', { name: 'Bật nhấp nháy' }));
      expect(statusBanner).toHaveAttribute('data-pulse-active', 'true');
      act(() => {
        jest.advanceTimersByTime(CALLING_PULSE_DURATION_MS);
      });
      expect(statusBanner).toHaveAttribute('data-pulse-active', 'false');

      // Copy link announces politely via persistent LiveAnnouncer
      act(() => {
        jest.advanceTimersByTime(300);
      });
      await user.click(screen.getByRole('button', { name: 'Sao chép liên kết' }));
      expect(writeText).toHaveBeenCalledTimes(1);
      const politeRegion = document.querySelector('[data-live-announcer="polite"]');
      await waitFor(() => {
        expect(politeRegion).toHaveTextContent('Đã sao chép liên kết phiếu thứ tự.');
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('scopes standalone ticket views under data-tenant-theme="customer" while isolating the SERVING status banner', () => {
    const harness = createMockEventSourceHarness();
    const { container } = render(
      <PerforatedTicketView
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        initialTicket={makeTicket({
          status: 'SERVING',
          counterLabel: 'Phòng 102',
          approachingTurnAlert: false,
        })}
        eventSourceFactory={harness.factory}
      />
    );

    const themedRoot = container.querySelector('[data-tenant-theme="customer"]');
    expect(themedRoot).not.toBeNull();

    const servingBanner = container.querySelector('[data-ticket-status-banner="SERVING"]');
    expect(servingBanner).not.toBeNull();
    expect(servingBanner?.className).toContain('border-nt-status-positive-border');
    expect(servingBanner?.className).toContain('bg-nt-status-positive-wash');
    expect(servingBanner?.className).toContain('text-nt-status-positive-ink');
    expect(servingBanner?.className).not.toContain('bg-nt-brand-wash');
  });

  it('stacks the ticket metrics list into one column below sm with horizontal borders on the middle metric', () => {
    const harness = createMockEventSourceHarness();
    const { container } = render(
      <PerforatedTicketView
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        initialTicket={makeTicket()}
        eventSourceFactory={harness.factory}
      />
    );

    const metricsList = container.querySelector('dl');
    expect(metricsList).not.toBeNull();
    const listClasses = metricsList?.className.split(/\s+/) ?? [];
    expect(listClasses).toContain('grid-cols-1');
    expect(listClasses).toContain('sm:grid-cols-3');
    expect(listClasses).not.toContain('grid-cols-3');

    const middleCell = screen.getByText('Dự kiến chờ').closest('div');
    expect(middleCell).not.toBeNull();
    const middleClasses = middleCell?.className.split(/\s+/) ?? [];
    expect(middleClasses).toContain('border-y');
    expect(middleClasses).toContain('py-2');
    expect(middleClasses).toContain('sm:border-x');
    expect(middleClasses).toContain('sm:border-y-0');
    expect(middleClasses).toContain('sm:px-1');
    expect(middleClasses).toContain('sm:py-0');
    expect(middleClasses).not.toContain('border-x');
    expect(middleClasses).not.toContain('px-1');
  });

  it('clears the 2000ms copy reset timer on unmount and replaces prior timers on rapid clicks', async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    const clearTimeoutSpy = jest.spyOn(window, 'clearTimeout');

    try {
      const harness = createMockEventSourceHarness();
      const { unmount } = render(
        <LiveAnnouncerProvider>
          <PerforatedTicketView
            tenantSlug="clinic-sai-gon"
            tenantName="Phòng khám Sài Gòn"
            initialTicket={makeTicket({ status: 'WAITING', approachingTurnAlert: false })}
            eventSourceFactory={harness.factory}
          />
        </LiveAnnouncerProvider>
      );

      await user.click(screen.getByRole('button', { name: 'Sao chép liên kết' }));
      expect(await screen.findByRole('button', { name: 'Đã sao chép' })).toBeInTheDocument();

      // Advance 1500ms and click again: the prior timer should be cleared so copied stays true past 2000ms from click #1.
      act(() => {
        jest.advanceTimersByTime(1_500);
      });
      const clearCallsBeforeSecondClick = clearTimeoutSpy.mock.calls.length;
      await user.click(screen.getByRole('button', { name: 'Đã sao chép' }));
      await waitFor(() => {
        expect(clearTimeoutSpy.mock.calls.length).toBeGreaterThan(clearCallsBeforeSecondClick);
      });

      act(() => {
        jest.advanceTimersByTime(1_000);
      });
      expect(screen.getByRole('button', { name: 'Đã sao chép' })).toBeInTheDocument();

      // Unmounting while the 2000ms copy reset timer is pending clears the timeout cleanly.
      const clearCallsBeforeUnmount = clearTimeoutSpy.mock.calls.length;
      unmount();
      expect(clearTimeoutSpy.mock.calls.length).toBeGreaterThan(clearCallsBeforeUnmount);

      act(() => {
        jest.advanceTimersByTime(2_000);
      });
    } finally {
      clearTimeoutSpy.mockRestore();
      jest.useRealTimers();
    }
  });
});
