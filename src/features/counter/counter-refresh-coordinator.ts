import { computeServerClockOffsetMs } from '@/lib/bff/server-clock';

import { readCounterErrorInfo } from './counter-queue-view';
import type { CounterService, CounterSnapshot } from './counter-snapshot.schema';

export const COUNTER_REFRESH_INTERVAL_SECONDS = 10;

const DEFAULT_SNAPSHOT_ERROR = 'Không thể tải bảng điều phối. Vui lòng thử lại.';
const DEFAULT_SERVICES_ERROR = 'Không thể tải danh mục dịch vụ. Vui lòng thử lại.';
const TICK_INTERVAL_MS = 1_000;

export interface CounterRefreshState {
  snapshot: CounterSnapshot | null;
  services: CounterService[];
  servicesError: string | null;
  isRefreshing: boolean;
  isMutationInFlight: boolean;
  error: string | null;
  sessionExpired: boolean;
  countdownSeconds: number;
  serverClockOffsetMs: number | null;
}

export const INITIAL_COUNTER_REFRESH_STATE: CounterRefreshState = {
  snapshot: null,
  services: [],
  servicesError: null,
  isRefreshing: false,
  isMutationInFlight: false,
  error: null,
  sessionExpired: false,
  countdownSeconds: COUNTER_REFRESH_INTERVAL_SECONDS,
  serverClockOffsetMs: null,
};

export interface CounterSnapshotFetchInput {
  serviceId: string | null;
  signal: AbortSignal;
}

export interface CounterSnapshotCoordinatorOptions {
  serviceId?: string | null;
  fetchSnapshot: (input: CounterSnapshotFetchInput) => Promise<CounterSnapshot>;
  fetchServices: (input: { signal: AbortSignal }) => Promise<CounterService[]>;
  document?: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;
  window?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  now?: () => number;
  onChange?: (state: CounterRefreshState) => void;
}

function resolveErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

/**
 * Shared 10-second Counter snapshot refresh coordinator.
 *
 * Fetches `board`, `appointments`, and `tickets` together while the tab is
 * visible, pauses on hidden, refetches on focus and after mutations, suspends
 * the countdown while a mutation is in flight, and exposes a manual refresh
 * that resets the 10-second timer. Service metadata is cached separately.
 */
export class CounterSnapshotCoordinator {
  private readonly fetchSnapshot: CounterSnapshotCoordinatorOptions['fetchSnapshot'];
  private readonly fetchServices: CounterSnapshotCoordinatorOptions['fetchServices'];
  private readonly documentTarget: CounterSnapshotCoordinatorOptions['document'];
  private readonly windowTarget: CounterSnapshotCoordinatorOptions['window'];
  private readonly now: () => number;
  private readonly onChange?: (state: CounterRefreshState) => void;
  private readonly intervalSeconds = COUNTER_REFRESH_INTERVAL_SECONDS;

  private active = false;
  private serviceId: string | null;
  private snapshot: CounterSnapshot | null = null;
  private services: CounterService[] = [];
  private servicesError: string | null = null;
  private isRefreshing = false;
  private error: string | null = null;
  private sessionExpired = false;
  private countdownSeconds = COUNTER_REFRESH_INTERVAL_SECONDS;
  private serverClockOffsetMs: number | null = null;
  private mutationsInFlight = 0;
  private pendingRefresh = false;
  private tickTimer: ReturnType<typeof setTimeout> | null = null;
  private snapshotController: AbortController | null = null;
  private servicesController: AbortController | null = null;

  constructor(options: CounterSnapshotCoordinatorOptions) {
    this.fetchSnapshot = options.fetchSnapshot;
    this.fetchServices = options.fetchServices;
    this.documentTarget =
      options.document ?? (typeof document === 'undefined' ? undefined : document);
    this.windowTarget = options.window ?? (typeof window === 'undefined' ? undefined : window);
    this.now = options.now ?? (() => Date.now());
    this.onChange = options.onChange;
    this.serviceId = options.serviceId ?? null;
  }

  start(): void {
    if (this.active) {
      return;
    }

    this.active = true;
    this.attachListeners();
    this.emit();
    if (this.isVisible()) {
      this.refresh();
    }
    void this.loadServices();
  }

  stop(): void {
    if (!this.active) {
      return;
    }

    this.active = false;
    this.clearTimer();
    this.detachListeners();
    this.pendingRefresh = false;
    if (this.snapshotController) {
      const controller = this.snapshotController;
      this.snapshotController = null;
      controller.abort();
    }
    if (this.servicesController) {
      const controller = this.servicesController;
      this.servicesController = null;
      controller.abort();
    }
  }

  setServiceId(serviceId: string | null): void {
    const normalized = serviceId?.trim() || null;
    if (normalized === this.serviceId) {
      return;
    }

    this.serviceId = normalized;
    this.snapshot = null;
    this.serverClockOffsetMs = null;
    this.error = null;
    if (this.snapshotController) {
      const controller = this.snapshotController;
      this.snapshotController = null;
      this.isRefreshing = false;
      controller.abort();
    }
    this.emit();
    if (!this.active || this.sessionExpired) {
      return;
    }
    this.refresh({ ensureFresh: true });
  }

  markSessionExpired(): void {
    this.sessionExpired = true;
    this.clearTimer();
    this.pendingRefresh = false;
    if (this.active) {
      this.emit();
    }
  }

  refresh(options: { ensureFresh?: boolean } = {}): void {
    if (!this.active) {
      return;
    }

    if (this.mutationsInFlight > 0) {
      if (options.ensureFresh) {
        this.pendingRefresh = true;
      }
      return;
    }

    const wasSessionExpired = this.sessionExpired;
    if (wasSessionExpired) {
      this.sessionExpired = false;
      this.error = null;
    }

    this.countdownSeconds = this.intervalSeconds;
    this.emit();
    if (this.servicesError !== null || (wasSessionExpired && this.services.length === 0)) {
      void this.loadServices();
    }
    if (!this.isVisible()) {
      return;
    }
    this.startTimer();
    if (this.snapshotController) {
      if (options.ensureFresh) {
        this.pendingRefresh = true;
      }
      return;
    }
    void this.loadSnapshot();
  }

  beginMutation(): void {
    this.mutationsInFlight += 1;
    this.clearTimer();
    this.emit();
  }

  endMutation(): void {
    if (this.mutationsInFlight === 0) {
      return;
    }

    this.mutationsInFlight -= 1;
    this.emit();
    if (this.mutationsInFlight > 0) {
      return;
    }
    if (this.active && !this.sessionExpired) {
      this.refresh({ ensureFresh: true });
    }
  }

  async runMutation<T>(task: () => Promise<T>): Promise<T> {
    this.beginMutation();
    try {
      return await task();
    } finally {
      this.endMutation();
    }
  }

  getState(): CounterRefreshState {
    return {
      snapshot: this.snapshot,
      services: this.services,
      servicesError: this.servicesError,
      isRefreshing: this.isRefreshing,
      isMutationInFlight: this.mutationsInFlight > 0,
      error: this.error,
      sessionExpired: this.sessionExpired,
      countdownSeconds: this.countdownSeconds,
      serverClockOffsetMs: this.serverClockOffsetMs,
    };
  }

  private isVisible(): boolean {
    return this.documentTarget ? this.documentTarget.visibilityState === 'visible' : true;
  }

  private attachListeners(): void {
    this.documentTarget?.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.windowTarget?.addEventListener('focus', this.handleWindowFocus);
  }

  private detachListeners(): void {
    this.documentTarget?.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.windowTarget?.removeEventListener('focus', this.handleWindowFocus);
  }

  private readonly handleVisibilityChange = (): void => {
    if (!this.active || this.sessionExpired) {
      return;
    }
    if (!this.isVisible()) {
      this.clearTimer();
      return;
    }
    if (this.mutationsInFlight === 0) {
      this.refresh();
    }
  };

  private readonly handleWindowFocus = (): void => {
    if (!this.active || this.sessionExpired || !this.isVisible() || this.mutationsInFlight > 0) {
      return;
    }
    this.refresh();
  };

  private clearTimer(): void {
    if (this.tickTimer !== null) {
      clearTimeout(this.tickTimer);
      this.tickTimer = null;
    }
  }

  private startTimer(): void {
    if (this.tickTimer !== null) {
      return;
    }
    if (!this.active || this.sessionExpired || this.mutationsInFlight > 0 || !this.isVisible()) {
      return;
    }
    this.tickTimer = setTimeout(() => this.handleTick(), TICK_INTERVAL_MS);
  }

  private handleTick(): void {
    this.tickTimer = null;
    if (!this.active || this.sessionExpired || this.mutationsInFlight > 0 || !this.isVisible()) {
      return;
    }

    if (this.countdownSeconds <= 1) {
      this.countdownSeconds = this.intervalSeconds;
      this.emit();
      this.startTimer();
      void this.loadSnapshot();
      return;
    }

    this.countdownSeconds -= 1;
    this.emit();
    this.startTimer();
  }

  private async loadSnapshot(): Promise<void> {
    if (!this.active || !this.isVisible() || this.mutationsInFlight > 0) {
      return;
    }
    if (this.snapshotController) {
      return;
    }

    this.pendingRefresh = false;
    const controller = new AbortController();
    this.snapshotController = controller;
    this.isRefreshing = true;
    this.emit();

    try {
      const snapshot = await this.fetchSnapshot({
        serviceId: this.serviceId,
        signal: controller.signal,
      });
      if (!this.active || controller.signal.aborted || this.snapshotController !== controller) {
        return;
      }
      this.snapshot = snapshot;
      this.serverClockOffsetMs = computeServerClockOffsetMs(snapshot.serverTimeUtc, this.now());
      this.error = null;
    } catch (error) {
      if (!this.active || controller.signal.aborted || this.snapshotController !== controller) {
        return;
      }
      if (readCounterErrorInfo(error)?.status === 401) {
        this.sessionExpired = true;
        this.clearTimer();
        this.pendingRefresh = false;
      }
      this.error = resolveErrorMessage(error, DEFAULT_SNAPSHOT_ERROR);
    } finally {
      if (this.snapshotController === controller) {
        this.snapshotController = null;
        this.isRefreshing = false;
        if (this.active) {
          this.emit();
        }
        if (
          this.active &&
          !this.sessionExpired &&
          this.pendingRefresh &&
          this.mutationsInFlight === 0 &&
          this.isVisible()
        ) {
          this.pendingRefresh = false;
          void this.loadSnapshot();
        }
      }
    }
  }

  private async loadServices(): Promise<void> {
    if (!this.active || this.servicesController) {
      return;
    }

    const controller = new AbortController();
    this.servicesController = controller;

    try {
      const services = await this.fetchServices({ signal: controller.signal });
      if (!this.active || controller.signal.aborted || this.servicesController !== controller) {
        return;
      }
      this.services = services;
      this.servicesError = null;
    } catch (error) {
      if (!this.active || controller.signal.aborted || this.servicesController !== controller) {
        return;
      }
      if (readCounterErrorInfo(error)?.status === 401) {
        this.sessionExpired = true;
        this.clearTimer();
        this.pendingRefresh = false;
      }
      this.servicesError = resolveErrorMessage(error, DEFAULT_SERVICES_ERROR);
    } finally {
      if (this.servicesController === controller) {
        this.servicesController = null;
        if (this.active) {
          this.emit();
        }
      }
    }
  }

  private emit(): void {
    this.onChange?.(this.getState());
  }
}
