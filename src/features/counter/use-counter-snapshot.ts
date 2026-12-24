'use client';

import { useCallback, useEffect, useState } from 'react';

import { fetchCounterServices, fetchCounterSnapshot } from './counter-api';
import {
  CounterSnapshotCoordinator,
  INITIAL_COUNTER_REFRESH_STATE,
  type CounterRefreshState,
} from './counter-refresh-coordinator';

export interface CounterSnapshotCoordinatorResult extends CounterRefreshState {
  refresh: () => void;
  markSessionExpired: () => void;
  beginMutation: () => void;
  endMutation: () => void;
  runMutation: <T>(task: () => Promise<T>) => Promise<T>;
}

/**
 * React hook exposing the shared 10-second Counter snapshot refresh
 * coordinator to Counter Workstation surfaces. `board`, `appointments`, and
 * `tickets` always refresh as one snapshot while Service metadata stays cached
 * until an error retry.
 */
export function useCounterSnapshot(serviceId: string | null): CounterSnapshotCoordinatorResult {
  const [state, setState] = useState<CounterRefreshState>(INITIAL_COUNTER_REFRESH_STATE);
  const [coordinator] = useState(
    () =>
      new CounterSnapshotCoordinator({
        serviceId,
        fetchSnapshot: ({ serviceId: scopedServiceId, signal }) =>
          fetchCounterSnapshot(scopedServiceId, signal),
        fetchServices: ({ signal }) => fetchCounterServices(signal),
        onChange: setState,
      })
  );

  useEffect(() => {
    coordinator.start();
    return () => {
      coordinator.stop();
    };
  }, [coordinator]);

  useEffect(() => {
    coordinator.setServiceId(serviceId);
  }, [coordinator, serviceId]);

  const refresh = useCallback(() => {
    coordinator.refresh();
  }, [coordinator]);

  const markSessionExpired = useCallback(() => {
    coordinator.markSessionExpired();
  }, [coordinator]);

  const beginMutation = useCallback(() => {
    coordinator.beginMutation();
  }, [coordinator]);

  const endMutation = useCallback(() => {
    coordinator.endMutation();
  }, [coordinator]);

  const runMutation = useCallback(
    <T>(task: () => Promise<T>): Promise<T> => coordinator.runMutation(task),
    [coordinator]
  );

  return {
    ...state,
    refresh,
    markSessionExpired,
    beginMutation,
    endMutation,
    runMutation,
  };
}
