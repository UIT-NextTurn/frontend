import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';

import type { PublicTicketSnapshot, PublicTicketStatus } from '@/lib/sse/public-ticket';
import {
  createMockEventSourceHarness,
  type MockEventSourceHarness,
} from '@test-support/mock-event-source';

import { PublicTicketConnectionStatus } from './public-ticket-connection-status';
import { usePublicTicketStream } from './use-public-ticket-stream';

const TENANT_CODE = 'shop-b';
const TICKET_CODE = 'A-001';
const STREAM_URL = `/api/v1/public/tickets/${TICKET_CODE}/stream?tenantCode=${TENANT_CODE}`;

function latestSource(sources: MockEventSourceHarness['sources']) {
  const source = sources.at(-1);
  if (!source) {
    throw new Error('No EventSource was created.');
  }
  return source;
}

function makeSnapshot(
  status: PublicTicketStatus,
  overrides: Partial<PublicTicketSnapshot> = {}
): PublicTicketSnapshot {
  return {
    ticketCode: TICKET_CODE,
    status,
    currentServingNumber: null,
    queuePosition: null,
    peopleAheadCount: null,
    estimatedWaitMinutes: null,
    approachingTurnAlert: null,
    counterLabel: null,
    alertMessage: null,
    highPriorityCall: null,
    vibrateAlert: null,
    feedbackToken: null,
    feedbackExpiresAt: null,
    timestamp: null,
    ...overrides,
  };
}

function eventPayload(status: string, overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    eventType: `TICKET_${status}`,
    ticketCode: TICKET_CODE,
    status,
    currentServingNumber: TICKET_CODE,
    queuePosition: 2,
    peopleAheadCount: 1,
    estimatedWaitMinutes: 5,
    approachingTurnAlert: false,
    counterLabel: 'Quầy 02',
    customerName: 'Nguyễn Văn A',
    customerPhone: '0901234567',
    providerName: 'Bác sĩ Lan',
    ...overrides,
  });
}

describe('usePublicTicketStream', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('opens one same-origin Public Queue Ticket stream and reports the initial syncing state', () => {
    const harness = createMockEventSourceHarness();
    const fetchSnapshot = jest.fn();
    const { result } = renderHook(() =>
      usePublicTicketStream({
        tenantCode: TENANT_CODE,
        ticketCode: TICKET_CODE,
        eventSourceFactory: harness.factory,
        fetchSnapshot,
      })
    );

    expect(harness.sources).toHaveLength(1);
    expect(latestSource(harness.sources).url).toBe(STREAM_URL);
    expect(result.current).toMatchObject({
      state: 'reconnecting',
      label: 'syncing',
      ticket: null,
      lastEvent: null,
    });
    expect(typeof result.current.refresh).toBe('function');
    expect(fetchSnapshot).not.toHaveBeenCalled();
  });

  it('enters live on open and projects the live snapshot without customer identity', () => {
    const harness = createMockEventSourceHarness();
    const { result } = renderHook(() =>
      usePublicTicketStream({
        tenantCode: TENANT_CODE,
        ticketCode: TICKET_CODE,
        eventSourceFactory: harness.factory,
      })
    );

    act(() => {
      latestSource(harness.sources).emitOpen();
      latestSource(harness.sources).emitEvent('TICKET_CALLED', eventPayload('CALLING'), 'boot.1');
    });

    expect(result.current.state).toBe('live');
    expect(result.current.ticket).toMatchObject({
      ticketCode: TICKET_CODE,
      status: 'CALLING',
      counterLabel: 'Quầy 02',
      peopleAheadCount: 1,
    });
    expect(result.current.lastEvent).toEqual({
      eventName: 'TICKET_CALLED',
      isReset: false,
      resetReason: null,
      lastEventId: 'boot.1',
    });
    expect(JSON.stringify(result.current.ticket)).not.toContain('Nguyễn');
    expect(JSON.stringify(result.current.ticket)).not.toContain('0901234567');
    expect(JSON.stringify(result.current.ticket)).not.toContain('Bác sĩ Lan');
  });

  it.each(['TICKET_COMPLETED', 'TICKET_AUTO_COMPLETED'] as const)(
    'enters terminal, closes the source, and fetches one REST snapshot on %s without feedbackToken',
    async (eventName) => {
      const harness = createMockEventSourceHarness();
      const fetchSnapshot = jest.fn(async () =>
        makeSnapshot('COMPLETED', {
          counterLabel: 'Quầy 02',
          feedbackToken: 'fb-hydrated-123',
          feedbackExpiresAt: '2026-12-27T09:00:00Z',
        })
      );
      const { result } = renderHook(() =>
        usePublicTicketStream({
          tenantCode: TENANT_CODE,
          ticketCode: TICKET_CODE,
          eventSourceFactory: harness.factory,
          fetchSnapshot,
        })
      );

      await act(async () => {
        latestSource(harness.sources).emitOpen();
        latestSource(harness.sources).emitEvent(eventName, eventPayload('COMPLETED'), 'boot.9');
      });

      expect(result.current).toMatchObject({ state: 'terminal', label: 'syncing' });
      expect(result.current.ticket?.status).toBe('COMPLETED');
      expect(result.current.ticket?.feedbackToken).toBe('fb-hydrated-123');
      expect(latestSource(harness.sources).closed).toBe(true);
      expect(fetchSnapshot).toHaveBeenCalledTimes(1);
      expect(fetchSnapshot).toHaveBeenCalledWith({
        tenantCode: TENANT_CODE,
        ticketCode: TICKET_CODE,
      });

      await act(async () => {
        await jest.advanceTimersByTimeAsync(60_000);
      });
      expect(harness.sources).toHaveLength(1);
      expect(fetchSnapshot).toHaveBeenCalledTimes(1);
    }
  );

  it('enters terminal and closes the source on TICKET_NO_SHOW with zero snapshots or reconnects', async () => {
    const harness = createMockEventSourceHarness();
    const fetchSnapshot = jest.fn();
    const { result } = renderHook(() =>
      usePublicTicketStream({
        tenantCode: TENANT_CODE,
        ticketCode: TICKET_CODE,
        eventSourceFactory: harness.factory,
        fetchSnapshot,
      })
    );

    act(() => {
      latestSource(harness.sources).emitOpen();
      latestSource(harness.sources).emitEvent('TICKET_NO_SHOW', eventPayload('NO_SHOW'), 'boot.9');
    });

    expect(result.current).toMatchObject({ state: 'terminal', label: 'syncing' });
    expect(result.current.ticket?.status).toBe('NO_SHOW');
    expect(latestSource(harness.sources).closed).toBe(true);
    expect(fetchSnapshot).not.toHaveBeenCalled();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    expect(harness.sources).toHaveLength(1);
    expect(fetchSnapshot).not.toHaveBeenCalled();
  });

  it('preserves COMPLETED status without retrying when the completion snapshot fails', async () => {
    const harness = createMockEventSourceHarness();
    const fetchSnapshot = jest.fn(async () => {
      throw new Error('temporary network error');
    });
    const { result } = renderHook(() =>
      usePublicTicketStream({
        tenantCode: TENANT_CODE,
        ticketCode: TICKET_CODE,
        eventSourceFactory: harness.factory,
        fetchSnapshot,
      })
    );

    await act(async () => {
      latestSource(harness.sources).emitOpen();
      latestSource(harness.sources).emitEvent(
        'TICKET_COMPLETED',
        eventPayload('COMPLETED'),
        'boot.9'
      );
    });

    expect(result.current).toMatchObject({ state: 'terminal', label: 'syncing' });
    expect(result.current.ticket?.status).toBe('COMPLETED');
    expect(result.current.ticket?.feedbackToken).toBeNull();
    expect(latestSource(harness.sources).closed).toBe(true);
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    expect(harness.sources).toHaveLength(1);
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);
  });

  it('ignores a stale completion snapshot that resolves after the ticket code changes', async () => {
    const harness = createMockEventSourceHarness();
    let resolveSnapshot: ((snapshot: PublicTicketSnapshot) => void) | null = null;
    const fetchSnapshot = jest.fn(
      () =>
        new Promise<PublicTicketSnapshot>((resolve) => {
          resolveSnapshot = resolve;
        })
    );
    const { result, rerender } = renderHook(
      ({ ticketCode }: { ticketCode: string }) =>
        usePublicTicketStream({
          tenantCode: TENANT_CODE,
          ticketCode,
          eventSourceFactory: harness.factory,
          fetchSnapshot,
        }),
      { initialProps: { ticketCode: TICKET_CODE } }
    );

    act(() => {
      latestSource(harness.sources).emitOpen();
      latestSource(harness.sources).emitEvent(
        'TICKET_COMPLETED',
        eventPayload('COMPLETED'),
        'boot.9'
      );
    });

    expect(fetchSnapshot).toHaveBeenCalledTimes(1);

    rerender({ ticketCode: 'B-002' });
    expect(result.current.ticket).toBeNull();

    await act(async () => {
      resolveSnapshot?.(makeSnapshot('COMPLETED', { feedbackToken: 'fb-stale-999' }));
      await Promise.resolve();
    });

    expect(result.current.ticket).toBeNull();
  });

  it('skips the completion snapshot when the COMPLETED frame already carries a feedbackToken', () => {
    const harness = createMockEventSourceHarness();
    const fetchSnapshot = jest.fn();
    const { result } = renderHook(() =>
      usePublicTicketStream({
        tenantCode: TENANT_CODE,
        ticketCode: TICKET_CODE,
        eventSourceFactory: harness.factory,
        fetchSnapshot,
      })
    );

    act(() => {
      latestSource(harness.sources).emitOpen();
      latestSource(harness.sources).emitEvent(
        'TICKET_COMPLETED',
        eventPayload('COMPLETED', { feedbackToken: 'fb-already-present' }),
        'boot.9'
      );
    });

    expect(result.current).toMatchObject({ state: 'terminal', label: 'syncing' });
    expect(result.current.ticket?.feedbackToken).toBe('fb-already-present');
    expect(fetchSnapshot).not.toHaveBeenCalled();
  });

  it('stops in terminal after the one REST snapshot says the ticket is terminal', async () => {
    const harness = createMockEventSourceHarness();
    const fetchSnapshot = jest.fn(async () => makeSnapshot('NO_SHOW'));
    const { result } = renderHook(() =>
      usePublicTicketStream({
        tenantCode: TENANT_CODE,
        ticketCode: TICKET_CODE,
        eventSourceFactory: harness.factory,
        fetchSnapshot,
      })
    );

    act(() => {
      latestSource(harness.sources).emitOpen();
    });

    await act(async () => {
      latestSource(harness.sources).emitError(2);
    });

    expect(fetchSnapshot).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({
      state: 'terminal',
      label: 'syncing',
      ticket: expect.objectContaining({ status: 'NO_SHOW' }),
    });
    expect(latestSource(harness.sources).closed).toBe(true);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    expect(harness.sources).toHaveLength(1);
  });

  it('reconnects once with the held cursor after an active snapshot', async () => {
    const harness = createMockEventSourceHarness();
    const fetchSnapshot = jest.fn(async () => makeSnapshot('WAITING'));
    const { result } = renderHook(() =>
      usePublicTicketStream({
        tenantCode: TENANT_CODE,
        ticketCode: TICKET_CODE,
        eventSourceFactory: harness.factory,
        fetchSnapshot,
      })
    );

    act(() => {
      latestSource(harness.sources).emitOpen();
      latestSource(harness.sources).emitEvent('TICKET_SERVING', eventPayload('SERVING'), 'boot.7');
    });

    await act(async () => {
      latestSource(harness.sources).emitError(2);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(fetchSnapshot).toHaveBeenCalledTimes(1);
    expect(harness.sources).toHaveLength(2);
    expect(latestSource(harness.sources).url).toBe(`${STREAM_URL}&lastEventId=boot.7`);
    expect(result.current).toMatchObject({
      state: 'reconnecting',
      ticket: expect.objectContaining({ status: 'WAITING' }),
    });

    act(() => {
      latestSource(harness.sources).emitOpen();
    });
    expect(result.current).toMatchObject({ state: 'live', label: 'syncing' });
  });

  it('reconnects from a cold start when no cursor is held', async () => {
    const harness = createMockEventSourceHarness();
    const fetchSnapshot = jest.fn(async () => makeSnapshot('CALLING'));
    renderHook(() =>
      usePublicTicketStream({
        tenantCode: TENANT_CODE,
        ticketCode: TICKET_CODE,
        eventSourceFactory: harness.factory,
        fetchSnapshot,
      })
    );

    act(() => {
      latestSource(harness.sources).emitOpen();
    });

    await act(async () => {
      latestSource(harness.sources).emitError(2);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(harness.sources).toHaveLength(2);
    expect(latestSource(harness.sources).url).toBe(STREAM_URL);
    expect(latestSource(harness.sources).url).not.toContain('lastEventId');
  });

  it('settles to lost when the recovery snapshot fails', async () => {
    const harness = createMockEventSourceHarness();
    const fetchSnapshot = jest.fn(async () => {
      throw new Error('connect ECONNREFUSED');
    });
    const { result } = renderHook(() =>
      usePublicTicketStream({
        tenantCode: TENANT_CODE,
        ticketCode: TICKET_CODE,
        eventSourceFactory: harness.factory,
        fetchSnapshot,
      })
    );

    act(() => {
      latestSource(harness.sources).emitOpen();
    });

    await act(async () => {
      latestSource(harness.sources).emitError(2);
    });

    expect(fetchSnapshot).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ state: 'lost', label: 'disconnected' });
    expect(harness.sources).toHaveLength(1);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    expect(harness.sources).toHaveLength(1);
  });

  it('renders Mất kết nối with Làm mới in lost and resets the retry budget on activation', async () => {
    const harness = createMockEventSourceHarness();
    const fetchSnapshot = jest
      .fn()
      .mockRejectedValueOnce(new Error('snapshot failed'))
      .mockResolvedValueOnce(makeSnapshot('WAITING'));

    function TicketStatusProbe() {
      const { state, label, refresh } = usePublicTicketStream({
        tenantCode: TENANT_CODE,
        ticketCode: TICKET_CODE,
        eventSourceFactory: harness.factory,
        fetchSnapshot,
      });

      return <PublicTicketConnectionStatus state={state} label={label} onRefresh={refresh} />;
    }

    render(<TicketStatusProbe />);

    act(() => {
      latestSource(harness.sources).emitOpen();
    });
    await act(async () => {
      latestSource(harness.sources).emitError(2);
    });

    expect(screen.getByRole('status')).toHaveAttribute('data-connection-status', 'disconnected');
    expect(screen.getByRole('status')).toHaveTextContent('Mất kết nối');
    const firstSource = latestSource(harness.sources);

    fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }));

    expect(firstSource.closed).toBe(true);
    expect(harness.sources).toHaveLength(2);
    expect(screen.getByRole('status')).toHaveTextContent('Mất kết nối');

    act(() => {
      latestSource(harness.sources).emitOpen();
    });
    expect(screen.getByRole('status')).toHaveTextContent('Đang đồng bộ');

    await act(async () => {
      latestSource(harness.sources).emitError(2);
    });
    expect(fetchSnapshot).toHaveBeenCalledTimes(2);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(harness.sources).toHaveLength(3);
  });

  it('settles to lost on a second CLOSED without another snapshot or reconnect', async () => {
    const harness = createMockEventSourceHarness();
    const fetchSnapshot = jest.fn(async () => makeSnapshot('WAITING'));
    const { result } = renderHook(() =>
      usePublicTicketStream({
        tenantCode: TENANT_CODE,
        ticketCode: TICKET_CODE,
        eventSourceFactory: harness.factory,
        fetchSnapshot,
      })
    );

    act(() => {
      latestSource(harness.sources).emitOpen();
      latestSource(harness.sources).emitEvent('TICKET_CALLED', eventPayload('CALLING'), 'boot.3');
    });
    await act(async () => {
      latestSource(harness.sources).emitError(2);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(harness.sources).toHaveLength(2);

    act(() => {
      latestSource(harness.sources).emitOpen();
    });
    await act(async () => {
      latestSource(harness.sources).emitError(2);
    });

    expect(result.current).toMatchObject({ state: 'lost', label: 'disconnected' });
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);
    expect(harness.sources).toHaveLength(2);
  });

  it('clears the previous ticket when a reset frame carries no ticket projection', () => {
    const harness = createMockEventSourceHarness();
    const { result } = renderHook(() =>
      usePublicTicketStream({
        tenantCode: TENANT_CODE,
        ticketCode: TICKET_CODE,
        eventSourceFactory: harness.factory,
      })
    );

    act(() => {
      latestSource(harness.sources).emitOpen();
      latestSource(harness.sources).emitEvent(
        'INITIAL_SNAPSHOT',
        eventPayload('WAITING'),
        'boot.1'
      );
    });
    expect(result.current.ticket).not.toBeNull();

    act(() => {
      latestSource(harness.sources).emitEvent(
        'INITIAL_SNAPSHOT',
        JSON.stringify({ eventType: 'INITIAL_SNAPSHOT', reason: 'SERVER_RESTART' }),
        'boot.2'
      );
    });

    expect(result.current.ticket).toBeNull();
    expect(result.current.lastEvent).toMatchObject({
      eventName: 'INITIAL_SNAPSHOT',
      isReset: true,
      resetReason: 'SERVER_RESTART',
    });
  });

  it('clears the previous ticket when a changed boot id carries no ticket projection', () => {
    const harness = createMockEventSourceHarness();
    const { result } = renderHook(() =>
      usePublicTicketStream({
        tenantCode: TENANT_CODE,
        ticketCode: TICKET_CODE,
        eventSourceFactory: harness.factory,
      })
    );

    act(() => {
      latestSource(harness.sources).emitOpen();
      latestSource(harness.sources).emitEvent(
        'INITIAL_SNAPSHOT',
        eventPayload('WAITING'),
        'boot.1'
      );
    });
    expect(result.current.ticket).not.toBeNull();

    act(() => {
      latestSource(harness.sources).emitEvent(
        'queue-progress',
        JSON.stringify({ eventType: 'queue-progress' }),
        'other.1'
      );
    });

    expect(result.current.ticket).toBeNull();
    expect(result.current.lastEvent?.isReset).toBe(true);
  });

  it('keeps the previous ticket for a non-reset delta without a ticket projection', () => {
    const harness = createMockEventSourceHarness();
    const { result } = renderHook(() =>
      usePublicTicketStream({
        tenantCode: TENANT_CODE,
        ticketCode: TICKET_CODE,
        eventSourceFactory: harness.factory,
      })
    );

    act(() => {
      latestSource(harness.sources).emitOpen();
      latestSource(harness.sources).emitEvent(
        'INITIAL_SNAPSHOT',
        eventPayload('WAITING'),
        'boot.1'
      );
    });
    const firstTicket = result.current.ticket;

    act(() => {
      latestSource(harness.sources).emitEvent(
        'queue-progress',
        JSON.stringify({ eventType: 'queue-progress' }),
        'boot.2'
      );
    });

    expect(result.current.ticket).toBe(firstTicket);
    expect(result.current.lastEvent?.eventName).toBe('queue-progress');
  });

  it('does not connect when disabled or when the tenant or ticket code is blank', () => {
    const disabledHarness = createMockEventSourceHarness();
    renderHook(() =>
      usePublicTicketStream({
        tenantCode: TENANT_CODE,
        ticketCode: TICKET_CODE,
        enabled: false,
        eventSourceFactory: disabledHarness.factory,
      })
    );
    expect(disabledHarness.sources).toHaveLength(0);

    const blankTenantHarness = createMockEventSourceHarness();
    renderHook(() =>
      usePublicTicketStream({
        tenantCode: '   ',
        ticketCode: TICKET_CODE,
        eventSourceFactory: blankTenantHarness.factory,
      })
    );
    expect(blankTenantHarness.sources).toHaveLength(0);

    const blankTicketHarness = createMockEventSourceHarness();
    renderHook(() =>
      usePublicTicketStream({
        tenantCode: TENANT_CODE,
        ticketCode: '   ',
        eventSourceFactory: blankTicketHarness.factory,
      })
    );
    expect(blankTicketHarness.sources).toHaveLength(0);
  });

  it('clears the previous ticket when the ticket code changes', () => {
    const harness = createMockEventSourceHarness();
    const { result, rerender } = renderHook(
      ({ ticketCode }: { ticketCode: string }) =>
        usePublicTicketStream({
          tenantCode: TENANT_CODE,
          ticketCode,
          eventSourceFactory: harness.factory,
        }),
      { initialProps: { ticketCode: TICKET_CODE } }
    );

    act(() => {
      latestSource(harness.sources).emitOpen();
      latestSource(harness.sources).emitEvent(
        'INITIAL_SNAPSHOT',
        eventPayload('WAITING'),
        'boot.1'
      );
    });
    expect(result.current.ticket?.ticketCode).toBe(TICKET_CODE);

    rerender({ ticketCode: 'B-002' });

    expect(result.current.ticket).toBeNull();
    expect(result.current.lastEvent).toBeNull();
    expect(harness.sources).toHaveLength(2);
    expect(latestSource(harness.sources).url).toBe(
      `/api/v1/public/tickets/B-002/stream?tenantCode=${TENANT_CODE}`
    );
  });

  it('closes the stream and cancels recovery timers on unmount', async () => {
    const harness = createMockEventSourceHarness();
    const fetchSnapshot = jest.fn(async () => makeSnapshot('WAITING'));
    const { unmount } = renderHook(() =>
      usePublicTicketStream({
        tenantCode: TENANT_CODE,
        ticketCode: TICKET_CODE,
        eventSourceFactory: harness.factory,
        fetchSnapshot,
      })
    );

    act(() => {
      latestSource(harness.sources).emitOpen();
    });
    await act(async () => {
      latestSource(harness.sources).emitError(2);
    });
    const source = latestSource(harness.sources);

    unmount();

    expect(source.closed).toBe(true);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    expect(harness.sources).toHaveLength(1);
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);
  });
});
