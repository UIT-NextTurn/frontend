'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import {
  INITIAL_SSE_CONNECTION_SNAPSHOT,
  SseLifecycle,
  type SseConnectionSnapshot,
  type SseEventSourceFactory,
  type SseLifecycleEvent,
} from '@/lib/sse/lifecycle';
import {
  PUBLIC_TICKET_STREAM_EVENT_NAMES,
  applyPublicTicketStreamUpdate,
  buildPublicTicketStreamUrl,
  createPublicTicketRecoveryPolicy,
  fetchPublicTicketSnapshot,
  isTerminalTicketStatus,
  readPublicTicketSnapshot,
  type PublicTicketContext,
  type PublicTicketSnapshot,
  type PublicTicketSnapshotFetcher,
} from '@/lib/sse/public-ticket';
import type { SseResetEventType } from '@/lib/sse/reset-events';

export interface PublicTicketStreamEvent {
  eventName: string;
  isReset: boolean;
  resetReason: SseResetEventType | null;
  lastEventId: string;
}

export interface UsePublicTicketStreamOptions {
  tenantCode: string;
  ticketCode: string;
  ticketAccessToken?: string | null;
  enabled?: boolean;
  eventSourceFactory?: SseEventSourceFactory;
  gracePeriodMs?: number;
  fetchSnapshot?: PublicTicketSnapshotFetcher;
}

export interface PublicTicketStreamResult extends SseConnectionSnapshot {
  ticket: PublicTicketSnapshot | null;
  lastEvent: PublicTicketStreamEvent | null;
  /** Manual `Làm mới`: resets the retry budget and opens a fresh stream. */
  refresh: () => void;
}

interface PublicTicketHookState {
  streamKey: string;
  connection: SseConnectionSnapshot;
  ticket: PublicTicketSnapshot | null;
  lastEvent: PublicTicketStreamEvent | null;
}

function createStreamKey({ tenantCode, ticketCode }: PublicTicketContext): string {
  return `${tenantCode}\u0000${ticketCode}`;
}

function createInitialState(streamKey: string): PublicTicketHookState {
  return {
    streamKey,
    connection: INITIAL_SSE_CONNECTION_SNAPSHOT,
    ticket: null,
    lastEvent: null,
  };
}

function toStreamEvent(event: SseLifecycleEvent): PublicTicketStreamEvent {
  return {
    eventName: event.eventName,
    isReset: event.isReset,
    resetReason: event.resetReason,
    lastEventId: event.lastEventId,
  };
}

/**
 * Runs one unauthenticated Public Queue Ticket stream with the ISS-005
 * recovery policy: live `COMPLETED`/`NO_SHOW` frames enter `terminal`
 * immediately (with live `COMPLETED` frames that omit `feedbackToken`
 * triggering one final REST snapshot to hydrate it in memory), while an
 * unexpected `CLOSED` spends one REST snapshot and at most one reconnect
 * before settling to `lost`. `refresh` resets that budget and opens a fresh
 * cold-start stream.
 */
export function usePublicTicketStream({
  tenantCode,
  ticketCode,
  ticketAccessToken = null,
  enabled = true,
  eventSourceFactory,
  gracePeriodMs,
  fetchSnapshot = fetchPublicTicketSnapshot,
}: UsePublicTicketStreamOptions): PublicTicketStreamResult {
  const streamKey = createStreamKey({ tenantCode, ticketCode });
  const [state, setState] = useState<PublicTicketHookState>(() => createInitialState(streamKey));
  const refreshRef = useRef<(() => void) | null>(null);

  const refresh = useCallback(() => {
    refreshRef.current?.();
  }, []);

  useEffect(() => {
    if (!enabled || tenantCode.trim().length === 0 || ticketCode.trim().length === 0) {
      return;
    }

    const effectContext: PublicTicketContext = ticketAccessToken
      ? { tenantCode, ticketCode, ticketAccessToken }
      : { tenantCode, ticketCode };
    const effectKey = createStreamKey(effectContext);
    let lifecycle: SseLifecycle | null = null;
    let cancelled = false;
    let generation = 0;
    let completionSnapshotRequested = false;

    const applySnapshot = (snapshot: PublicTicketSnapshot, expectedGeneration?: number) => {
      if (cancelled || (expectedGeneration !== undefined && expectedGeneration !== generation)) {
        return;
      }

      setState((previous) => {
        const base = previous.streamKey === effectKey ? previous : createInitialState(effectKey);
        return { ...base, ticket: snapshot };
      });
    };

    const policy = createPublicTicketRecoveryPolicy({
      tenantCode,
      ticketCode,
      ticketAccessToken,
      fetchSnapshot,
      onSnapshot: (snapshot) => {
        applySnapshot(snapshot);
      },
    });

    const handleEvent = (event: SseLifecycleEvent) => {
      if (cancelled) {
        return;
      }

      const ticket = readPublicTicketSnapshot(event.payload);

      setState((previous) => {
        const base = previous.streamKey === effectKey ? previous : createInitialState(effectKey);
        return {
          ...base,
          ticket: applyPublicTicketStreamUpdate(base.ticket, {
            isReset: event.isReset,
            payload: event.payload,
          }),
          lastEvent: toStreamEvent(event),
        };
      });

      if (ticket && isTerminalTicketStatus(ticket.status)) {
        lifecycle?.enterTerminal();

        const hasFeedbackToken = Boolean(
          ticket.feedbackToken && ticket.feedbackToken.trim().length > 0
        );
        if (ticket.status === 'COMPLETED' && !hasFeedbackToken && !completionSnapshotRequested) {
          completionSnapshotRequested = true;
          const requestGeneration = generation;
          try {
            void Promise.resolve(fetchSnapshot(effectContext)).then(
              (snapshot) => {
                applySnapshot(snapshot, requestGeneration);
              },
              () => {
                // Keep the completed SSE frame intact when the final REST snapshot fails.
              }
            );
          } catch {
            // Keep the completed SSE frame intact if fetchSnapshot throws synchronously.
          }
        }
      }
    };

    lifecycle = new SseLifecycle({
      url: buildPublicTicketStreamUrl(effectContext),
      eventNames: PUBLIC_TICKET_STREAM_EVENT_NAMES,
      recovery: policy,
      eventSourceFactory,
      gracePeriodMs,
      onStateChange: (connection) => {
        setState((previous) => {
          const base = previous.streamKey === effectKey ? previous : createInitialState(effectKey);
          return { ...base, connection };
        });
      },
      onEvent: handleEvent,
    });

    refreshRef.current = () => {
      generation += 1;
      completionSnapshotRequested = false;
      policy.reset();
      lifecycle?.refresh();
    };

    lifecycle.start();

    return () => {
      cancelled = true;
      generation += 1;
      refreshRef.current = null;
      lifecycle?.destroy();
    };
  }, [
    tenantCode,
    ticketCode,
    ticketAccessToken,
    enabled,
    eventSourceFactory,
    gracePeriodMs,
    fetchSnapshot,
  ]);

  const current = state.streamKey === streamKey ? state : createInitialState(streamKey);

  return {
    ...current.connection,
    ticket: current.ticket,
    lastEvent: current.lastEvent,
    refresh,
  };
}
