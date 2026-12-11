import {
  createMockEventSourceHarness,
  type MockEventSource,
} from '@/lib/testing/mock-event-source';

import {
  SSE_GRACE_PERIOD_MS,
  SseLifecycle,
  type SseConnectionSnapshot,
  type SseLifecycleEvent,
  type SseRecoveryContext,
  type SseRecoveryDecision,
  type SseRecoveryPolicy,
} from './lifecycle';

const STREAM_URL = '/api/v1/public/queue/display/stream?tenantCode=shop-b';

interface LifecycleHarnessOptions {
  recovery?: SseRecoveryPolicy;
  withCredentials?: boolean;
  gracePeriodMs?: number;
  eventSourceFactory?: (url: string, withCredentials: boolean) => MockEventSource;
}

function createHarness(options: LifecycleHarnessOptions = {}) {
  const eventSources = createMockEventSourceHarness();
  const snapshots: SseConnectionSnapshot[] = [];
  const events: SseLifecycleEvent[] = [];
  const lifecycle = new SseLifecycle({
    url: STREAM_URL,
    eventNames: ['INITIAL_DISPLAY', 'TICKET_CALLED', 'lobby-update'],
    recovery: options.recovery ?? { onClosed: () => ({ action: 'lost' }) },
    withCredentials: options.withCredentials,
    gracePeriodMs: options.gracePeriodMs,
    eventSourceFactory: options.eventSourceFactory ?? eventSources.factory,
    onStateChange: (snapshot) => snapshots.push(snapshot),
    onEvent: (event) => events.push(event),
  });

  return { lifecycle, snapshots, events, sources: eventSources.sources };
}

function latest(snapshots: SseConnectionSnapshot[]): SseConnectionSnapshot {
  const snapshot = snapshots.at(-1);
  if (!snapshot) {
    throw new Error('No connection snapshot was emitted.');
  }
  return snapshot;
}

function currentSource(sources: MockEventSource[]): MockEventSource {
  const source = sources.at(-1);
  if (!source) {
    throw new Error('No EventSource was created.');
  }
  return source;
}

async function settleRecovery(): Promise<void> {
  await jest.advanceTimersByTimeAsync(0);
}

describe('SseLifecycle connection state', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('starts in reconnecting with the syncing badge and one same-origin source', () => {
    const { lifecycle, snapshots, sources } = createHarness();

    lifecycle.start();

    expect(snapshots).toEqual([{ state: 'reconnecting', label: 'syncing' }]);
    expect(lifecycle.getSnapshot()).toEqual({ state: 'reconnecting', label: 'syncing' });
    expect(lifecycle.getState()).toBe('reconnecting');
    expect(lifecycle.getLabel()).toBe('syncing');
    expect(sources).toHaveLength(1);
    expect(currentSource(sources).url).toBe(STREAM_URL);
    expect(currentSource(sources).withCredentials).toBe(false);
  });

  it('passes withCredentials through for authenticated dashboard streams', () => {
    const { lifecycle, sources } = createHarness({ withCredentials: true });

    lifecycle.start();

    expect(currentSource(sources).withCredentials).toBe(true);
  });

  it('enters live and returns the syncing badge on open', () => {
    const { lifecycle, snapshots, sources } = createHarness();

    lifecycle.start();
    currentSource(sources).emitOpen();

    expect(latest(snapshots)).toEqual({ state: 'live', label: 'syncing' });
  });

  it('enters reconnecting immediately on error while preserving the syncing badge', () => {
    const { lifecycle, snapshots, sources } = createHarness();

    lifecycle.start();
    currentSource(sources).emitOpen();
    currentSource(sources).emitError(0);

    expect(latest(snapshots)).toEqual({ state: 'reconnecting', label: 'syncing' });
  });

  it('never flashes the disconnected badge when onopen arrives inside the grace period', () => {
    const { lifecycle, snapshots, sources } = createHarness();

    lifecycle.start();
    currentSource(sources).emitOpen();
    currentSource(sources).emitError(0);

    jest.advanceTimersByTime(SSE_GRACE_PERIOD_MS - 1);
    expect(latest(snapshots).label).toBe('syncing');

    currentSource(sources).emitOpen();
    expect(latest(snapshots)).toEqual({ state: 'live', label: 'syncing' });

    jest.advanceTimersByTime(SSE_GRACE_PERIOD_MS);
    expect(latest(snapshots)).toEqual({ state: 'live', label: 'syncing' });
  });

  it('renders the disconnected badge after five seconds without onopen', () => {
    const { lifecycle, snapshots, sources } = createHarness();

    lifecycle.start();
    currentSource(sources).emitOpen();
    currentSource(sources).emitError(0);

    jest.advanceTimersByTime(SSE_GRACE_PERIOD_MS);

    expect(latest(snapshots)).toEqual({ state: 'reconnecting', label: 'disconnected' });
  });

  it('does not restart the grace timer on subsequent errors in one episode', () => {
    const { lifecycle, snapshots, sources } = createHarness();

    lifecycle.start();
    currentSource(sources).emitOpen();
    currentSource(sources).emitError(0);

    jest.advanceTimersByTime(3_000);
    currentSource(sources).emitError(0);
    jest.advanceTimersByTime(SSE_GRACE_PERIOD_MS - 3_000 - 1);
    expect(latest(snapshots).label).toBe('syncing');

    jest.advanceTimersByTime(1);
    expect(latest(snapshots).label).toBe('disconnected');
  });

  it('returns to the syncing badge on a later onopen', () => {
    const { lifecycle, snapshots, sources } = createHarness();

    lifecycle.start();
    currentSource(sources).emitOpen();
    currentSource(sources).emitError(0);
    jest.advanceTimersByTime(SSE_GRACE_PERIOD_MS);
    expect(latest(snapshots).label).toBe('disconnected');

    currentSource(sources).emitOpen();

    expect(latest(snapshots)).toEqual({ state: 'live', label: 'syncing' });
  });
});

describe('SseLifecycle CLOSED recovery', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('closes the dead source and recreates it after the policy delay', async () => {
    const onClosed = jest.fn(() => ({ action: 'reconnect' as const, delayMs: 1_000 }));
    const { lifecycle, snapshots, sources } = createHarness({ recovery: { onClosed } });

    lifecycle.start();
    currentSource(sources).emitOpen();
    currentSource(sources).emitError(2);
    await settleRecovery();

    expect(onClosed).toHaveBeenCalledWith(
      expect.objectContaining({ closedCount: 1, cursor: null, url: STREAM_URL })
    );
    expect(currentSource(sources).closed).toBe(true);
    expect(sources).toHaveLength(1);
    expect(latest(snapshots)).toEqual({ state: 'reconnecting', label: 'syncing' });

    await jest.advanceTimersByTimeAsync(1_000);

    expect(sources).toHaveLength(2);
    expect(currentSource(sources).url).toBe(STREAM_URL);
  });

  it('walks the policy delays in order and settles to lost with a 60 s retry', async () => {
    const onClosed = jest.fn(({ closedCount }: { closedCount: number }) => {
      if (closedCount <= 3) {
        return { action: 'reconnect' as const, delayMs: closedCount * 1_000 };
      }
      return { action: 'lost' as const, retryDelayMs: 60_000 };
    });
    const { lifecycle, snapshots, sources } = createHarness({ recovery: { onClosed } });

    lifecycle.start();
    currentSource(sources).emitError(2);
    await settleRecovery();
    await jest.advanceTimersByTimeAsync(1_000);
    expect(sources).toHaveLength(2);

    currentSource(sources).emitError(2);
    await settleRecovery();
    await jest.advanceTimersByTimeAsync(2_000);
    expect(sources).toHaveLength(3);

    currentSource(sources).emitError(2);
    await settleRecovery();
    await jest.advanceTimersByTimeAsync(4_000);
    expect(sources).toHaveLength(4);

    currentSource(sources).emitError(2);
    await settleRecovery();

    expect(onClosed.mock.calls.map(([context]) => context.closedCount)).toEqual([1, 2, 3, 4]);
    expect(latest(snapshots)).toEqual({ state: 'lost', label: 'disconnected' });
    expect(sources).toHaveLength(4);

    await jest.advanceTimersByTimeAsync(59_999);
    expect(sources).toHaveLength(4);

    await jest.advanceTimersByTimeAsync(1);
    expect(sources).toHaveLength(5);
    expect(latest(snapshots)).toEqual({ state: 'lost', label: 'disconnected' });

    currentSource(sources).emitError(2);
    await settleRecovery();
    expect(latest(snapshots)).toEqual({ state: 'lost', label: 'disconnected' });

    await jest.advanceTimersByTimeAsync(60_000);
    expect(sources).toHaveLength(6);
  });

  it('recovers to live and resets the closed counter after a successful open', async () => {
    const onClosed = jest.fn<SseRecoveryDecision, [SseRecoveryContext]>(() => ({
      action: 'reconnect',
      delayMs: 1_000,
    }));
    const { lifecycle, snapshots, sources } = createHarness({ recovery: { onClosed } });

    lifecycle.start();
    currentSource(sources).emitError(2);
    await settleRecovery();
    await jest.advanceTimersByTimeAsync(1_000);
    currentSource(sources).emitOpen();
    expect(latest(snapshots)).toEqual({ state: 'live', label: 'syncing' });

    currentSource(sources).emitError(2);
    await settleRecovery();

    expect(onClosed.mock.calls.map(([context]) => context.closedCount)).toEqual([1, 1]);
  });

  it('does not recreate the source for a CONNECTING error handled by native retry', async () => {
    const onClosed = jest.fn(() => ({ action: 'reconnect' as const, delayMs: 1_000 }));
    const { lifecycle, sources } = createHarness({ recovery: { onClosed } });

    lifecycle.start();
    currentSource(sources).emitError(0);
    await settleRecovery();
    await jest.advanceTimersByTimeAsync(60_000);

    expect(onClosed).not.toHaveBeenCalled();
    expect(sources).toHaveLength(1);
  });

  it('enters terminal without scheduling another source', async () => {
    const { lifecycle, snapshots, sources } = createHarness({
      recovery: { onClosed: () => ({ action: 'terminal' }) },
    });

    lifecycle.start();
    currentSource(sources).emitOpen();
    currentSource(sources).emitError(2);
    await settleRecovery();

    expect(latest(snapshots)).toEqual({ state: 'terminal', label: 'syncing' });
    expect(currentSource(sources).closed).toBe(true);

    await jest.advanceTimersByTimeAsync(120_000);
    expect(sources).toHaveLength(1);
  });

  it('stops immediately when the consumer enters terminal', () => {
    const { lifecycle, snapshots, sources } = createHarness();

    lifecycle.start();
    lifecycle.enterTerminal();

    expect(latest(snapshots)).toEqual({ state: 'terminal', label: 'syncing' });
    expect(currentSource(sources).closed).toBe(true);
  });

  it('falls back to lost when the recovery policy throws', async () => {
    const { lifecycle, snapshots, sources } = createHarness({
      recovery: {
        onClosed: () => {
          throw new Error('policy failed');
        },
      },
    });

    lifecycle.start();
    currentSource(sources).emitError(2);
    await settleRecovery();

    expect(latest(snapshots)).toEqual({ state: 'lost', label: 'disconnected' });
  });

  it('treats a failed EventSource construction as a closed transport', async () => {
    const onClosed = jest.fn(() => ({ action: 'reconnect' as const, delayMs: 1_000 }));
    const factory = () => {
      throw new Error('blocked by the browser');
    };
    const { lifecycle, snapshots, sources } = createHarness({
      recovery: { onClosed },
      eventSourceFactory: factory,
    });

    lifecycle.start();
    await settleRecovery();

    expect(sources).toHaveLength(0);
    expect(onClosed).toHaveBeenCalledWith(expect.objectContaining({ closedCount: 1 }));
    expect(latest(snapshots)).toEqual({ state: 'reconnecting', label: 'syncing' });
  });
});

describe('SseLifecycle manual recovery guard', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('refresh cancels the pending retry timer and opens a fresh source', async () => {
    const { lifecycle, snapshots, sources } = createHarness({
      recovery: { onClosed: () => ({ action: 'reconnect', delayMs: 5_000 }) },
    });

    lifecycle.start();
    currentSource(sources).emitError(2);
    await settleRecovery();
    expect(sources).toHaveLength(1);

    lifecycle.refresh();

    expect(sources).toHaveLength(2);
    expect(latest(snapshots)).toEqual({ state: 'reconnecting', label: 'syncing' });

    await jest.advanceTimersByTimeAsync(5_000);
    expect(sources).toHaveLength(2);
  });

  it('keeps the prior disconnected label on refresh until the fresh source opens', async () => {
    const { lifecycle, snapshots, sources } = createHarness({
      recovery: { onClosed: () => ({ action: 'lost' }) },
    });

    lifecycle.start();
    currentSource(sources).emitOpen();
    currentSource(sources).emitError(2);
    await settleRecovery();
    expect(latest(snapshots)).toEqual({ state: 'lost', label: 'disconnected' });

    lifecycle.refresh();

    expect(latest(snapshots)).toEqual({ state: 'reconnecting', label: 'disconnected' });

    currentSource(sources).emitOpen();

    expect(latest(snapshots)).toEqual({ state: 'live', label: 'syncing' });
  });

  it('ignores a stale asynchronous recovery decision after a newer connection opens', async () => {
    let resolveDecision: ((decision: SseRecoveryDecision) => void) | undefined;
    const onClosed = jest.fn(
      () =>
        new Promise<SseRecoveryDecision>((resolve) => {
          resolveDecision = resolve;
        })
    );
    const { lifecycle, snapshots, sources } = createHarness({ recovery: { onClosed } });

    lifecycle.start();
    currentSource(sources).emitError(2);
    await Promise.resolve();

    lifecycle.refresh();
    expect(sources).toHaveLength(2);
    currentSource(sources).emitOpen();
    expect(latest(snapshots)).toEqual({ state: 'live', label: 'syncing' });

    resolveDecision?.({ action: 'reconnect', delayMs: 1_000 });
    await settleRecovery();
    await jest.advanceTimersByTimeAsync(1_000);

    expect(sources).toHaveLength(2);
    expect(latest(snapshots)).toEqual({ state: 'live', label: 'syncing' });
  });

  it('destroy cancels timers and closes the active source', async () => {
    const { lifecycle, sources } = createHarness({
      recovery: { onClosed: () => ({ action: 'reconnect', delayMs: 1_000 }) },
    });

    lifecycle.start();
    currentSource(sources).emitError(2);
    await settleRecovery();

    lifecycle.destroy();
    await jest.advanceTimersByTimeAsync(10_000);

    expect(sources).toHaveLength(1);
    expect(currentSource(sources).closed).toBe(true);
  });
});

describe('SseLifecycle recovery policy open hook', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('notifies the recovery policy when the source opens', () => {
    const onOpen = jest.fn();
    const { lifecycle, sources } = createHarness({
      recovery: { onClosed: () => ({ action: 'lost' }), onOpen },
    });

    lifecycle.start();
    expect(onOpen).not.toHaveBeenCalled();

    currentSource(sources).emitOpen();

    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('still enters live when the policy open hook throws', () => {
    const { lifecycle, snapshots, sources } = createHarness({
      recovery: {
        onClosed: () => ({ action: 'lost' }),
        onOpen: () => {
          throw new Error('policy reset failed');
        },
      },
    });

    lifecycle.start();
    currentSource(sources).emitOpen();

    expect(latest(snapshots)).toEqual({ state: 'live', label: 'syncing' });
  });
});

describe('SseLifecycle immediate recovery', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('closes the active source and runs the recovery policy immediately', async () => {
    const onClosed = jest.fn(() => ({ action: 'reconnect' as const, delayMs: 0 }));
    const { lifecycle, snapshots, sources } = createHarness({ recovery: { onClosed } });

    lifecycle.start();
    currentSource(sources).emitOpen();

    lifecycle.recoverNow();

    expect(currentSource(sources).closed).toBe(true);
    expect(latest(snapshots)).toEqual({ state: 'reconnecting', label: 'syncing' });
    expect(sources).toHaveLength(1);

    await settleRecovery();
    expect(onClosed).toHaveBeenCalledWith(expect.objectContaining({ closedCount: 1 }));

    await jest.advanceTimersByTimeAsync(0);
    expect(sources).toHaveLength(2);
    expect(latest(snapshots)).toEqual({ state: 'reconnecting', label: 'syncing' });
  });

  it('does nothing after terminal or destroy', async () => {
    const onClosed = jest.fn(() => ({ action: 'reconnect' as const, delayMs: 0 }));

    const terminal = createHarness({ recovery: { onClosed } });
    terminal.lifecycle.start();
    currentSource(terminal.sources).emitOpen();
    terminal.lifecycle.enterTerminal();
    terminal.lifecycle.recoverNow();
    await settleRecovery();
    expect(onClosed).not.toHaveBeenCalled();

    const destroyed = createHarness({ recovery: { onClosed } });
    destroyed.lifecycle.start();
    currentSource(destroyed.sources).emitOpen();
    destroyed.lifecycle.destroy();
    destroyed.lifecycle.recoverNow();
    await settleRecovery();
    expect(onClosed).not.toHaveBeenCalled();
  });
});

describe('SseLifecycle event delivery', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  function openHarness() {
    const harness = createHarness();
    harness.lifecycle.start();
    currentSource(harness.sources).emitOpen();
    return harness;
  }

  it('deduplicates exact ids and stale sequences for the same boot id', () => {
    const { sources, events } = openHarness();

    currentSource(sources).emitEvent('TICKET_CALLED', JSON.stringify({ n: 1 }), 'boot.5');
    currentSource(sources).emitEvent('TICKET_CALLED', JSON.stringify({ n: 2 }), 'boot.5');
    currentSource(sources).emitEvent('TICKET_CALLED', JSON.stringify({ n: 3 }), 'boot.4');
    currentSource(sources).emitEvent('TICKET_CALLED', JSON.stringify({ n: 4 }), 'boot.6');

    expect(events.map((event) => event.payload)).toEqual([{ n: 1 }, { n: 4 }]);
    expect(events[1].lastEventId).toBe('boot.6');
    expect(events[1].bootIdChanged).toBe(false);
  });

  it('accepts events from a changed boot id and treats the new epoch as a reset', () => {
    const { sources, events } = openHarness();

    currentSource(sources).emitEvent('TICKET_CALLED', JSON.stringify({ n: 1 }), 'boot.9');
    currentSource(sources).emitEvent('TICKET_CALLED', JSON.stringify({ n: 2 }), 'other.1');

    expect(events).toHaveLength(2);
    expect(events[1].bootIdChanged).toBe(true);
    expect(events[1].isReset).toBe(true);
  });

  it('accepts resets even when their cursor is behind the current sequence', () => {
    const { sources, events } = openHarness();

    currentSource(sources).emitEvent('TICKET_CALLED', JSON.stringify({ n: 1 }), 'boot.9');
    currentSource(sources).emitEvent(
      'INITIAL_DISPLAY',
      JSON.stringify({ eventType: 'INITIAL_DISPLAY', reason: 'REPLAY_GAP' }),
      'boot.3'
    );

    expect(events).toHaveLength(2);
    expect(events[1]).toMatchObject({
      eventName: 'INITIAL_DISPLAY',
      isReset: true,
      resetReason: 'REPLAY_GAP',
      lastEventId: 'boot.3',
    });
  });

  it('detects a reset reason carried by a delta-named frame', () => {
    const { sources, events } = openHarness();

    currentSource(sources).emitEvent(
      'lobby-update',
      JSON.stringify({ eventType: 'TICKET_CALLED', reason: 'WORK_DATE_ROLLOVER' }),
      'boot.1'
    );

    expect(events[0]).toMatchObject({
      eventName: 'lobby-update',
      isReset: true,
      resetReason: 'WORK_DATE_ROLLOVER',
    });
  });

  it('drops malformed JSON without moving the cursor', () => {
    const { sources, events } = openHarness();

    currentSource(sources).emitEvent('TICKET_CALLED', '{not-json', 'boot.9');
    currentSource(sources).emitEvent('TICKET_CALLED', JSON.stringify({ n: 1 }), 'boot.2');

    expect(events).toHaveLength(1);
    expect(events[0].lastEventId).toBe('boot.2');
  });

  it('exposes the raw cursor for ticket reconnect URLs', () => {
    const { lifecycle, sources } = openHarness();

    expect(lifecycle.getCursor()).toBeNull();
    currentSource(sources).emitEvent('TICKET_CALLED', JSON.stringify({ n: 1 }), 'boot.7');

    expect(lifecycle.getCursor()).toBe('boot.7');
  });

  it('ignores events after terminal or destroy', () => {
    const terminal = openHarness();
    terminal.lifecycle.enterTerminal();
    currentSource(terminal.sources).emitEvent('TICKET_CALLED', JSON.stringify({ n: 1 }), 'boot.1');
    expect(terminal.events).toHaveLength(0);

    const destroyed = openHarness();
    destroyed.lifecycle.destroy();
    currentSource(destroyed.sources).emitEvent('TICKET_CALLED', JSON.stringify({ n: 2 }), 'boot.2');
    expect(destroyed.events).toHaveLength(0);
  });
});
