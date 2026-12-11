import type { SseEventSourceLike } from '@/lib/sse/lifecycle';

/**
 * Deterministic `EventSource` double for engine tests. It implements the
 * narrow surface the lifecycle engine uses and lets tests drive open, error,
 * and named-event frames in order.
 */
export class MockEventSource implements SseEventSourceLike {
  readyState = 0;
  closed = false;
  private readonly listeners = new Map<string, Set<(event: Event) => void>>();

  constructor(
    readonly url: string,
    readonly withCredentials: boolean
  ) {}

  close(): void {
    this.closed = true;
    this.readyState = 2;
  }

  addEventListener(type: string, listener: (event: Event) => void): void {
    const listeners = this.listeners.get(type) ?? new Set<(event: Event) => void>();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type: string, listener: (event: Event) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  emitOpen(): void {
    this.readyState = 1;
    this.dispatch(new Event('open'));
  }

  emitError(readyState: number): void {
    this.readyState = readyState;
    this.dispatch(new Event('error'));
  }

  emitEvent(name: string, data: string, lastEventId = ''): void {
    this.dispatch(new MessageEvent(name, { data, lastEventId }));
  }

  private dispatch(event: Event): void {
    const listeners = this.listeners.get(event.type);
    if (!listeners) {
      return;
    }
    for (const listener of [...listeners]) {
      listener(event);
    }
  }
}

export interface MockEventSourceHarness {
  readonly sources: MockEventSource[];
  readonly factory: (url: string, withCredentials: boolean) => SseEventSourceLike;
}

/** Creates a factory that records every EventSource created by an engine. */
export function createMockEventSourceHarness(): MockEventSourceHarness {
  const sources: MockEventSource[] = [];

  return {
    sources,
    factory: (url, withCredentials) => {
      const source = new MockEventSource(url, withCredentials);
      sources.push(source);
      return source;
    },
  };
}
