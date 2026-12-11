import { didBootIdChange, parseSseCursor, shouldDropSseEvent, type SseCursor } from './cursor';
import { resolveSseResetReason, type SseResetEventType } from './reset-events';
import type { SseConnectionSnapshot, SseConnectionState, SseStatusLabel } from './types';

export type { SseConnectionSnapshot, SseConnectionState, SseStatusLabel } from './types';
export { INITIAL_SSE_CONNECTION_SNAPSHOT, LOST_SSE_CONNECTION_SNAPSHOT } from './types';

/** Five-second grace before a transient error may render the disconnected badge. */
export const SSE_GRACE_PERIOD_MS = 5_000;

const EVENT_SOURCE_CLOSED = 2;

/**
 * The subset of native `EventSource` the lifecycle engine drives. Keeping this
 * narrow lets tests supply a deterministic double.
 */
export interface SseEventSourceLike {
  readonly readyState: number;
  close(): void;
  addEventListener(type: string, listener: (event: Event) => void): void;
  removeEventListener(type: string, listener: (event: Event) => void): void;
}

export type SseEventSourceFactory = (url: string, withCredentials: boolean) => SseEventSourceLike;

export type SseTimerHandle = ReturnType<typeof globalThis.setTimeout>;

export interface SseTimerApi {
  setTimeout(callback: () => void, delayMs: number): SseTimerHandle;
  clearTimeout(handle: SseTimerHandle): void;
}

export interface SseLifecycleEvent {
  eventName: string;
  payload: unknown;
  lastEventId: string;
  cursor: SseCursor | null;
  isReset: boolean;
  resetReason: SseResetEventType | null;
  bootIdChanged: boolean;
}

export interface SseRecoveryContext {
  closedCount: number;
  cursor: string | null;
  url: string;
}

export type SseRecoveryDecision =
  | { action: 'reconnect'; delayMs: number; url?: string }
  | { action: 'lost'; retryDelayMs?: number }
  | { action: 'terminal' };

/**
 * Route-specific recovery. `onClosed` runs only when the native source reaches
 * `CLOSED`; `CONNECTING` errors stay on the browser's native retry. `onOpen`
 * lets a route policy reset its own retry budget on every successful open.
 */
export interface SseRecoveryPolicy {
  onClosed(context: SseRecoveryContext): SseRecoveryDecision | Promise<SseRecoveryDecision>;
  onOpen?(): void;
}

export interface SseLifecycleOptions {
  url: string;
  eventNames: readonly string[];
  recovery: SseRecoveryPolicy;
  withCredentials?: boolean;
  gracePeriodMs?: number;
  eventSourceFactory?: SseEventSourceFactory;
  timers?: SseTimerApi;
  onStateChange?: (snapshot: SseConnectionSnapshot) => void;
  onEvent?: (event: SseLifecycleEvent) => void;
}

const defaultTimers: SseTimerApi = {
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (handle) => globalThis.clearTimeout(handle),
};

function createNativeEventSource(url: string, withCredentials: boolean): SseEventSourceLike {
  return new EventSource(url, { withCredentials });
}

function readMessageEvent(event: Event): { data: string; lastEventId: string } | null {
  if (!('data' in event) || typeof event.data !== 'string') {
    return null;
  }

  return {
    data: event.data,
    lastEventId:
      'lastEventId' in event && typeof event.lastEventId === 'string' ? event.lastEventId : '',
  };
}

/**
 * Framework-agnostic lifecycle engine for one same-origin native `EventSource`.
 * It owns the connection, the four internal states, the two-label badge, the
 * five-second grace timer, cursor deduplication, and reset classification.
 */
export class SseLifecycle {
  private readonly url: string;
  private readonly eventNames: readonly string[];
  private readonly recovery: SseRecoveryPolicy;
  private readonly withCredentials: boolean;
  private readonly gracePeriodMs: number;
  private readonly eventSourceFactory: SseEventSourceFactory;
  private readonly timers: SseTimerApi;
  private readonly onStateChange?: (snapshot: SseConnectionSnapshot) => void;
  private readonly onEvent?: (event: SseLifecycleEvent) => void;

  private source: SseEventSourceLike | null = null;
  private state: SseConnectionState = 'reconnecting';
  private label: SseStatusLabel = 'syncing';
  private cursor: SseCursor | null = null;
  private cursorRaw: string | null = null;
  private graceTimer: SseTimerHandle | null = null;
  private graceElapsed = false;
  private reconnectTimer: SseTimerHandle | null = null;
  private closedCount = 0;
  private generation = 0;
  private recoveryPending = false;
  private started = false;
  private destroyed = false;
  private lastEmitted = '';

  constructor(options: SseLifecycleOptions) {
    this.url = options.url;
    this.eventNames = options.eventNames;
    this.recovery = options.recovery;
    this.withCredentials = options.withCredentials ?? false;
    this.gracePeriodMs = options.gracePeriodMs ?? SSE_GRACE_PERIOD_MS;
    this.eventSourceFactory = options.eventSourceFactory ?? createNativeEventSource;
    this.timers = options.timers ?? defaultTimers;
    this.onStateChange = options.onStateChange;
    this.onEvent = options.onEvent;
  }

  /** Opens the first connection. Calling it again is a no-op. */
  start(): void {
    if (this.started || this.destroyed) {
      return;
    }

    this.started = true;
    this.state = 'reconnecting';
    this.label = 'syncing';
    this.graceElapsed = false;
    this.emitState();
    this.connect(this.url);
  }

  /**
   * Manual recovery: resets retry bookkeeping, cancels pending timers, and
   * opens a fresh connection. Async recovery decisions from the old connection
   * are invalidated by the generation guard. The badge keeps its prior label
   * until the fresh source opens; only `onopen` may announce `Đang đồng bộ`.
   * Surfaces whose lost state lives outside the engine pass that prior label.
   */
  refresh(priorLabel: SseStatusLabel = this.label): void {
    if (this.destroyed) {
      return;
    }

    this.started = true;
    this.generation += 1;
    this.clearGraceTimer();
    this.clearReconnectTimer();
    this.closedCount = 0;
    this.graceElapsed = false;
    this.recoveryPending = false;
    this.label = priorLabel;
    this.closeSource();
    this.setState('reconnecting');
    this.connect(this.url);
  }

  /** Stops the stream permanently because the surface reached a final state. */
  enterTerminal(): void {
    if (this.destroyed || this.state === 'terminal') {
      return;
    }

    this.generation += 1;
    this.clearGraceTimer();
    this.clearReconnectTimer();
    this.closeSource();
    this.setState('terminal');
  }

  /**
   * Treats a server-side session revocation like a closed transport: closes the
   * active source and runs the route recovery policy without waiting for a
   * browser `error` event. A later `onopen` or `refresh` invalidates any
   * in-flight recovery decision through the generation guard.
   */
  recoverNow(): void {
    if (this.destroyed || this.state === 'terminal') {
      return;
    }

    this.generation += 1;
    this.closedCount += 1;
    this.closeSource();
    this.beginErrorEpisode();
    void this.runRecovery();
  }

  /** Tears down the connection and every pending timer. */
  destroy(): void {
    if (this.destroyed) {
      return;
    }

    this.destroyed = true;
    this.generation += 1;
    this.clearGraceTimer();
    this.clearReconnectTimer();
    this.closeSource();
  }

  getState(): SseConnectionState {
    return this.state;
  }

  getLabel(): SseStatusLabel {
    return this.label;
  }

  getSnapshot(): SseConnectionSnapshot {
    return { state: this.state, label: this.label };
  }

  /** The raw `lastEventId` to append to a ticket reconnect URL. */
  getCursor(): string | null {
    return this.cursorRaw;
  }

  private connect(url: string): void {
    if (this.destroyed) {
      return;
    }

    this.closeSource();

    let source: SseEventSourceLike;
    try {
      source = this.eventSourceFactory(url, this.withCredentials);
    } catch {
      this.handleClosedTransport();
      return;
    }

    this.source = source;
    source.addEventListener('open', () => this.handleOpen(source));
    source.addEventListener('error', () => this.handleError(source));
    for (const eventName of this.eventNames) {
      source.addEventListener(eventName, (event) => this.handleNamedEvent(eventName, event));
    }
  }

  private handleOpen(source: SseEventSourceLike): void {
    if (this.destroyed || this.state === 'terminal' || source !== this.source) {
      return;
    }

    this.generation += 1;
    this.closedCount = 0;
    this.graceElapsed = false;
    this.label = 'syncing';
    this.clearGraceTimer();
    this.clearReconnectTimer();
    this.notifyRecoveryOpen();
    this.setState('live');
  }

  private notifyRecoveryOpen(): void {
    try {
      this.recovery.onOpen?.();
    } catch {
      // A route policy reset must never prevent the live connection.
    }
  }

  private handleError(source: SseEventSourceLike): void {
    if (this.destroyed || this.state === 'terminal' || source !== this.source) {
      return;
    }

    this.beginErrorEpisode();

    if (source.readyState !== EVENT_SOURCE_CLOSED) {
      return;
    }

    this.closedCount += 1;
    this.closeSource();
    this.setState(this.state === 'lost' ? 'lost' : 'reconnecting');
    void this.runRecovery();
  }

  /** A failed source construction behaves like a closed transport. */
  private handleClosedTransport(): void {
    this.beginErrorEpisode();
    this.closedCount += 1;
    this.setState(this.state === 'lost' ? 'lost' : 'reconnecting');
    void this.runRecovery();
  }

  private beginErrorEpisode(): void {
    if (this.graceTimer === null && !this.graceElapsed) {
      this.graceTimer = this.timers.setTimeout(() => {
        this.graceTimer = null;
        this.graceElapsed = true;
        if (this.state !== 'live' && this.state !== 'terminal') {
          this.label = 'disconnected';
          this.emitState();
        }
      }, this.gracePeriodMs);
    }

    if (this.state !== 'lost' && this.state !== 'terminal') {
      this.setState('reconnecting');
    }
  }

  private async runRecovery(): Promise<void> {
    if (this.recoveryPending) {
      return;
    }

    this.recoveryPending = true;
    const generation = this.generation;
    let decision: SseRecoveryDecision;

    try {
      decision = await this.recovery.onClosed({
        closedCount: this.closedCount,
        cursor: this.cursorRaw,
        url: this.url,
      });
    } catch {
      decision = { action: 'lost' };
    } finally {
      this.recoveryPending = false;
    }

    if (this.destroyed || this.state === 'terminal' || generation !== this.generation) {
      return;
    }

    this.applyRecoveryDecision(decision);
  }

  private applyRecoveryDecision(decision: SseRecoveryDecision): void {
    switch (decision.action) {
      case 'terminal':
        this.enterTerminal();
        return;
      case 'lost':
        this.clearGraceTimer();
        this.graceElapsed = true;
        this.label = 'disconnected';
        this.setState('lost');
        if (decision.retryDelayMs !== undefined && decision.retryDelayMs > 0) {
          this.scheduleReconnect(decision.retryDelayMs, this.url);
        }
        return;
      case 'reconnect':
        if (this.state !== 'lost') {
          this.setState('reconnecting');
        }
        this.scheduleReconnect(decision.delayMs, decision.url ?? this.url);
        return;
    }
  }

  private scheduleReconnect(delayMs: number, url: string): void {
    this.clearReconnectTimer();
    this.reconnectTimer = this.timers.setTimeout(
      () => {
        this.reconnectTimer = null;
        if (this.destroyed || this.state === 'terminal') {
          return;
        }
        this.connect(url);
      },
      Math.max(0, delayMs)
    );
  }

  private handleNamedEvent(eventName: string, event: Event): void {
    if (this.destroyed || this.state === 'terminal') {
      return;
    }

    const message = readMessageEvent(event);
    if (!message) {
      return;
    }

    let payload: unknown = null;
    if (message.data.length > 0) {
      try {
        payload = JSON.parse(message.data);
      } catch {
        return;
      }
    }

    const resetReason = resolveSseResetReason(eventName, payload);
    const incomingCursorRaw = message.lastEventId.length > 0 ? message.lastEventId : null;
    const bootIdChanged = didBootIdChange(this.cursor, incomingCursorRaw);
    const isReset = resetReason !== null || bootIdChanged;

    if (!isReset && shouldDropSseEvent(this.cursor, incomingCursorRaw)) {
      return;
    }

    if (incomingCursorRaw) {
      this.cursorRaw = incomingCursorRaw;
      this.cursor = parseSseCursor(incomingCursorRaw);
    }

    this.onEvent?.({
      eventName,
      payload,
      lastEventId: message.lastEventId,
      cursor: this.cursor,
      isReset,
      resetReason,
      bootIdChanged,
    });
  }

  private setState(state: SseConnectionState): void {
    this.state = state;
    this.emitState();
  }

  private emitState(): void {
    const snapshot: SseConnectionSnapshot = { state: this.state, label: this.label };
    const key = `${snapshot.state}:${snapshot.label}`;
    if (key === this.lastEmitted) {
      return;
    }

    this.lastEmitted = key;
    this.onStateChange?.(snapshot);
  }

  private clearGraceTimer(): void {
    if (this.graceTimer !== null) {
      this.timers.clearTimeout(this.graceTimer);
      this.graceTimer = null;
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      this.timers.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private closeSource(): void {
    const source = this.source;
    this.source = null;
    source?.close();
  }
}
