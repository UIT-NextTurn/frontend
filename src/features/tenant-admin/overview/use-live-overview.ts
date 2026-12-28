'use client';

import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  notifyPortalSessionExpired,
  usePortalSessionGuard,
} from '@/features/auth/portal-session-guard';
import {
  parseTenantAdminResponse,
  TenantAdminApiError,
} from '@/features/tenant-admin/tenant-admin-api';
import {
  INITIAL_SSE_CONNECTION_SNAPSHOT,
  LOST_SSE_CONNECTION_SNAPSHOT,
  SseLifecycle,
  type SseConnectionSnapshot,
  type SseEventSourceFactory,
} from '@/lib/sse/lifecycle';
import type { SseConnectionState, SseStatusLabel } from '@/lib/sse/types';

import { projectDashboardSseEvent, type DashboardSseProjection } from './overview-model';
import {
  TENANT_DASHBOARD_STREAM_EVENT_NAMES,
  TENANT_DASHBOARD_STREAM_PATH,
  bootstrapTenantDashboardStream,
  createTenantDashboardRecoveryPolicy,
  type TenantDashboardBootstrap,
  type TenantDashboardBootstrapResult,
  type TenantDashboardRecoveryPolicy,
  type TenantDashboardUnauthorizedHandler,
} from './overview-stream';
import {
  servicePerformanceAnalyticsSchema,
  tenantDashboardOverviewSchema,
  type CounterOvertimeAlert,
  type TenantDashboardOverview,
} from './overview.schema';

const OVERVIEW_ENDPOINT = '/api/tenant/dashboard/overview';
const TODAY_SERVICE_PERFORMANCE_ENDPOINT = '/api/tenant/analytics/service-performance?preset=TODAY';

export const overviewQueryKeys = {
  overview: (tenantSlug: string) => ['tenant-admin-overview', tenantSlug, 'overview'] as const,
  todayServicePerformance: (tenantSlug: string) =>
    ['tenant-admin-overview', tenantSlug, 'service-performance', 'TODAY'] as const,
};

const OVERVIEW_NETWORK_ERROR = 'Không thể kết nối đến nền tảng tổng quan. Vui lòng thử lại.';
const ALERTS_NETWORK_ERROR = 'Không thể kết nối đến nền tảng hiệu suất dịch vụ. Vui lòng thử lại.';
const OVERVIEW_LOAD_ERROR = 'Không thể tải tổng quan vận hành. Vui lòng thử lại.';
const ALERTS_LOAD_ERROR = 'Không thể tải hiệu suất dịch vụ. Vui lòng thử lại.';
const OVERVIEW_INVALID_ERROR = 'Dữ liệu tổng quan vận hành trả về không hợp lệ. Vui lòng thử lại.';
const ALERTS_INVALID_ERROR = 'Dữ liệu hiệu suất dịch vụ trả về không hợp lệ. Vui lòng thử lại.';

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
  );
}

function resolveErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

async function fetchOverview(signal: AbortSignal): Promise<TenantDashboardOverview> {
  let response: Response;
  try {
    response = await fetch(OVERVIEW_ENDPOINT, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      signal,
    });
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    throw new Error(OVERVIEW_NETWORK_ERROR);
  }

  let payload: unknown;
  try {
    payload = await parseTenantAdminResponse<unknown>(response, OVERVIEW_LOAD_ERROR);
  } catch (error) {
    if (error instanceof TenantAdminApiError) {
      throw new Error(error.message.trim() || OVERVIEW_LOAD_ERROR);
    }
    throw new Error(OVERVIEW_LOAD_ERROR);
  }

  const parsed = tenantDashboardOverviewSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(OVERVIEW_INVALID_ERROR);
  }
  return parsed.data;
}

async function fetchOvertimeAlerts(signal: AbortSignal): Promise<CounterOvertimeAlert[]> {
  let response: Response;
  try {
    response = await fetch(TODAY_SERVICE_PERFORMANCE_ENDPOINT, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      signal,
    });
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    throw new Error(ALERTS_NETWORK_ERROR);
  }

  let payload: unknown;
  try {
    payload = await parseTenantAdminResponse<unknown>(response, ALERTS_LOAD_ERROR);
  } catch (error) {
    if (error instanceof TenantAdminApiError) {
      throw new Error(error.message.trim() || ALERTS_LOAD_ERROR);
    }
    throw new Error(ALERTS_LOAD_ERROR);
  }

  const parsed = servicePerformanceAnalyticsSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(ALERTS_INVALID_ERROR);
  }
  return parsed.data.counterOvertimeAlerts;
}

export interface UseLiveOverviewOptions {
  bootstrap?: TenantDashboardBootstrap;
  onUnauthorized?: TenantDashboardUnauthorizedHandler;
  eventSourceFactory?: SseEventSourceFactory;
}

export interface LiveOverviewResult {
  overview: TenantDashboardOverview | null;
  overtimeAlerts: CounterOvertimeAlert[];
  overviewError: string | null;
  alertsError: string | null;
  lastEventOccurredAt: string | null;
  isLoading: boolean;
  connectionState: SseConnectionState;
  connectionLabel: SseStatusLabel;
  /** Manual `Làm mới`: resets the TRK-02 guard and refetches both REST sources once. */
  refresh: () => void;
}

/**
 * Live Operations Overview data hook for `/<tenantSlug>/tenant`.
 *
 * Performs the initial REST paint through the same-origin Tenant Administrator
 * BFF routes, then bootstraps the `nt_stream_session` cookie and opens one
 * authenticated same-origin `EventSource` through `SseLifecycle`. Every named
 * KPI event replaces the overview snapshot wholesale; queries disable focus,
 * reconnect, and interval refetch so no REST polling runs in the background.
 * Manual `Làm mới` resets the stream guard and explicitly refetches both the
 * overview KPIs and today's `counterOvertimeAlerts`.
 */
export function useLiveOverview(
  tenantSlug: string,
  {
    bootstrap = bootstrapTenantDashboardStream,
    onUnauthorized = notifyPortalSessionExpired,
    eventSourceFactory,
  }: UseLiveOverviewOptions = {}
): LiveOverviewResult {
  const { isSessionExpired } = usePortalSessionGuard();

  const overviewQuery = useQuery<TenantDashboardOverview, Error>({
    queryKey: overviewQueryKeys.overview(tenantSlug),
    queryFn: ({ signal }) => fetchOverview(signal),
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const alertsQuery = useQuery<CounterOvertimeAlert[], Error>({
    queryKey: overviewQueryKeys.todayServicePerformance(tenantSlug),
    queryFn: ({ signal }) => fetchOvertimeAlerts(signal),
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const initialFetchCompleted =
    overviewQuery.isFetched &&
    alertsQuery.isFetched &&
    !overviewQuery.isError &&
    !alertsQuery.isError &&
    !isSessionExpired;
  const [connection, setConnection] = useState<SseConnectionSnapshot>(
    INITIAL_SSE_CONNECTION_SNAPSHOT
  );
  const [projection, setProjection] = useState<DashboardSseProjection | null>(null);

  const bootstrapRef = useRef(bootstrap);
  const onUnauthorizedRef = useRef(onUnauthorized);
  const policyRef = useRef<TenantDashboardRecoveryPolicy | null>(null);
  const openStreamRef = useRef<((priorLabel?: SseStatusLabel) => void) | null>(null);
  const connectionLabelRef = useRef<SseStatusLabel>(INITIAL_SSE_CONNECTION_SNAPSHOT.label);

  useEffect(() => {
    bootstrapRef.current = bootstrap;
    onUnauthorizedRef.current = onUnauthorized;
  });

  useEffect(() => {
    if (!initialFetchCompleted) {
      return;
    }

    let cancelled = false;

    const runBootstrap = (): Promise<TenantDashboardBootstrapResult> => bootstrapRef.current();

    const updateConnection = (snapshot: SseConnectionSnapshot): void => {
      connectionLabelRef.current = snapshot.label;
      setConnection(snapshot);
    };

    function openStream(priorLabel?: SseStatusLabel): void {
      if (cancelled) {
        return;
      }

      lifecycle.refresh(priorLabel);
    }

    const policy = createTenantDashboardRecoveryPolicy({
      bootstrap: runBootstrap,
      onUnauthorized: () => onUnauthorizedRef.current(),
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
      onStateChange: (snapshot) => {
        if (!cancelled) {
          updateConnection(snapshot);
        }
      },
      onEvent: (event) => {
        if (cancelled) {
          return;
        }

        const nextProjection = projectDashboardSseEvent(event.eventName, event.payload);
        if (nextProjection) {
          setProjection(nextProjection);
        }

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

      updateConnection(LOST_SSE_CONNECTION_SNAPSHOT);
    })();

    return () => {
      cancelled = true;
      policyRef.current = null;
      openStreamRef.current = null;
      policy.destroy();
      lifecycle.destroy();
    };
  }, [initialFetchCompleted, eventSourceFactory]);

  const overviewError = overviewQuery.error
    ? resolveErrorMessage(overviewQuery.error, OVERVIEW_LOAD_ERROR)
    : null;
  const alertsError = alertsQuery.error
    ? resolveErrorMessage(alertsQuery.error, ALERTS_LOAD_ERROR)
    : null;

  const refetchOverview = overviewQuery.refetch;
  const refetchAlerts = alertsQuery.refetch;
  const refresh = useCallback(() => {
    setProjection(null);

    const policy = policyRef.current;
    if (policy) {
      const priorLabel = connectionLabelRef.current;

      void (async () => {
        const outcome = await policy.refresh();
        if (outcome.outcome === 'cancelled' || policyRef.current !== policy) {
          return;
        }

        if (outcome.outcome === 'ready') {
          openStreamRef.current?.(priorLabel);
          return;
        }

        connectionLabelRef.current = LOST_SSE_CONNECTION_SNAPSHOT.label;
        setConnection(LOST_SSE_CONNECTION_SNAPSHOT);
      })();
    }

    void refetchOverview();
    void refetchAlerts();
  }, [refetchOverview, refetchAlerts]);

  return {
    overview: projection ? projection.overview : (overviewQuery.data ?? null),
    overtimeAlerts: alertsQuery.data ?? [],
    overviewError: projection ? null : overviewError,
    alertsError,
    lastEventOccurredAt: projection ? projection.occurredAt : null,
    isLoading: overviewQuery.isPending,
    connectionState: connection.state,
    connectionLabel: connection.label,
    refresh,
  };
}
