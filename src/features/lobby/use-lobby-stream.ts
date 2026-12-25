'use client';

import { useEffect, useState } from 'react';

import {
  INITIAL_SSE_CONNECTION_SNAPSHOT,
  SseLifecycle,
  type SseConnectionSnapshot,
  type SseEventSourceFactory,
  type SseLifecycleEvent,
  type SseTimerApi,
} from '@/lib/sse/lifecycle';
import {
  LOBBY_STREAM_EVENT_NAMES,
  applyLobbyStreamUpdate,
  buildLobbyStreamUrl,
  createLobbyRecoveryPolicy,
  readLobbyAnnouncementFromPayload,
  readLobbyTicketFromPayload,
  type LobbyDisplay,
  type LobbyTicket,
} from '@/lib/sse/lobby';
import type { SseResetEventType } from '@/lib/sse/reset-events';

export interface LobbyStreamEvent {
  eventName: string;
  isReset: boolean;
  resetReason: SseResetEventType | null;
  lastEventId: string;
  ticket: LobbyTicket | null;
  announcementMessage: string | null;
}

export interface UseLobbyStreamOptions {
  tenantCode: string;
  enabled?: boolean;
  eventSourceFactory?: SseEventSourceFactory;
  timers?: SseTimerApi;
  gracePeriodMs?: number;
}

export interface LobbyStreamResult extends SseConnectionSnapshot {
  display: LobbyDisplay | null;
  lastEvent: LobbyStreamEvent | null;
}

interface LobbyHookState {
  tenantCode: string;
  connection: SseConnectionSnapshot;
  display: LobbyDisplay | null;
  lastEvent: LobbyStreamEvent | null;
}

function createInitialState(tenantCode: string): LobbyHookState {
  return {
    tenantCode,
    connection: INITIAL_SSE_CONNECTION_SNAPSHOT,
    display: null,
    lastEvent: null,
  };
}

/**
 * Runs one unauthenticated Lobby Display stream with the ISS-005 recovery
 * policy: 1 s, 2 s, and 4 s recreation, then `lost` with a 60-second retry and
 * no manual `Làm mới`. Every frame that carries a display replaces the board
 * wholesale.
 */
export function useLobbyStream({
  tenantCode,
  enabled = true,
  eventSourceFactory,
  timers,
  gracePeriodMs,
}: UseLobbyStreamOptions): LobbyStreamResult {
  const [state, setState] = useState<LobbyHookState>(() => createInitialState(tenantCode));

  useEffect(() => {
    if (!enabled || tenantCode.trim().length === 0) {
      return;
    }

    const lifecycle = new SseLifecycle({
      url: buildLobbyStreamUrl(tenantCode),
      eventNames: LOBBY_STREAM_EVENT_NAMES,
      recovery: createLobbyRecoveryPolicy(),
      eventSourceFactory,
      timers,
      gracePeriodMs,
      onStateChange: (snapshot) => {
        setState((previous) =>
          previous.tenantCode === tenantCode
            ? { ...previous, connection: snapshot }
            : { ...createInitialState(tenantCode), connection: snapshot }
        );
      },
      onEvent: (event: SseLifecycleEvent) => {
        setState((previous) => {
          const base =
            previous.tenantCode === tenantCode ? previous : createInitialState(tenantCode);
          return {
            ...base,
            display: applyLobbyStreamUpdate(base.display, {
              isReset: event.isReset,
              payload: event.payload,
            }),
            lastEvent: {
              eventName: event.eventName,
              isReset: event.isReset,
              resetReason: event.resetReason,
              lastEventId: event.lastEventId,
              ticket: readLobbyTicketFromPayload(event.payload),
              announcementMessage: readLobbyAnnouncementFromPayload(event.payload),
            },
          };
        });
      },
    });

    lifecycle.start();

    return () => lifecycle.destroy();
  }, [tenantCode, enabled, eventSourceFactory, timers, gracePeriodMs]);

  const current = state.tenantCode === tenantCode ? state : createInitialState(tenantCode);

  return {
    ...current.connection,
    display: current.display,
    lastEvent: current.lastEvent,
  };
}
