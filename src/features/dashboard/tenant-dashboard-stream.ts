import type {
  SseRecoveryDecision,
  SseRecoveryPolicy,
  SseTimerApi,
  SseTimerHandle,
} from '@/lib/sse/lifecycle';

/** Same-origin BFF route that runs the Tenant Dashboard SSE bootstrap. */
export const TENANT_DASHBOARD_BOOTSTRAP_PATH = '/api/dashboard/overview/bootstrap';

/** Same-origin authenticated Tenant Dashboard stream path (ADR-0002). */
export const TENANT_DASHBOARD_STREAM_PATH = '/api/v1/dashboard/overview/stream';

/** Where a `401` bootstrap response sends the browser when no override is supplied. */
export const DEFAULT_TENANT_DASHBOARD_LOGIN_PATH = '/login';

/** Lower clamp for a backend `Retry-After` hint on a rate-limited bootstrap. */
export const TENANT_DASHBOARD_MIN_RETRY_AFTER_MS = 5_000;

/** Upper clamp for a backend `Retry-After` hint on a rate-limited bootstrap. */
export const TENANT_DASHBOARD_MAX_RETRY_AFTER_MS = 60_000;

/** Named frames the Tenant Dashboard stream can deliver. */
export const TENANT_DASHBOARD_STREAM_EVENT_NAMES = [
  'INITIAL_SNAPSHOT',
  'TICKET_ISSUED',
  'TICKET_SERVING',
  'TICKET_COMPLETED',
  'TICKET_NO_SHOW',
  'APPOINTMENT_CANCELLED',
  'FEEDBACK_SUBMITTED',
  'SESSION_REVOKED',
] as const;

/**
 * Classification of one Tenant Dashboard BFF bootstrap `POST`.
 *
 * `rate-limited` and `unavailable` are surfaced separately so the resilience
 * ticket can add `Retry-After` and backoff handling without changing callers.
 */
export type TenantDashboardBootstrapResult =
  | { outcome: 'ready' }
  | { outcome: 'unauthorized' }
  | { outcome: 'rejected' }
  | { outcome: 'rate-limited'; retryAfterMs?: number }
  | { outcome: 'unavailable'; status?: number };

export type TenantDashboardBootstrap = () => Promise<TenantDashboardBootstrapResult>;

export type TenantDashboardNavigate = (path: string) => void;

/**
 * Parses the backend `Retry-After` header (delta-seconds or HTTP date) and
 * clamps it to the `5 s` to `60 s` range required by ISS-005 §5. A missing,
 * empty, or malformed hint falls back to the five-second minimum.
 */
export function clampTenantDashboardRetryAfter(
  value: string | null,
  nowMs: number = Date.now()
): number {
  const minimumMs = TENANT_DASHBOARD_MIN_RETRY_AFTER_MS;
  if (value === null) {
    return minimumMs;
  }

  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return minimumMs;
  }

  const seconds = Number(trimmed);
  let delayMs: number;
  if (Number.isFinite(seconds)) {
    delayMs = seconds * 1_000;
  } else {
    const timestamp = Date.parse(trimmed);
    delayMs = Number.isNaN(timestamp) ? minimumMs : timestamp - nowMs;
  }

  return Math.min(
    TENANT_DASHBOARD_MAX_RETRY_AFTER_MS,
    Math.max(TENANT_DASHBOARD_MIN_RETRY_AFTER_MS, delayMs)
  );
}

/** Default browser navigation used by the hook and the recovery policy. */
export function defaultTenantDashboardNavigate(path: string): void {
  if (typeof window !== 'undefined') {
    window.location.assign(path);
  }
}

/**
 * Runs the BFF bootstrap and classifies the response. The browser never receives
 * the `streamToken`: the BFF response is `204` and the `nt_stream_session`
 * cookie travels through `Set-Cookie` on this same-origin request.
 */
export async function bootstrapTenantDashboardStream(
  fetchImpl: typeof fetch = fetch
): Promise<TenantDashboardBootstrapResult> {
  let response: Response;
  try {
    response = await fetchImpl(TENANT_DASHBOARD_BOOTSTRAP_PATH, {
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
  } catch {
    return { outcome: 'unavailable' };
  }

  if (response.status >= 200 && response.status < 300) {
    return { outcome: 'ready' };
  }

  if (response.status === 401) {
    return { outcome: 'unauthorized' };
  }

  if (response.status === 429) {
    return {
      outcome: 'rate-limited',
      retryAfterMs: clampTenantDashboardRetryAfter(response.headers.get('retry-after')),
    };
  }

  if (response.status >= 400 && response.status < 500) {
    return { outcome: 'rejected' };
  }

  return { outcome: 'unavailable', status: response.status };
}

export interface TenantDashboardRecoveryOptions {
  loginPath?: string;
  bootstrap?: TenantDashboardBootstrap;
  navigate?: TenantDashboardNavigate;
  timers?: SseTimerApi;
  /**
   * Called after a delayed automatic cycle succeeds. The caller must open or
   * refresh its `EventSource`; stale in-flight cycles never call it.
   */
  onReconnectReady?: () => void;
}

/** One automatic bootstrap cycle: an initial attempt plus its bounded retries. */
export const TENANT_DASHBOARD_NETWORK_RETRY_DELAYS_MS = [1_000, 2_000, 4_000] as const;

/** Maximum automatic bootstrap cycles in one failure episode. */
export const TENANT_DASHBOARD_MAX_BOOTSTRAP_CYCLES = 3;

/** Minimum spacing between automatic bootstrap cycles in one failure episode. */
export const TENANT_DASHBOARD_CYCLE_SPACING_MS = 60_000;

/** Result of one automatic or manual bootstrap cycle. */
export type TenantDashboardBootstrapCycleOutcome =
  | { outcome: 'ready' }
  | { outcome: 'unauthorized' }
  | { outcome: 'rejected' }
  | { outcome: 'exhausted' }
  | { outcome: 'cancelled' };

export interface TenantDashboardRecoveryPolicy extends SseRecoveryPolicy {
  /** Resets the episode budget and invalidates in-flight completions on open. */
  onOpen(): void;
  /** Runs the first automatic cycle for a freshly mounted dashboard. */
  start(): Promise<TenantDashboardBootstrapCycleOutcome>;
  /** Manual `Làm mới`: resets the budget, cancels pending work, and runs one cycle. */
  refresh(): Promise<TenantDashboardBootstrapCycleOutcome>;
  /** Cancels timers and invalidates in-flight completions without running a cycle. */
  reset(): void;
  /** Permanently cancels timers and invalidates in-flight completions. */
  destroy(): void;
}

const defaultTimers: SseTimerApi = {
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (handle) => globalThis.clearTimeout(handle),
};

interface PendingDashboardDelay {
  handle: SseTimerHandle | null;
  settle(completed: boolean): void;
}

/**
 * Tenant Dashboard recovery from ISS-005 §2 and §5:
 *
 * - A `CLOSED` transport or `SESSION_REVOKED` frame runs a bootstrap cycle.
 * - `2XX` reconnects a cold-start source; `401` routes to `loginPath`; `403`
 *   and every other non-`429` `4XX` stops automatic recovery.
 * - `429` honours a clamped `Retry-After` and retries once per cycle.
 * - Network and `5XX` failures run an initial attempt plus `1 s`, `2 s`, and
 *   `4 s` retries.
 * - A failure episode runs at most three automatic cycles. Exhausted first and
 *   second cycles settle to `lost` and wait 60 seconds; an exhausted third
 *   cycle halts until manual `Làm mới`.
 * - Every cycle owns an epoch. `onOpen`, `refresh`, `reset`, and `destroy`
 *   advance the epoch so stale bootstrap completions cannot mutate state.
 */
export function createTenantDashboardRecoveryPolicy({
  loginPath = DEFAULT_TENANT_DASHBOARD_LOGIN_PATH,
  bootstrap = bootstrapTenantDashboardStream,
  navigate = defaultTenantDashboardNavigate,
  timers = defaultTimers,
  onReconnectReady,
}: TenantDashboardRecoveryOptions = {}): TenantDashboardRecoveryPolicy {
  let epoch = 0;
  let cyclesStarted = 0;
  let awaitingOpen = false;
  let halted = false;
  let automaticTimer: SseTimerHandle | null = null;
  const pendingDelays = new Set<PendingDashboardDelay>();

  const wait = (delayMs: number): Promise<boolean> =>
    new Promise((resolve) => {
      const pending: PendingDashboardDelay = {
        handle: null,
        settle: (completed) => {
          pendingDelays.delete(pending);
          resolve(completed);
        },
      };
      pending.handle = timers.setTimeout(() => {
        pending.handle = null;
        pending.settle(true);
      }, delayMs);
      pendingDelays.add(pending);
    });

  const cancelDelays = (): void => {
    for (const pending of [...pendingDelays]) {
      if (pending.handle !== null) {
        timers.clearTimeout(pending.handle);
      }
      pending.settle(false);
    }
  };

  const clearAutomaticTimer = (): void => {
    if (automaticTimer !== null) {
      timers.clearTimeout(automaticTimer);
      automaticTimer = null;
    }
  };

  const scheduleAutomaticCycle = (): void => {
    clearAutomaticTimer();
    const scheduledEpoch = epoch;
    automaticTimer = timers.setTimeout(() => {
      automaticTimer = null;
      void runAutomaticCycle(scheduledEpoch);
    }, TENANT_DASHBOARD_CYCLE_SPACING_MS);
  };

  const settleLostAndScheduleNext = (): SseRecoveryDecision => {
    awaitingOpen = false;
    if (cyclesStarted >= TENANT_DASHBOARD_MAX_BOOTSTRAP_CYCLES) {
      halted = true;
      return { action: 'lost' };
    }

    scheduleAutomaticCycle();
    return { action: 'lost' };
  };

  const runNetworkCycle = async (): Promise<TenantDashboardBootstrapCycleOutcome> => {
    const cycleEpoch = epoch;
    let networkRetryIndex = 0;
    let rateLimitRetryUsed = false;

    for (;;) {
      let result: TenantDashboardBootstrapResult;
      try {
        result = await bootstrap();
      } catch {
        result = { outcome: 'unavailable' };
      }

      if (cycleEpoch !== epoch) {
        return { outcome: 'cancelled' };
      }

      switch (result.outcome) {
        case 'ready':
          return { outcome: 'ready' };
        case 'unauthorized':
          return { outcome: 'unauthorized' };
        case 'rejected':
          return { outcome: 'rejected' };
        case 'rate-limited':
          if (rateLimitRetryUsed) {
            return { outcome: 'exhausted' };
          }
          rateLimitRetryUsed = true;
          if (!(await wait(result.retryAfterMs ?? TENANT_DASHBOARD_MIN_RETRY_AFTER_MS))) {
            return { outcome: 'cancelled' };
          }
          break;
        case 'unavailable': {
          const delayMs = TENANT_DASHBOARD_NETWORK_RETRY_DELAYS_MS[networkRetryIndex];
          if (delayMs === undefined) {
            return { outcome: 'exhausted' };
          }
          networkRetryIndex += 1;
          if (!(await wait(delayMs))) {
            return { outcome: 'cancelled' };
          }
          break;
        }
      }
    }
  };

  const runOwnedCycle = async (): Promise<TenantDashboardBootstrapCycleOutcome> => {
    cyclesStarted += 1;
    const cycleEpoch = epoch;
    const outcome = await runNetworkCycle();
    if (cycleEpoch !== epoch) {
      return { outcome: 'cancelled' };
    }

    switch (outcome.outcome) {
      case 'ready':
        awaitingOpen = true;
        return outcome;
      case 'unauthorized':
        halted = true;
        navigate(loginPath);
        return outcome;
      case 'rejected':
        halted = true;
        return outcome;
      case 'exhausted':
        settleLostAndScheduleNext();
        return outcome;
      case 'cancelled':
        return outcome;
    }
  };

  const runAutomaticCycle = async (scheduledEpoch: number): Promise<void> => {
    if (halted || scheduledEpoch !== epoch) {
      return;
    }

    cyclesStarted += 1;
    const outcome = await runNetworkCycle();
    if (scheduledEpoch !== epoch) {
      return;
    }

    switch (outcome.outcome) {
      case 'ready':
        awaitingOpen = true;
        onReconnectReady?.();
        return;
      case 'unauthorized':
        halted = true;
        navigate(loginPath);
        return;
      case 'rejected':
        halted = true;
        return;
      case 'exhausted':
        if (cyclesStarted >= TENANT_DASHBOARD_MAX_BOOTSTRAP_CYCLES) {
          halted = true;
        } else {
          scheduleAutomaticCycle();
        }
        return;
      case 'cancelled':
        return;
    }
  };

  const reset = (): void => {
    epoch += 1;
    cyclesStarted = 0;
    awaitingOpen = false;
    halted = false;
    clearAutomaticTimer();
    cancelDelays();
  };

  return {
    async onClosed(): Promise<SseRecoveryDecision> {
      if (halted) {
        return { action: 'lost' };
      }

      if (awaitingOpen) {
        return settleLostAndScheduleNext();
      }

      if (cyclesStarted >= TENANT_DASHBOARD_MAX_BOOTSTRAP_CYCLES) {
        halted = true;
        return { action: 'lost' };
      }

      cyclesStarted += 1;
      const cycleEpoch = epoch;
      const outcome = await runNetworkCycle();
      if (cycleEpoch !== epoch) {
        return { action: 'lost' };
      }

      switch (outcome.outcome) {
        case 'ready':
          awaitingOpen = true;
          return { action: 'reconnect', delayMs: 0 };
        case 'unauthorized':
          halted = true;
          navigate(loginPath);
          return { action: 'lost' };
        case 'rejected':
          halted = true;
          return { action: 'lost' };
        case 'exhausted':
          return settleLostAndScheduleNext();
        case 'cancelled':
          return { action: 'lost' };
      }
    },

    onOpen: reset,

    async start(): Promise<TenantDashboardBootstrapCycleOutcome> {
      if (halted) {
        return { outcome: 'cancelled' };
      }

      return runOwnedCycle();
    },

    async refresh(): Promise<TenantDashboardBootstrapCycleOutcome> {
      reset();
      return runOwnedCycle();
    },

    reset,

    destroy(): void {
      epoch += 1;
      awaitingOpen = false;
      halted = true;
      clearAutomaticTimer();
      cancelDelays();
    },
  };
}
