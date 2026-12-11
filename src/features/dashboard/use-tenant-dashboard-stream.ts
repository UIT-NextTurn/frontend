'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import {
  INITIAL_SSE_CONNECTION_SNAPSHOT,
  LOST_SSE_CONNECTION_SNAPSHOT,
  SseLifecycle,
  type SseConnectionSnapshot,
  type SseEventSourceFactory,
  type SseLifecycleEvent,
  type SseStatusLabel,
  type SseTimerApi,
} from '@/lib/sse/lifecycle';

import {
  DEFAULT_TENANT_DASHBOARD_LOGIN_PATH,
  TENANT_DASHBOARD_STREAM_EVENT_NAMES,
  TENANT_DASHBOARD_STREAM_PATH,
  bootstrapTenantDashboardStream,
  createTenantDashboardRecoveryPolicy,
  defaultTenantDashboardNavigate,
  type TenantDashboardBootstrap,
  type TenantDashboardBootstrapResult,
  type TenantDashboardNavigate,
  type TenantDashboardRecoveryPolicy,
} from './tenant-dashboard-stream';

export interface UseTenantDashboardStreamOptions {
  enabled?: boolean;
  loginPath?: string;
  bootstrap?: TenantDashboardBootstrap;
  navigate?: TenantDashboardNavigate;
  eventSourceFactory?: SseEventSourceFactory;
  timers?: SseTimerApi;
  gracePeriodMs?: number;
}

export interface TenantDashboardStreamResult extends SseConnectionSnapshot {
  lastEvent: SseLifecycleEvent | null;
  /** Manual `Làm mới`: resets the recovery budget and runs a fresh bootstrap cycle. */
  refresh: () => void;
}

interface TenantDashboardHookState {
  connection: SseConnectionSnapshot;
  lastEvent: SseLifecycleEvent | null;
}

function createInitialState(): TenantDashboardHookState {
  return {
    connection: INITIAL_SSE_CONNECTION_SNAPSHOT,
    lastEvent: null,
  };
}

/**
 * Runs the authenticated Tenant Dashboard stream:
 *
 * 1. Bootstrap the BFF session cookie; the browser never sees the `streamToken`.
 * 2. Open one same-origin `EventSource` with `withCredentials: true`.
 * 3. On native `CLOSED` or `SESSION_REVOKED`, run the dashboard bootstrap-cycle
 *    policy: `2XX` reopens, `401` routes to `loginPath`, `403` stops recovery,
 *    `429` honours a clamped `Retry-After`, and network or `5XX` failures walk
 *    `1 s`, `2 s`, and `4 s` before settling to `lost`.
 * 4. At most three automatic cycles run per failure episode. `onopen` and
 *    manual `Làm mới` reset the budget and invalidate stale completions.
 */
export function useTenantDashboardStream({
  enabled = true,
  loginPath = DEFAULT_TENANT_DASHBOARD_LOGIN_PATH,
  bootstrap = bootstrapTenantDashboardStream,
  navigate = defaultTenantDashboardNavigate,
  eventSourceFactory,
  timers,
  gracePeriodMs,
}: UseTenantDashboardStreamOptions = {}): TenantDashboardStreamResult {
  const [state, setState] = useState<TenantDashboardHookState>(createInitialState);
  const bootstrapRef = useRef(bootstrap);
  const navigateRef = useRef(navigate);
  const policyRef = useRef<TenantDashboardRecoveryPolicy | null>(null);
  const openStreamRef = useRef<((priorLabel?: SseStatusLabel) => void) | null>(null);

  useEffect(() => {
    bootstrapRef.current = bootstrap;
    navigateRef.current = navigate;
  });

  useEffect(() => {
    if (!enabled) {
      return;
    }

    let cancelled = false;

    const runBootstrap = (): Promise<TenantDashboardBootstrapResult> => bootstrapRef.current();

    function openStream(priorLabel?: SseStatusLabel): void {
      if (cancelled) {
        return;
      }

      lifecycle.refresh(priorLabel);
    }

    const policy = createTenantDashboardRecoveryPolicy({
      loginPath,
      bootstrap: runBootstrap,
      navigate: (path) => navigateRef.current(path),
      timers,
      onReconnectReady: () => {
        if (!cancelled) {
          openStream();
        }
      },
    });

    const lifecycle = new SseLifecycle({
      url: TENANT_DASHBOARD_STREAM_PATH,
      eventNames: TENANT_DASHBOARD_STREAM_EVENT_NAMES,
      recovery: policy,
      withCredentials: true,
      eventSourceFactory,
      timers,
      gracePeriodMs,
      onStateChange: (connection) => {
        if (!cancelled) {
          setState((previous) => ({ ...previous, connection }));
        }
      },
      onEvent: (event) => {
        if (cancelled) {
          return;
        }

        setState((previous) => ({ ...previous, lastEvent: event }));
        if (event.eventName === 'SESSION_REVOKED') {
          lifecycle.recoverNow();
        }
      },
    });

    policyRef.current = policy;
    openStreamRef.current = openStream;

    void (async () => {
      const outcome = await policy.start();
      if (cancelled || outcome.outcome === 'cancelled') {
        return;
      }

      if (outcome.outcome === 'ready') {
        openStream();
        return;
      }

      setState({ connection: LOST_SSE_CONNECTION_SNAPSHOT, lastEvent: null });
    })();

    return () => {
      cancelled = true;
      policyRef.current = null;
      openStreamRef.current = null;
      policy.destroy();
      lifecycle.destroy();
    };
  }, [enabled, loginPath, eventSourceFactory, timers, gracePeriodMs]);

  const refresh = useCallback(() => {
    const policy = policyRef.current;
    if (!policy) {
      return;
    }

    const priorLabel = state.connection.label;

    void (async () => {
      const outcome = await policy.refresh();
      if (outcome.outcome === 'cancelled') {
        return;
      }

      if (outcome.outcome === 'ready') {
        openStreamRef.current?.(priorLabel);
        return;
      }

      setState({ connection: LOST_SSE_CONNECTION_SNAPSHOT, lastEvent: null });
    })();
  }, [state.connection.label]);

  return {
    ...state.connection,
    lastEvent: state.lastEvent,
    refresh,
  };
}
