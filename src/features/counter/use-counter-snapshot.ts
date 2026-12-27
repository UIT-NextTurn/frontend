'use client';

import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { computeServerClockOffsetMs } from '@/lib/bff/server-clock';

import { fetchCounterServices, fetchCounterSnapshot } from './counter-api';
import { readCounterErrorInfo } from './counter-queue-view';
import type { CounterService, CounterSnapshot } from './counter-snapshot.schema';

export const COUNTER_REFRESH_INTERVAL_SECONDS = 10;

const COUNTER_REFRESH_INTERVAL_MS = COUNTER_REFRESH_INTERVAL_SECONDS * 1_000;
const TICK_INTERVAL_MS = 1_000;
const DEFAULT_SNAPSHOT_ERROR = 'Không thể tải bảng điều phối. Vui lòng thử lại.';
const DEFAULT_SERVICES_ERROR = 'Không thể tải danh mục dịch vụ. Vui lòng thử lại.';
const EMPTY_SERVICES: CounterService[] = [];

export const counterSnapshotQueryKeys = {
  snapshot: (serviceId: string | null) => ['counter', 'snapshot', serviceId ?? 'all'] as const,
  services: () => ['counter', 'services'] as const,
};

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

export interface CounterSnapshotCoordinatorResult extends CounterRefreshState {
  subscribeCountdown: (listener: () => void) => () => void;
  getCountdownSeconds: () => number;
  refresh: () => void;
  markSessionExpired: () => void;
  beginMutation: () => void;
  endMutation: () => void;
  runMutation: <T>(task: () => Promise<T>) => Promise<T>;
}

interface CountdownStore {
  subscribeCountdown: (listener: () => void) => () => void;
  getCountdownSeconds: () => number;
  setCountdownSeconds: (next: number | ((current: number) => number)) => void;
}

function createCountdownStore(): CountdownStore {
  let value = COUNTER_REFRESH_INTERVAL_SECONDS;
  const listeners = new Set<() => void>();

  return {
    subscribeCountdown: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getCountdownSeconds: () => value,
    setCountdownSeconds: (next) => {
      const nextValue = typeof next === 'function' ? next(value) : next;
      if (nextValue === value) {
        return;
      }
      value = nextValue;
      listeners.forEach((listener) => listener());
    },
  };
}

interface CounterSnapshotWithOffset {
  snapshot: CounterSnapshot;
  serverClockOffsetMs: number | null;
}

function resolveErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

function subscribeDocumentVisibility(onStoreChange: () => void): () => void {
  if (typeof document === 'undefined') {
    return () => {};
  }
  document.addEventListener('visibilitychange', onStoreChange);
  return () => {
    document.removeEventListener('visibilitychange', onStoreChange);
  };
}

function getDocumentVisibilitySnapshot(): boolean {
  if (typeof document === 'undefined') {
    return true;
  }
  return document.visibilityState === 'visible';
}

function getServerDocumentVisibilitySnapshot(): boolean {
  return true;
}

/**
 * React Query hook exposing the shared 10-second Counter snapshot polling
 * lifecycle to Counter Workstation surfaces. `board`, `appointments`, and
 * `tickets` always refresh as one snapshot while Service metadata stays cached
 * until an error retry.
 */
export function useCounterSnapshot(serviceId: string | null): CounterSnapshotCoordinatorResult {
  const normalizedServiceId = serviceId?.trim() || null;
  const isVisible = useSyncExternalStore(
    subscribeDocumentVisibility,
    getDocumentVisibilitySnapshot,
    getServerDocumentVisibilitySnapshot
  );

  const [isMutationInFlight, setIsMutationInFlight] = useState(false);
  const [manualSessionExpired, setManualSessionExpired] = useState(false);
  const [clearedErrorAt, setClearedErrorAt] = useState(0);
  const [countdownStore] = useState(createCountdownStore);
  const { subscribeCountdown, getCountdownSeconds, setCountdownSeconds } = countdownStore;

  const mutationsInFlightCountRef = useRef(0);
  const manualSessionExpiredRef = useRef(false);

  const servicesQuery = useQuery<CounterService[], Error>({
    queryKey: counterSnapshotQueryKeys.services(),
    queryFn: ({ signal }) => fetchCounterServices(signal),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const services401 =
    servicesQuery.errorUpdatedAt > clearedErrorAt &&
    readCounterErrorInfo(servicesQuery.error)?.status === 401;

  const [snapshot401At, setSnapshot401At] = useState(0);
  const snapshot401 = snapshot401At > clearedErrorAt;
  const sessionExpired = manualSessionExpired || services401 || snapshot401;
  const pollingActive = !sessionExpired && !isMutationInFlight;

  const snapshotQuery = useQuery<CounterSnapshotWithOffset, Error>({
    queryKey: counterSnapshotQueryKeys.snapshot(normalizedServiceId),
    queryFn: async ({ signal }) => {
      try {
        const snapshot = await fetchCounterSnapshot(normalizedServiceId, signal);
        return {
          snapshot,
          serverClockOffsetMs: computeServerClockOffsetMs(snapshot.serverTimeUtc, Date.now()),
        };
      } catch (error) {
        if (readCounterErrorInfo(error)?.status === 401) {
          setSnapshot401At(Date.now());
        }
        throw error;
      }
    },
    enabled: !sessionExpired && !isMutationInFlight && isVisible,
    staleTime: 0,
    retry: false,
    refetchInterval: pollingActive && isVisible ? COUNTER_REFRESH_INTERVAL_MS : false,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: pollingActive ? 'always' : false,
    refetchOnReconnect: false,
  });

  const refetchSnapshot = snapshotQuery.refetch;
  const refetchServices = servicesQuery.refetch;

  const sessionExpiredRef = useRef(sessionExpired);
  useEffect(() => {
    sessionExpiredRef.current = sessionExpired;
  }, [sessionExpired]);

  useEffect(() => {
    if (!pollingActive || !isVisible) {
      return;
    }
    const timerId = window.setInterval(() => {
      setCountdownSeconds((current) =>
        current <= 1 ? COUNTER_REFRESH_INTERVAL_SECONDS : current - 1
      );
    }, TICK_INTERVAL_MS);
    return () => {
      window.clearInterval(timerId);
    };
  }, [isVisible, pollingActive, setCountdownSeconds]);

  useEffect(() => {
    if (typeof document === 'undefined' || !pollingActive) {
      return;
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        setCountdownSeconds(COUNTER_REFRESH_INTERVAL_SECONDS);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [pollingActive, setCountdownSeconds]);

  useEffect(() => {
    if (typeof window === 'undefined' || !pollingActive || !isVisible) {
      return;
    }
    const handleWindowFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        return;
      }
      setCountdownSeconds(COUNTER_REFRESH_INTERVAL_SECONDS);
      void refetchSnapshot();
    };
    window.addEventListener('focus', handleWindowFocus);
    return () => {
      window.removeEventListener('focus', handleWindowFocus);
    };
  }, [isVisible, pollingActive, refetchSnapshot, setCountdownSeconds]);

  const servicesErrorActive =
    servicesQuery.error !== null && servicesQuery.errorUpdatedAt > clearedErrorAt;
  const snapshotErrorActive =
    snapshotQuery.error !== null && snapshotQuery.errorUpdatedAt > clearedErrorAt;

  const servicesCount = servicesQuery.data?.length ?? 0;
  const maxErrorUpdatedAt = Math.max(
    snapshotQuery.errorUpdatedAt,
    servicesQuery.errorUpdatedAt,
    snapshot401At
  );

  const refresh = useCallback(() => {
    if (mutationsInFlightCountRef.current > 0) {
      return;
    }

    const wasSessionExpired = sessionExpiredRef.current;
    if (wasSessionExpired) {
      manualSessionExpiredRef.current = false;
      sessionExpiredRef.current = false;
      setManualSessionExpired(false);
      setClearedErrorAt(Math.max(Date.now(), maxErrorUpdatedAt));
    }

    setCountdownSeconds(COUNTER_REFRESH_INTERVAL_SECONDS);

    if (servicesErrorActive || (wasSessionExpired && servicesCount === 0)) {
      void refetchServices();
    }

    if (!getDocumentVisibilitySnapshot()) {
      return;
    }

    void refetchSnapshot();
  }, [
    maxErrorUpdatedAt,
    refetchServices,
    refetchSnapshot,
    servicesCount,
    servicesErrorActive,
    setClearedErrorAt,
    setCountdownSeconds,
    setManualSessionExpired,
  ]);

  const markSessionExpired = useCallback(() => {
    manualSessionExpiredRef.current = true;
    sessionExpiredRef.current = true;
    setManualSessionExpired(true);
  }, [setManualSessionExpired]);

  const beginMutation = useCallback(() => {
    mutationsInFlightCountRef.current += 1;
    setIsMutationInFlight(true);
  }, [setIsMutationInFlight]);

  const endMutation = useCallback(() => {
    if (mutationsInFlightCountRef.current === 0) {
      return;
    }
    mutationsInFlightCountRef.current -= 1;
    if (mutationsInFlightCountRef.current > 0) {
      return;
    }
    setIsMutationInFlight(false);
    if (!sessionExpiredRef.current && !manualSessionExpiredRef.current) {
      setCountdownSeconds(COUNTER_REFRESH_INTERVAL_SECONDS);
      if (getDocumentVisibilitySnapshot()) {
        void refetchSnapshot();
      }
    }
  }, [refetchSnapshot, setCountdownSeconds, setIsMutationInFlight]);

  const runMutation = useCallback(
    async <T>(task: () => Promise<T>): Promise<T> => {
      beginMutation();
      try {
        return await task();
      } finally {
        endMutation();
      }
    },
    [beginMutation, endMutation]
  );

  return {
    snapshot: snapshotQuery.data?.snapshot ?? null,
    services: servicesQuery.data ?? EMPTY_SERVICES,
    servicesError: servicesErrorActive
      ? resolveErrorMessage(servicesQuery.error, DEFAULT_SERVICES_ERROR)
      : null,
    isRefreshing: snapshotQuery.isFetching,
    isMutationInFlight,
    error: snapshotErrorActive
      ? resolveErrorMessage(snapshotQuery.error, DEFAULT_SNAPSHOT_ERROR)
      : null,
    sessionExpired,
    get countdownSeconds() {
      return getCountdownSeconds();
    },
    subscribeCountdown,
    getCountdownSeconds,
    serverClockOffsetMs: snapshotQuery.data?.serverClockOffsetMs ?? null,
    refresh,
    markSessionExpired,
    beginMutation,
    endMutation,
    runMutation,
  };
}
