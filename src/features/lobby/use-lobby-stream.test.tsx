import { act, render, renderHook, screen } from '@testing-library/react';

import { ConnectionStatusBadge } from '@/components/ui/connection-status-badge';
import { createMockEventSourceHarness } from '@/lib/testing/mock-event-source';

import { useLobbyStream } from './use-lobby-stream';

const TENANT_CODE = 'shop-b';
const STREAM_PATH = '/api/v1/public/queue/display/stream';

function latestSource(sources: ReturnType<typeof createMockEventSourceHarness>['sources']) {
  const source = sources.at(-1);
  if (!source) {
    throw new Error('No EventSource was created.');
  }
  return source;
}

function lobbyPayload(
  ticketCodes: string[],
  eventType = 'INITIAL_DISPLAY',
  reason: string | null = null
): string {
  return JSON.stringify({
    eventType,
    reason,
    display: {
      tenantCode: TENANT_CODE,
      workDate: '2026-12-11',
      callingTickets: ticketCodes.map((ticketCode) => ({
        ticketCode,
        serviceName: 'Khám tổng quát',
        counterLabel: 'Quầy 02',
      })),
      servingTickets: [],
    },
  });
}

describe('useLobbyStream', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('opens one same-origin Lobby stream and reports the initial syncing state', () => {
    const harness = createMockEventSourceHarness();
    const { result } = renderHook(() =>
      useLobbyStream({ tenantCode: TENANT_CODE, eventSourceFactory: harness.factory })
    );

    expect(harness.sources).toHaveLength(1);
    expect(latestSource(harness.sources).url).toBe(`${STREAM_PATH}?tenantCode=${TENANT_CODE}`);
    expect(result.current).toMatchObject({
      state: 'reconnecting',
      label: 'syncing',
      display: null,
      lastEvent: null,
    });
  });

  it('enters live on open and renders the snapshot display', () => {
    const harness = createMockEventSourceHarness();
    const { result } = renderHook(() =>
      useLobbyStream({ tenantCode: TENANT_CODE, eventSourceFactory: harness.factory })
    );

    act(() => {
      latestSource(harness.sources).emitOpen();
    });
    expect(result.current.state).toBe('live');

    act(() => {
      latestSource(harness.sources).emitEvent(
        'INITIAL_DISPLAY',
        lobbyPayload(['A001'], 'INITIAL_DISPLAY', 'WORK_DATE_ROLLOVER'),
        'boot.1'
      );
    });

    expect(result.current.display?.callingTickets.map((ticket) => ticket.ticketCode)).toEqual([
      'A001',
    ]);
    expect(result.current.lastEvent).toEqual({
      eventName: 'INITIAL_DISPLAY',
      isReset: true,
      resetReason: 'WORK_DATE_ROLLOVER',
      lastEventId: 'boot.1',
      ticket: null,
      announcementMessage: null,
    });
  });

  it('projects ticket through the allowlist and exposes announcementMessage on call/recall frames', () => {
    const harness = createMockEventSourceHarness();
    const { result } = renderHook(() =>
      useLobbyStream({ tenantCode: TENANT_CODE, eventSourceFactory: harness.factory })
    );

    act(() => {
      latestSource(harness.sources).emitOpen();
      latestSource(harness.sources).emitEvent(
        'TICKET_RECALLED',
        JSON.stringify({
          eventType: 'TICKET_RECALLED',
          ticket: {
            id: 'secret-id',
            ticketCode: 'A-001',
            serviceName: 'Khám tổng quát',
            counterLabel: 'Quầy 01',
            status: 'CALLING',
            recallCount: 1,
            calledAt: '2026-12-11T08:00:00',
            servedAt: null,
            customerName: 'Trần Văn B',
            customerPhone: '0987654321',
          },
          announcementMessage: 'Gọi lại số A-001, mời tới Quầy 01.',
          display: {
            tenantCode: TENANT_CODE,
            workDate: '2026-12-11',
            callingTickets: [
              {
                ticketCode: 'A-001',
                serviceName: 'Khám tổng quát',
                counterLabel: 'Quầy 01',
                status: 'CALLING',
                recallCount: 1,
                calledAt: '2026-12-11T08:00:00',
              },
            ],
            servingTickets: [],
          },
        }),
        'boot.2'
      );
    });

    expect(result.current.lastEvent).toEqual({
      eventName: 'TICKET_RECALLED',
      isReset: false,
      resetReason: null,
      lastEventId: 'boot.2',
      ticket: {
        ticketCode: 'A-001',
        serviceName: 'Khám tổng quát',
        counterLabel: 'Quầy 01',
        status: 'CALLING',
        recallCount: 1,
        calledAt: '2026-12-11T08:00:00',
        servedAt: null,
      },
      announcementMessage: 'Gọi lại số A-001, mời tới Quầy 01.',
    });
    expect(JSON.stringify(result.current.lastEvent)).not.toContain('Trần Văn B');
    expect(JSON.stringify(result.current.lastEvent)).not.toContain('secret-id');
  });

  it('replaces the board wholesale when a later frame carries a new display', () => {
    const harness = createMockEventSourceHarness();
    const { result } = renderHook(() =>
      useLobbyStream({ tenantCode: TENANT_CODE, eventSourceFactory: harness.factory })
    );

    act(() => {
      latestSource(harness.sources).emitOpen();
      latestSource(harness.sources).emitEvent('INITIAL_DISPLAY', lobbyPayload(['A001']), 'boot.1');
    });
    const firstBoard = result.current.display;

    act(() => {
      latestSource(harness.sources).emitEvent(
        'TICKET_CALLED',
        lobbyPayload(['B002'], 'TICKET_CALLED'),
        'boot.2'
      );
    });

    expect(result.current.display?.callingTickets.map((ticket) => ticket.ticketCode)).toEqual([
      'B002',
    ]);
    expect(result.current.display).not.toBe(firstBoard);
    expect(result.current.lastEvent?.isReset).toBe(false);
  });

  it('treats a changed boot id as a wholesale reset', () => {
    const harness = createMockEventSourceHarness();
    const { result } = renderHook(() =>
      useLobbyStream({ tenantCode: TENANT_CODE, eventSourceFactory: harness.factory })
    );

    act(() => {
      latestSource(harness.sources).emitOpen();
      latestSource(harness.sources).emitEvent('INITIAL_DISPLAY', lobbyPayload(['A001']), 'boot.1');
    });
    expect(result.current.display).not.toBeNull();

    act(() => {
      latestSource(harness.sources).emitEvent(
        'TICKET_CALLED',
        JSON.stringify({ eventType: 'TICKET_CALLED' }),
        'other.1'
      );
    });

    expect(result.current.display).toBeNull();
    expect(result.current.lastEvent?.isReset).toBe(true);
  });

  it('runs the Lobby 1 s retry after a CLOSED transport', async () => {
    const harness = createMockEventSourceHarness();
    const { result } = renderHook(() =>
      useLobbyStream({ tenantCode: TENANT_CODE, eventSourceFactory: harness.factory })
    );

    act(() => {
      latestSource(harness.sources).emitOpen();
    });

    await act(async () => {
      latestSource(harness.sources).emitError(2);
    });
    expect(result.current).toMatchObject({ state: 'reconnecting', label: 'syncing' });
    expect(harness.sources).toHaveLength(1);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(1_000);
    });
    expect(harness.sources).toHaveLength(2);

    act(() => {
      latestSource(harness.sources).emitOpen();
    });
    expect(result.current).toMatchObject({ state: 'live', label: 'syncing' });
  });

  it('settles to lost after three retries and keeps retrying every 60 s', async () => {
    const harness = createMockEventSourceHarness();
    const { result } = renderHook(() =>
      useLobbyStream({ tenantCode: TENANT_CODE, eventSourceFactory: harness.factory })
    );

    act(() => {
      latestSource(harness.sources).emitOpen();
    });

    await act(async () => {
      latestSource(harness.sources).emitError(2);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1_000);
    });
    await act(async () => {
      latestSource(harness.sources).emitError(2);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(2_000);
    });
    await act(async () => {
      latestSource(harness.sources).emitError(2);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(4_000);
    });
    await act(async () => {
      latestSource(harness.sources).emitError(2);
    });

    expect(result.current).toMatchObject({ state: 'lost', label: 'disconnected' });
    expect(harness.sources).toHaveLength(4);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(59_999);
    });
    expect(harness.sources).toHaveLength(4);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(1);
    });
    expect(harness.sources).toHaveLength(5);
    expect(result.current).toMatchObject({ state: 'lost', label: 'disconnected' });

    act(() => {
      latestSource(harness.sources).emitError(2);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    expect(harness.sources).toHaveLength(6);

    act(() => {
      latestSource(harness.sources).emitOpen();
    });
    expect(result.current).toMatchObject({ state: 'live', label: 'syncing' });
  });

  it('keeps the syncing badge inside the 5 s grace and flips it afterwards', () => {
    const harness = createMockEventSourceHarness();
    const { result } = renderHook(() =>
      useLobbyStream({ tenantCode: TENANT_CODE, eventSourceFactory: harness.factory })
    );

    act(() => {
      latestSource(harness.sources).emitOpen();
      latestSource(harness.sources).emitError(0);
    });
    expect(result.current.label).toBe('syncing');

    act(() => {
      jest.advanceTimersByTime(5_000);
    });
    expect(result.current).toMatchObject({ state: 'reconnecting', label: 'disconnected' });

    act(() => {
      latestSource(harness.sources).emitOpen();
    });
    expect(result.current.label).toBe('syncing');
  });

  it('never renders a manual Làm mới action on the Lobby badge', async () => {
    const harness = createMockEventSourceHarness();

    function LobbyStatusProbe() {
      const { state, label } = useLobbyStream({
        tenantCode: TENANT_CODE,
        eventSourceFactory: harness.factory,
      });
      return <ConnectionStatusBadge label={label} data-state={state} data-testid="lobby-status" />;
    }

    render(<LobbyStatusProbe />);

    act(() => {
      latestSource(harness.sources).emitOpen();
      latestSource(harness.sources).emitError(0);
      jest.advanceTimersByTime(5_000);
    });

    expect(screen.getByTestId('lobby-status')).toHaveAttribute('data-state', 'reconnecting');
    expect(screen.getByRole('status')).toHaveTextContent('Mất kết nối');
    expect(screen.queryByRole('button', { name: 'Làm mới' })).not.toBeInTheDocument();
  });

  it('does not connect when disabled or when the tenant code is blank', () => {
    const disabledHarness = createMockEventSourceHarness();
    const disabled = renderHook(() =>
      useLobbyStream({
        tenantCode: TENANT_CODE,
        enabled: false,
        eventSourceFactory: disabledHarness.factory,
      })
    );

    expect(disabledHarness.sources).toHaveLength(0);
    expect(disabled.result.current.display).toBeNull();

    const blankHarness = createMockEventSourceHarness();
    renderHook(() =>
      useLobbyStream({ tenantCode: '   ', eventSourceFactory: blankHarness.factory })
    );

    expect(blankHarness.sources).toHaveLength(0);
  });

  it('clears the previous board when the tenant changes', () => {
    const harness = createMockEventSourceHarness();
    const { result, rerender } = renderHook(
      ({ tenantCode }: { tenantCode: string }) =>
        useLobbyStream({ tenantCode, eventSourceFactory: harness.factory }),
      { initialProps: { tenantCode: TENANT_CODE } }
    );

    act(() => {
      latestSource(harness.sources).emitOpen();
      latestSource(harness.sources).emitEvent('INITIAL_DISPLAY', lobbyPayload(['A001']), 'boot.1');
    });
    expect(result.current.display?.callingTickets).toHaveLength(1);

    rerender({ tenantCode: 'shop-c' });

    expect(result.current.display).toBeNull();
    expect(result.current.lastEvent).toBeNull();
    expect(harness.sources).toHaveLength(2);
    expect(latestSource(harness.sources).url).toBe(`${STREAM_PATH}?tenantCode=shop-c`);
  });

  it('closes the stream and cancels timers on unmount', async () => {
    const harness = createMockEventSourceHarness();
    const { unmount } = renderHook(() =>
      useLobbyStream({ tenantCode: TENANT_CODE, eventSourceFactory: harness.factory })
    );

    const source = latestSource(harness.sources);
    unmount();

    expect(source.closed).toBe(true);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    expect(harness.sources).toHaveLength(1);
  });
});
