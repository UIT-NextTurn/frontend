'use client';

import { useEffect, useRef, useState } from 'react';

import {
  INITIAL_SSE_CONNECTION_SNAPSHOT,
  SseLifecycle,
  type SseConnectionSnapshot,
  type SseEventSourceFactory,
  type SseLifecycleEvent,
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
}

interface TenantDashboardHookState {
  connection: SseConnectionSnapshot;
  lastEvent: SseLifecycleEvent | null;
}

const LOST_SNAPSHOT: SseConnectionSnapshot = { state: 'lost', label: 'disconnected' };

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
 * 3. On native `CLOSED`, bootstrap again through the shared recovery policy:
 *    `2XX` reopens, `401` routes to `loginPath`, and `403` or any non-`429`
 *    `4XX` settles to `lost` without retry.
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

  useEffect(() => {
    bootstrapRef.current = bootstrap;
    navigateRef.current = navigate;
  });

  useEffect(() => {
    if (!enabled) {
      return;
    }

    let cancelled = false;
    let lifecycle: SseLifecycle | null = null;

    const runBootstrap = (): Promise<TenantDashboardBootstrapResult> => bootstrapRef.current();

    const handleBootstrapFailure = (result: TenantDashboardBootstrapResult): void => {
      if (result.outcome === 'unauthorized') {
        navigateRef.current(loginPath);
      }
      setState({ connection: LOST_SNAPSHOT, lastEvent: null });
    };

    const openStream = (): void => {
      lifecycle = new SseLifecycle({
        url: TENANT_DASHBOARD_STREAM_PATH,
        eventNames: TENANT_DASHBOARD_STREAM_EVENT_NAMES,
        recovery: createTenantDashboardRecoveryPolicy({
          loginPath,
          bootstrap: runBootstrap,
          navigate: (path) => navigateRef.current(path),
        }),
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
          if (!cancelled) {
            setState((previous) => ({ ...previous, lastEvent: event }));
          }
        },
      });
      lifecycle.start();
    };

    void (async () => {
      const result = await runBootstrap();
      if (cancelled) {
        return;
      }

      if (result.outcome === 'ready') {
        openStream();
        return;
      }

      handleBootstrapFailure(result);
    })();

    return () => {
      cancelled = true;
      lifecycle?.destroy();
    };
  }, [enabled, loginPath, eventSourceFactory, timers, gracePeriodMs]);

  return {
    ...state.connection,
    lastEvent: state.lastEvent,
  };
}
