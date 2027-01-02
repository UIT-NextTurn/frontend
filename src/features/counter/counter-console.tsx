'use client';

import { parseAsString, useQueryState } from 'nuqs';
import {
  type FocusEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useLiveAnnouncer } from '@/components/ui/live-announcer';
import { BoardSkeleton } from '@/components/ui/skeleton';
import { resolveServerAdjustedNowMs } from '@/lib/bff/server-clock';
import { ActiveDeskStrip, resolveActiveDeskSpotlight } from './active-desk-strip';
import { evaluateCounterReservations } from './counter-appointment-reservation';
import {
  callNextTicket,
  completeTicket,
  immediateIntakeTicket,
  markTicketNoShow,
  reassignTicketServicePoint,
  recallTicket,
  serveTicket,
  type CounterTicketTransitionAction,
} from './counter-api';
import { CounterActionBar } from './counter-action-bar';
import { CounterKanbanBoard, type PendingCounterAction } from './counter-kanban-board';
import { CounterServicePointDock } from './counter-service-point-dock';
import { CounterSessionExpiredCard } from './counter-session-expired-card';
import {
  findAppointedCallingTicket,
  resolveActiveCallingTicket,
  resolveServeDispatch,
} from './counter-service-point-dispatch';
import {
  COUNTER_SHORTCUT_KEYS,
  getFocusedServingTicketId,
  resolveCounterShortcut,
  resolveServingShortcutTarget,
} from './counter-keyboard-shortcuts';
import {
  MISSING_CALL_LABEL_MESSAGE,
  COUNTER_BUSY_MESSAGE,
  CALL_NEXT_ERROR_FALLBACK,
  QUEUE_CONFLICT_FALLBACK_MESSAGE,
  TRANSITION_ERROR_FALLBACK,
  findSnapshotTicketState,
  getStatusColumnTickets,
  isCallingTicketClaimed,
  isWaitingTicketLocked,
  readCounterErrorInfo,
  resolveAutoCompletedToast,
  resolveCounterErrorMessage,
  resolveStaleTicketToast,
  selectActiveServices,
} from './counter-queue-view';
import {
  COUNTER_STORAGE_CHANGE_EVENT,
  MAX_CALL_LABEL_LENGTH,
  buildCounterStorageScope,
  clearCounterLocalClaim,
  getCounterLocalClaimSnapshot,
  getRecentCallLabelsSnapshot,
  normalizeCounterCallLabel,
  readCounterShortcutsEnabled,
  readRecentCallLabels,
  readRememberedCounterService,
  rememberRecentCallLabel,
  writeCounterLocalClaim,
  writeCounterShortcutsEnabled,
  writeRememberedCounterService,
} from './counter-queue-storage';
import {
  evaluateTicketReassignmentBlock,
  type TicketReassignmentBlockState,
} from './counter-ticket-reassignment';
import {
  CounterTicketReassignmentDialog,
  type ReassignmentSubmissionPayload,
} from './counter-ticket-reassignment-dialog';
import {
  resolveBoardAutoCompletionEnabled,
  type CounterBoardTicket,
  type CounterSnapshot,
  type CounterTicketStatus,
} from './counter-snapshot.schema';
import {
  MULTI_SERVING_COMPLETE_MESSAGE,
  NO_SHOW_GATE_DURATION_MS,
  NO_SHOW_GATE_RECALL_COUNT,
  evaluateNoShowGate,
  isNoShowUnlocked,
  parseCounterTimestampMs,
} from './counter-workstation-timing';
import { useCounterSnapshot } from './use-counter-snapshot';

const EMPTY_TICKETS: CounterBoardTicket[] = [];
const EMPTY_APPOINTMENTS: CounterSnapshot['appointments'] = [];
const EMPTY_FULL_TICKETS: CounterSnapshot['tickets'] = [];
const EMPTY_SERVICE_POINTS: CounterSnapshot['board']['servicePoints'] = [];
const EMPTY_CALL_LABELS: string[] = [];
const REASSIGNMENT_ERROR_FALLBACK = 'Không thể chuyển Điểm phục vụ phụ trách. Vui lòng thử lại.';
const IMMEDIATE_INTAKE_ERROR_FALLBACK =
  'Không thể tiếp nhận ngay khách vào phục vụ. Vui lòng thử lại.';
const COARSE_CLOCK_INTERVAL_MS = 15_000;
const TOAST_DURATION_MS = 6_000;
const CALLING_HIGHLIGHT_DURATION_MS = 2_500;
const STALE_TICKET_ERROR_CODES = new Set(['QUEUE_012', 'TICKET_001', 'TICKET_002']);
const RESERVATION_CONFLICT_ERROR_CODES = new Set([
  'QUEUE_009',
  'QUEUE_010',
  'QUEUE_013',
  'QUEUE_014',
]);

function subscribeCounterStorage(onStoreChange: () => void): () => void {
  window.addEventListener('storage', onStoreChange);
  window.addEventListener(COUNTER_STORAGE_CHANGE_EVENT, onStoreChange);
  return () => {
    window.removeEventListener('storage', onStoreChange);
    window.removeEventListener(COUNTER_STORAGE_CHANGE_EVENT, onStoreChange);
  };
}

interface PendingConflict {
  ticketId: string;
  ticketCode: string;
  expectedStatus: CounterTicketStatus;
  snapshotAtConflict: CounterSnapshot | null;
}

interface CounterToast {
  id: number;
  message: string;
}

interface ToastTimerEntry {
  timerId: number | null;
  remainingMs: number;
  startedAtMs: number | null;
  isHovered: boolean;
  isFocused: boolean;
}

export interface CounterConsoleProps {
  tenantCode: string;
  userId: string;
}

/**
 * Counter Staff queue calling console at `/<tenantSlug>/counter`: pinned
 * Active Desk strip, 3-column Kanban board, local claim persistence, and
 * optimistic-conflict recovery.
 */
export function CounterConsole({ tenantCode, userId }: CounterConsoleProps) {
  const { announce } = useLiveAnnouncer();
  const [urlServiceId, setUrlServiceId] = useQueryState(
    'serviceId',
    parseAsString.withOptions({ history: 'replace', shallow: true })
  );
  const trimmedUrlServiceId = urlServiceId?.trim() || null;

  const {
    snapshot,
    services,
    servicesError,
    isRefreshing,
    isMutationInFlight,
    error: snapshotError,
    sessionExpired,
    subscribeCountdown,
    getCountdownSeconds,
    serverClockOffsetMs,
    refresh,
    markSessionExpired,
    runMutation,
  } = useCounterSnapshot(trimmedUrlServiceId);

  const [callLabel, setCallLabel] = useState('');
  const [callLabelError, setCallLabelError] = useState<string | null>(null);
  const [shortcutsEnabled, setShortcutsEnabled] = useState(true);
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null);
  const callLabelInputRef = useRef<HTMLInputElement>(null);
  const restoredCallLabelScopeRef = useRef<string | null>(null);
  const restoredShortcutsScopeRef = useRef<string | null>(null);
  const recentCallLabels = useSyncExternalStore(
    subscribeCounterStorage,
    () => getRecentCallLabelsSnapshot(tenantCode, userId),
    () => EMPTY_CALL_LABELS
  );
  const localClaim = useSyncExternalStore(
    subscribeCounterStorage,
    () => getCounterLocalClaimSnapshot(tenantCode, userId),
    () => null
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [conflictBanner, setConflictBanner] = useState<string | null>(null);
  const [toasts, setToasts] = useState<CounterToast[]>([]);
  const [clientNowMs, setClientNowMs] = useState(0);
  const [pendingAction, setPendingAction] = useState<PendingCounterAction | null>(null);
  const [noShowConfirmTicket, setNoShowConfirmTicket] = useState<CounterBoardTicket | null>(null);
  const [conflictRecovery, setConflictRecovery] = useState<{
    ticketId: string;
    reason: string;
  } | null>(null);
  const [reassignmentTarget, setReassignmentTarget] = useState<{
    ticket: CounterBoardTicket;
    blockedReason: string | null;
    sessionKey: number;
  } | null>(null);
  const [reassignmentError, setReassignmentError] = useState<string | null>(null);
  const [reassignmentReasonError, setReassignmentReasonError] = useState<string | null>(null);
  const [reassignmentPendingMode, setReassignmentPendingMode] = useState<
    'reassign' | 'immediate-intake' | null
  >(null);
  const [selectedServingTicketId, setSelectedServingTicketId] = useState<string | null>(null);
  const [highlightedCallingTicketId, setHighlightedCallingTicketId] = useState<string | null>(null);

  const reassignmentSessionKeyRef = useRef(0);

  const toastIdRef = useRef(0);
  const toastTimersRef = useRef<Map<number, ToastTimerEntry>>(new Map());
  const callingHighlightTimerRef = useRef<number | null>(null);
  const callingCardRefs = useRef(new Map<string, HTMLDivElement>());
  const pendingFocusTicketIdRef = useRef<string | null>(null);
  const pendingConflictRef = useRef<PendingConflict | null>(null);
  const announcedAutoCompleteIdsRef = useRef<Set<string>>(new Set());
  const previousServingTicketsRef = useRef<Map<string, string> | null>(null);

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      timers.forEach((entry) => {
        if (entry.timerId !== null) {
          window.clearTimeout(entry.timerId);
        }
      });
      timers.clear();
      if (callingHighlightTimerRef.current !== null) {
        window.clearTimeout(callingHighlightTimerRef.current);
        callingHighlightTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    let timerId: number | null = null;

    const updateClock = () => {
      setClientNowMs(Date.now());
    };

    const startInterval = () => {
      if (timerId !== null) {
        return;
      }
      timerId = window.setInterval(updateClock, COARSE_CLOCK_INTERVAL_MS);
    };

    const stopInterval = () => {
      if (timerId === null) {
        return;
      }
      window.clearInterval(timerId);
      timerId = null;
    };

    const handleVisibilityChange = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        updateClock();
        startInterval();
      } else {
        stopInterval();
      }
    };

    updateClock();
    if (typeof document === 'undefined' || document.visibilityState === 'visible') {
      startInterval();
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      stopInterval();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const scheduleToastDismiss = useCallback((id: number) => {
    const entry = toastTimersRef.current.get(id);
    if (!entry || entry.isHovered || entry.isFocused || entry.timerId !== null) {
      return;
    }
    entry.startedAtMs = Date.now();
    entry.timerId = window.setTimeout(
      () => {
        toastTimersRef.current.delete(id);
        setToasts((previous) => previous.filter((toast) => toast.id !== id));
      },
      Math.max(0, entry.remainingMs)
    );
  }, []);

  const pauseToastTimer = useCallback((id: number) => {
    const entry = toastTimersRef.current.get(id);
    if (!entry || entry.timerId === null) {
      return;
    }
    window.clearTimeout(entry.timerId);
    entry.timerId = null;
    if (entry.startedAtMs !== null) {
      entry.remainingMs = Math.max(0, entry.remainingMs - (Date.now() - entry.startedAtMs));
      entry.startedAtMs = null;
    }
  }, []);

  const handleToastMouseEnter = useCallback(
    (id: number) => {
      const entry = toastTimersRef.current.get(id);
      if (!entry) {
        return;
      }
      entry.isHovered = true;
      pauseToastTimer(id);
    },
    [pauseToastTimer]
  );

  const handleToastMouseLeave = useCallback(
    (id: number) => {
      const entry = toastTimersRef.current.get(id);
      if (!entry) {
        return;
      }
      entry.isHovered = false;
      scheduleToastDismiss(id);
    },
    [scheduleToastDismiss]
  );

  const handleToastFocus = useCallback(
    (id: number) => {
      const entry = toastTimersRef.current.get(id);
      if (!entry) {
        return;
      }
      entry.isFocused = true;
      pauseToastTimer(id);
    },
    [pauseToastTimer]
  );

  const handleToastBlur = useCallback(
    (id: number, event: FocusEvent<HTMLDivElement>) => {
      if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
        return;
      }
      const entry = toastTimersRef.current.get(id);
      if (!entry) {
        return;
      }
      entry.isFocused = false;
      scheduleToastDismiss(id);
    },
    [scheduleToastDismiss]
  );

  const pushToast = useCallback(
    (message: string) => {
      toastIdRef.current += 1;
      const id = toastIdRef.current;
      toastTimersRef.current.set(id, {
        timerId: null,
        remainingMs: TOAST_DURATION_MS,
        startedAtMs: null,
        isHovered: false,
        isFocused: false,
      });
      setToasts((previous) => [...previous, { id, message }]);
      announce(message, 'polite');
      scheduleToastDismiss(id);
    },
    [announce, scheduleToastDismiss]
  );

  const dismissToast = useCallback((id: number) => {
    const entry = toastTimersRef.current.get(id);
    if (entry?.timerId !== null && entry?.timerId !== undefined) {
      window.clearTimeout(entry.timerId);
    }
    toastTimersRef.current.delete(id);
    setToasts((previous) => previous.filter((toast) => toast.id !== id));
  }, []);

  const announceAutoComplete = useCallback(
    (ticketId: string, ticketCode: string) => {
      if (announcedAutoCompleteIdsRef.current.has(ticketId)) {
        return;
      }
      announcedAutoCompleteIdsRef.current.add(ticketId);
      pushToast(resolveAutoCompletedToast(ticketCode));
    },
    [pushToast]
  );

  const activeServices = useMemo(() => selectActiveServices(services), [services]);
  const selectedService = useMemo(
    () =>
      trimmedUrlServiceId
        ? (activeServices.find((service) => service.id === trimmedUrlServiceId) ?? null)
        : null,
    [activeServices, trimmedUrlServiceId]
  );

  useEffect(() => {
    const scope = buildCounterStorageScope(tenantCode, userId);
    if (restoredCallLabelScopeRef.current === scope) {
      return;
    }
    restoredCallLabelScopeRef.current = scope;
    const latestLabel = readRecentCallLabels(tenantCode, userId)[0] ?? '';
    const restoreCallLabel = () => {
      setCallLabel(latestLabel);
      setCallLabelError(null);
    };
    restoreCallLabel();
  }, [tenantCode, userId]);

  useEffect(() => {
    const scope = buildCounterStorageScope(tenantCode, userId);
    if (restoredShortcutsScopeRef.current === scope) {
      return;
    }
    restoredShortcutsScopeRef.current = scope;
    const storedEnabled = readCounterShortcutsEnabled(tenantCode, userId);
    const restoreShortcutsEnabled = () => {
      setShortcutsEnabled(storedEnabled);
    };
    restoreShortcutsEnabled();
  }, [tenantCode, userId]);

  useEffect(() => {
    if (trimmedUrlServiceId || services.length === 0) {
      return;
    }
    const remembered = readRememberedCounterService(tenantCode, userId);
    if (!remembered) {
      return;
    }
    const stillActive = activeServices.find((service) => service.id === remembered);
    if (stillActive) {
      writeRememberedCounterService(tenantCode, userId, stillActive.id);
      void setUrlServiceId(stillActive.id);
    } else {
      writeRememberedCounterService(tenantCode, userId, null);
    }
  }, [trimmedUrlServiceId, services.length, activeServices, tenantCode, userId, setUrlServiceId]);

  useEffect(() => {
    if (selectedService) {
      writeRememberedCounterService(tenantCode, userId, selectedService.id);
    }
  }, [selectedService, tenantCode, userId]);

  const callingTickets = useMemo(
    () =>
      snapshot ? getStatusColumnTickets(snapshot.board.callingTickets, 'CALLING') : EMPTY_TICKETS,
    [snapshot]
  );
  const servingTickets = useMemo(
    () =>
      snapshot ? getStatusColumnTickets(snapshot.board.servingTickets, 'SERVING') : EMPTY_TICKETS,
    [snapshot]
  );
  const autoCompletionEnabled = resolveBoardAutoCompletionEnabled(snapshot?.board);

  const spotlight = useMemo(
    () => resolveActiveDeskSpotlight(callingTickets, servingTickets, localClaim),
    [callingTickets, servingTickets, localClaim]
  );

  const servicePoints = useMemo(
    () => snapshot?.board.servicePoints ?? EMPTY_SERVICE_POINTS,
    [snapshot]
  );
  const serverNowMs = resolveServerAdjustedNowMs(serverClockOffsetMs, clientNowMs);
  const snapshotAppointments = snapshot?.appointments ?? EMPTY_APPOINTMENTS;
  const snapshotTickets = snapshot?.tickets ?? EMPTY_FULL_TICKETS;
  const snapshotTenantTimeZone = snapshot?.tenantTimeZone;
  const snapshotBoardWorkDate = snapshot?.board.workDate ?? undefined;
  const reservationEvaluation = useMemo(
    () =>
      evaluateCounterReservations({
        appointments: snapshotAppointments,
        services,
        tickets: snapshotTickets,
        nowMs: serverNowMs,
        todayWorkDate: snapshotBoardWorkDate,
        timeZone: snapshotTenantTimeZone,
      }),
    [
      snapshotAppointments,
      services,
      snapshotTickets,
      serverNowMs,
      snapshotBoardWorkDate,
      snapshotTenantTimeZone,
    ]
  );
  const isDockOverrideLocked = useMemo(
    () => findAppointedCallingTicket(callingTickets, localClaim) !== null,
    [callingTickets, localClaim]
  );

  // Schedule a targeted clock sync when any locked CALLING ticket reaches its
  // 3-minute no-show unlock threshold while the tab is visible.
  useEffect(() => {
    let unlockTimerId: number | null = null;

    const clearUnlockTimer = () => {
      if (unlockTimerId !== null) {
        window.clearTimeout(unlockTimerId);
        unlockTimerId = null;
      }
    };

    const scheduleNextUnlock = () => {
      clearUnlockTimer();
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        return;
      }
      const adjustedNowMs = resolveServerAdjustedNowMs(serverClockOffsetMs, Date.now());
      let earliestRemainingMs = Number.POSITIVE_INFINITY;
      for (const ticket of callingTickets) {
        if ((ticket.recallCount ?? 0) >= NO_SHOW_GATE_RECALL_COUNT) {
          continue;
        }
        const calledAtMs = parseCounterTimestampMs(ticket.calledAt);
        if (calledAtMs === null) {
          continue;
        }
        const remainingMs = calledAtMs + NO_SHOW_GATE_DURATION_MS - adjustedNowMs;
        if (remainingMs > 0 && remainingMs < earliestRemainingMs) {
          earliestRemainingMs = remainingMs;
        }
      }
      if (Number.isFinite(earliestRemainingMs)) {
        unlockTimerId = window.setTimeout(() => {
          unlockTimerId = null;
          setClientNowMs(Date.now());
        }, earliestRemainingMs + 50);
      }
    };

    scheduleNextUnlock();
    document.addEventListener('visibilitychange', scheduleNextUnlock);
    return () => {
      clearUnlockTimer();
      document.removeEventListener('visibilitychange', scheduleNextUnlock);
    };
  }, [callingTickets, serverClockOffsetMs]);

  const evaluateReservationsAtActionTime = useCallback(() => {
    return evaluateCounterReservations({
      appointments: snapshot?.appointments ?? EMPTY_APPOINTMENTS,
      services,
      tickets: snapshot?.tickets ?? EMPTY_FULL_TICKETS,
      nowMs: resolveServerAdjustedNowMs(serverClockOffsetMs, Date.now()),
      todayWorkDate: snapshot?.board.workDate ?? undefined,
      timeZone: snapshot?.tenantTimeZone,
    });
  }, [snapshot, services, serverClockOffsetMs]);

  useEffect(() => {
    const pending = pendingConflictRef.current;
    if (!pending || !snapshot || snapshot === pending.snapshotAtConflict) {
      return;
    }
    const state = findSnapshotTicketState(snapshot, pending.ticketId);
    if (state.status !== pending.expectedStatus) {
      if (state.status === 'COMPLETED' && state.autoCompleted) {
        announceAutoComplete(pending.ticketId, pending.ticketCode);
      } else {
        pushToast(resolveStaleTicketToast(pending.ticketCode, state));
      }
    }
    pendingConflictRef.current = null;
  }, [snapshot, pushToast, announceAutoComplete]);

  useEffect(() => {
    if (!snapshot) {
      previousServingTicketsRef.current = null;
      return;
    }
    const currentServing = new Map(
      servingTickets.map((ticket) => [ticket.id, ticket.ticketCode] as const)
    );
    const previous = previousServingTicketsRef.current;
    previousServingTicketsRef.current = currentServing;
    if (!previous) {
      return;
    }
    previous.forEach((ticketCode, ticketId) => {
      if (currentServing.has(ticketId)) {
        return;
      }
      const state = findSnapshotTicketState(snapshot, ticketId);
      if (state.status === 'COMPLETED' && state.autoCompleted) {
        announceAutoComplete(ticketId, ticketCode);
      }
    });
  }, [snapshot, servingTickets, announceAutoComplete]);

  const activeSelectedServingTicketId = useMemo(() => {
    if (!selectedServingTicketId) {
      return null;
    }
    return servingTickets.some((ticket) => ticket.id === selectedServingTicketId)
      ? selectedServingTicketId
      : null;
  }, [selectedServingTicketId, servingTickets]);

  const handleSelectServingTicket = useCallback(
    (ticketId: string) => {
      setSelectedServingTicketId(ticketId);
      if (ticketId === activeSelectedServingTicketId) {
        return;
      }
      const ticket = servingTickets.find((item) => item.id === ticketId);
      if (!ticket) {
        return;
      }
      const message = shortcutsEnabled
        ? `Đã chọn phiếu ${ticket.ticketCode}, nhấn ${COUNTER_SHORTCUT_KEYS.complete} để hoàn thành`
        : `Đã chọn phiếu ${ticket.ticketCode}`;
      announce(message, 'polite');
    },
    [activeSelectedServingTicketId, servingTickets, shortcutsEnabled, announce]
  );

  const activeNoShowConfirmTicket = useMemo(() => {
    if (!noShowConfirmTicket) {
      return null;
    }
    const isNoShowInFlight =
      pendingAction?.type === 'no-show' && pendingAction.ticketId === noShowConfirmTicket.id;
    if (isNoShowInFlight) {
      return noShowConfirmTicket;
    }
    return callingTickets.find((ticket) => ticket.id === noShowConfirmTicket.id) ?? null;
  }, [noShowConfirmTicket, callingTickets, pendingAction]);

  const registerCallingCard = useCallback((ticketId: string, element: HTMLDivElement | null) => {
    if (element) {
      callingCardRefs.current.set(ticketId, element);
    } else {
      callingCardRefs.current.delete(ticketId);
    }
  }, []);

  const focusCallingCard = useCallback((ticketId: string): boolean => {
    const element = callingCardRefs.current.get(ticketId);
    if (!element) {
      return false;
    }
    element.focus();
    if (typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ block: 'nearest' });
    }
    return true;
  }, []);

  const highlightCallingCard = useCallback((ticketId: string) => {
    if (callingHighlightTimerRef.current !== null) {
      window.clearTimeout(callingHighlightTimerRef.current);
    }
    setHighlightedCallingTicketId(ticketId);
    callingHighlightTimerRef.current = window.setTimeout(() => {
      callingHighlightTimerRef.current = null;
      setHighlightedCallingTicketId((current) => (current === ticketId ? null : current));
    }, CALLING_HIGHLIGHT_DURATION_MS);
  }, []);

  const saveCallLabel = useCallback(
    (label: string) => {
      rememberRecentCallLabel(tenantCode, userId, label);
    },
    [tenantCode, userId]
  );

  const handleServiceChange = useCallback(
    (nextServiceId: string | null) => {
      setActionError(null);
      setConflictBanner(null);
      setConflictRecovery(null);
      setReassignmentTarget(null);
      setReassignmentError(null);
      setReassignmentReasonError(null);
      setSelectedProviderId(null);
      setSelectedServingTicketId(null);
      setNoShowConfirmTicket(null);
      pendingConflictRef.current = null;
      void setUrlServiceId(nextServiceId);
      writeRememberedCounterService(tenantCode, userId, nextServiceId);
    },
    [setUrlServiceId, tenantCode, userId]
  );

  const handleSelectProvider = useCallback(
    (providerId: string | null) => {
      if (isDockOverrideLocked) {
        return;
      }
      setSelectedProviderId(providerId);
      setActionError(null);
    },
    [isDockOverrideLocked]
  );

  const handleCallLabelChange = useCallback((value: string) => {
    setCallLabel(value.slice(0, MAX_CALL_LABEL_LENGTH));
    setCallLabelError(null);
  }, []);

  const handleCallLabelBlur = useCallback(() => {
    const normalized = normalizeCounterCallLabel(callLabel);
    setCallLabel(normalized);
    if (normalized) {
      saveCallLabel(normalized);
    }
  }, [callLabel, saveCallLabel]);

  const handleSelectRecentCallLabel = useCallback(
    (label: string) => {
      const normalized = normalizeCounterCallLabel(label);
      setCallLabel(normalized);
      setCallLabelError(null);
      if (normalized) {
        saveCallLabel(normalized);
      }
      callLabelInputRef.current?.focus();
    },
    [saveCallLabel]
  );

  const handleToggleShortcuts = useCallback(() => {
    setShortcutsEnabled((previous) => {
      const next = !previous;
      writeCounterShortcutsEnabled(tenantCode, userId, next);
      return next;
    });
  }, [tenantCode, userId]);

  const handleRetrySession = useCallback(() => {
    setActionError(null);
    setConflictBanner(null);
    setConflictRecovery(null);
    setReassignmentTarget(null);
    setReassignmentError(null);
    setReassignmentReasonError(null);
    refresh();
  }, [refresh]);

  const handleTransitionError = useCallback(
    (caught: unknown, ticket: CounterBoardTicket, expectedStatus: CounterTicketStatus) => {
      const info = readCounterErrorInfo(caught);
      if (info?.status === 401) {
        setActionError(null);
        setConflictBanner(null);
        setConflictRecovery(null);
        markSessionExpired();
        return;
      }
      if (info?.errorCode && STALE_TICKET_ERROR_CODES.has(info.errorCode)) {
        setActionError(null);
        setConflictRecovery(null);
        const conflictMessage = resolveCounterErrorMessage(caught, QUEUE_CONFLICT_FALLBACK_MESSAGE);
        setConflictBanner(`Phiếu ${ticket.ticketCode}: ${conflictMessage}`);
        pendingConflictRef.current = {
          ticketId: ticket.id,
          ticketCode: ticket.ticketCode,
          expectedStatus,
          snapshotAtConflict: snapshot,
        };
        refresh();
        return;
      }
      setConflictBanner(null);
      const message = resolveCounterErrorMessage(caught, TRANSITION_ERROR_FALLBACK);
      setActionError(message);
      if (
        info?.errorCode &&
        (info.errorCode === 'QUEUE_010' ||
          info.errorCode === 'QUEUE_013' ||
          info.errorCode === 'QUEUE_014') &&
        ticket.providerId?.trim() &&
        (ticket.status === 'WAITING' || ticket.status === 'CALLING')
      ) {
        setConflictRecovery({ ticketId: ticket.id, reason: message });
      }
      if (info?.errorCode && RESERVATION_CONFLICT_ERROR_CODES.has(info.errorCode)) {
        refresh();
      }
    },
    [markSessionExpired, refresh, snapshot]
  );

  const handleCallNext = useCallback(async () => {
    if (!selectedService || isMutationInFlight) {
      return;
    }
    const label = normalizeCounterCallLabel(callLabel);
    if (!label) {
      setCallLabelError(MISSING_CALL_LABEL_MESSAGE);
      setActionError(null);
      callLabelInputRef.current?.focus();
      return;
    }
    setCallLabelError(null);
    setActionError(null);

    setPendingAction({ type: 'call-next' });
    try {
      await runMutation(async () => {
        try {
          const ticket = await callNextTicket({
            serviceId: selectedService.id,
            counterLabel: label,
          });
          if (ticket.counterStaffId) {
            writeCounterLocalClaim(tenantCode, userId, {
              ticketId: ticket.id,
              counterStaffId: ticket.counterStaffId,
            });
          }
          saveCallLabel(label);
          setConflictBanner(null);
          pendingConflictRef.current = null;
          announce(`Đã gọi phiếu ${ticket.ticketCode} đến ${label}.`, 'polite');
        } catch (caught) {
          const info = readCounterErrorInfo(caught);
          if (info?.status === 401) {
            setActionError(null);
            setConflictBanner(null);
            markSessionExpired();
            return;
          }
          if (info?.errorCode === 'COUNTER_007') {
            const claimedTicket = callingTickets.find((ticket) =>
              isCallingTicketClaimed(ticket, localClaim)
            );
            if (claimedTicket && focusCallingCard(claimedTicket.id)) {
              highlightCallingCard(claimedTicket.id);
              pushToast(
                `Bạn đang giữ phiếu ${claimedTicket.ticketCode}. Vui lòng xử lý phiếu này trước khi gọi số mới.`
              );
              return;
            }
            setActionError(resolveCounterErrorMessage(caught, COUNTER_BUSY_MESSAGE));
            refresh();
            return;
          }
          const callLabelFieldError = info?.fieldErrors?.counterLabel;
          if (callLabelFieldError) {
            setCallLabelError(callLabelFieldError);
            setConflictBanner(null);
            setActionError(null);
            callLabelInputRef.current?.focus();
            return;
          }
          setConflictBanner(null);
          setActionError(resolveCounterErrorMessage(caught, CALL_NEXT_ERROR_FALLBACK));
          if (info?.errorCode && RESERVATION_CONFLICT_ERROR_CODES.has(info.errorCode)) {
            refresh();
          }
        }
      });
    } finally {
      setPendingAction(null);
    }
  }, [
    selectedService,
    isMutationInFlight,
    callLabel,
    runMutation,
    tenantCode,
    userId,
    saveCallLabel,
    callingTickets,
    localClaim,
    focusCallingCard,
    highlightCallingCard,
    pushToast,
    markSessionExpired,
    refresh,
    announce,
  ]);

  const handleCallNextClick = useCallback(() => {
    void handleCallNext();
  }, [handleCallNext]);

  const handleTicketTransition = useCallback(
    async (
      ticket: CounterBoardTicket,
      action: Exclude<CounterTicketTransitionAction, 'serve'>,
      expectedStatus: CounterTicketStatus
    ) => {
      if (isMutationInFlight) {
        return;
      }
      setActionError(null);

      setPendingAction({ type: action, ticketId: ticket.id });
      try {
        await runMutation(async () => {
          try {
            const expectedVersion = ticket.version ?? undefined;
            if (action === 'recall') {
              const label = normalizeCounterCallLabel(callLabel);
              await recallTicket(ticket.id, {
                ...(expectedVersion !== undefined ? { expectedVersion } : {}),
                ...(label ? { counterLabel: label } : {}),
              });
              if (label) {
                saveCallLabel(label);
              }
              announce(`Đã gọi lại phiếu ${ticket.ticketCode}.`, 'polite');
            } else if (action === 'complete') {
              await completeTicket(
                ticket.id,
                expectedVersion !== undefined ? { expectedVersion } : {}
              );
              setSelectedServingTicketId((current) => (current === ticket.id ? null : current));
              announce(`Đã hoàn thành phiếu ${ticket.ticketCode}.`, 'polite');
            } else {
              await markTicketNoShow(
                ticket.id,
                expectedVersion !== undefined ? { expectedVersion } : {}
              );
              announce(`Đã đánh dấu vắng mặt phiếu ${ticket.ticketCode}.`, 'polite');
            }
            setConflictRecovery((current) => (current?.ticketId === ticket.id ? null : current));
            setConflictBanner(null);
            pendingConflictRef.current = null;
          } catch (caught) {
            if (action === 'recall') {
              const info = readCounterErrorInfo(caught);
              const callLabelFieldError = info?.fieldErrors?.counterLabel;
              if (callLabelFieldError) {
                setCallLabelError(callLabelFieldError);
                setConflictBanner(null);
                setActionError(null);
                callLabelInputRef.current?.focus();
                return;
              }
            }
            handleTransitionError(caught, ticket, expectedStatus);
          }
        });
      } finally {
        setPendingAction(null);
      }
    },
    [isMutationInFlight, runMutation, callLabel, saveCallLabel, handleTransitionError, announce]
  );

  const handleRecall = useCallback(
    (ticket: CounterBoardTicket) => {
      void handleTicketTransition(ticket, 'recall', 'CALLING');
    },
    [handleTicketTransition]
  );

  const handleServe = useCallback(
    (ticket: CounterBoardTicket) => {
      void (async () => {
        if (isMutationInFlight) {
          return;
        }
        const resolution = resolveServeDispatch({
          ticket,
          selectedProviderId,
          servicePoints,
          evaluation: evaluateReservationsAtActionTime(),
        });
        if (resolution.kind === 'blocked') {
          setConflictBanner(null);
          setActionError(resolution.message);
          return;
        }
        setActionError(null);

        setPendingAction({ type: 'serve', ticketId: ticket.id });
        try {
          await runMutation(async () => {
            try {
              const expectedVersion = ticket.version ?? undefined;
              const providerId =
                resolution.kind === 'appointed' || resolution.kind === 'explicit'
                  ? resolution.providerId
                  : null;
              await serveTicket(ticket.id, {
                ...(expectedVersion !== undefined ? { expectedVersion } : {}),
                ...(providerId !== null ? { providerId } : {}),
              });
              setSelectedProviderId(null);
              setConflictRecovery((current) => (current?.ticketId === ticket.id ? null : current));
              setConflictBanner(null);
              pendingConflictRef.current = null;
              announce(`Đang phục vụ phiếu ${ticket.ticketCode}.`, 'polite');
            } catch (caught) {
              handleTransitionError(caught, ticket, 'CALLING');
            }
          });
        } finally {
          setPendingAction(null);
        }
      })();
    },
    [
      isMutationInFlight,
      selectedProviderId,
      servicePoints,
      evaluateReservationsAtActionTime,
      runMutation,
      handleTransitionError,
      announce,
    ]
  );

  const handleComplete = useCallback(
    (ticket: CounterBoardTicket) => {
      void handleTicketTransition(ticket, 'complete', 'SERVING');
    },
    [handleTicketTransition]
  );

  const handleNoShow = useCallback(
    (ticket: CounterBoardTicket) => {
      const actionNowMs = resolveServerAdjustedNowMs(serverClockOffsetMs, Date.now());
      const noShowGate = evaluateNoShowGate(ticket, actionNowMs);
      if (!noShowGate.unlocked) {
        pushToast(noShowGate.lockedMessage);
        return;
      }
      if (isMutationInFlight) {
        return;
      }
      setNoShowConfirmTicket(ticket);
    },
    [serverClockOffsetMs, pushToast, isMutationInFlight]
  );

  const handleCancelNoShow = useCallback(() => {
    if (isMutationInFlight) {
      return;
    }
    pendingFocusTicketIdRef.current = activeNoShowConfirmTicket?.id ?? null;
    setNoShowConfirmTicket(null);
  }, [isMutationInFlight, activeNoShowConfirmTicket]);

  const handleConfirmNoShow = useCallback(async () => {
    if (!activeNoShowConfirmTicket || isMutationInFlight) {
      return;
    }
    try {
      await handleTicketTransition(activeNoShowConfirmTicket, 'no-show', 'CALLING');
    } finally {
      setNoShowConfirmTicket(null);
    }
  }, [activeNoShowConfirmTicket, isMutationInFlight, handleTicketTransition]);

  const board = snapshot?.board;
  const waitingTickets = useMemo(
    () => (board ? getStatusColumnTickets(board.waitingTickets, 'WAITING') : EMPTY_TICKETS),
    [board]
  );
  const eligibleWaitingCount = useMemo(
    () => waitingTickets.filter((ticket) => !isWaitingTicketLocked(ticket)).length,
    [waitingTickets]
  );

  const reassignmentBlocksByTicketId = useMemo<Record<string, TicketReassignmentBlockState>>(() => {
    const blocks: Record<string, TicketReassignmentBlockState> = {};
    for (const ticket of [...waitingTickets, ...callingTickets]) {
      const state = evaluateTicketReassignmentBlock({
        ticket,
        servicePoints,
        evaluation: reservationEvaluation,
        conflictTicketId: conflictRecovery?.ticketId ?? null,
        conflictReason: conflictRecovery?.reason ?? null,
      });
      if (state.isBlocked) {
        blocks[ticket.id] = state;
      }
    }
    return blocks;
  }, [waitingTickets, callingTickets, servicePoints, reservationEvaluation, conflictRecovery]);

  const activeReassignmentTicket = useMemo(() => {
    if (!reassignmentTarget) {
      return null;
    }
    const isReassignInFlight =
      (pendingAction?.type === 'reassign' || pendingAction?.type === 'immediate-intake') &&
      pendingAction.ticketId === reassignmentTarget.ticket.id;
    if (isReassignInFlight) {
      return reassignmentTarget.ticket;
    }
    return (
      callingTickets.find((ticket) => ticket.id === reassignmentTarget.ticket.id) ??
      waitingTickets.find((ticket) => ticket.id === reassignmentTarget.ticket.id) ??
      null
    );
  }, [reassignmentTarget, pendingAction, callingTickets, waitingTickets]);

  const activeReassignmentBlockedReason = activeReassignmentTicket
    ? (reassignmentBlocksByTicketId[activeReassignmentTicket.id]?.reason ??
      reassignmentTarget?.blockedReason ??
      null)
    : null;

  const actionErrorRecoveryTicket = useMemo(() => {
    if (!conflictRecovery) {
      return null;
    }
    const found =
      callingTickets.find((ticket) => ticket.id === conflictRecovery.ticketId) ??
      waitingTickets.find((ticket) => ticket.id === conflictRecovery.ticketId) ??
      null;
    return found?.providerId?.trim() ? found : null;
  }, [conflictRecovery, callingTickets, waitingTickets]);

  const handleOpenReassignment = useCallback(
    (ticket: CounterBoardTicket) => {
      if (isMutationInFlight) {
        return;
      }
      reassignmentSessionKeyRef.current += 1;
      setReassignmentError(null);
      setReassignmentReasonError(null);
      setReassignmentTarget({
        ticket,
        blockedReason: reassignmentBlocksByTicketId[ticket.id]?.reason ?? null,
        sessionKey: reassignmentSessionKeyRef.current,
      });
    },
    [isMutationInFlight, reassignmentBlocksByTicketId]
  );

  const handleCancelReassignment = useCallback(() => {
    if (isMutationInFlight) {
      return;
    }
    setReassignmentTarget(null);
    setReassignmentError(null);
    setReassignmentReasonError(null);
  }, [isMutationInFlight]);

  const handleReassignmentMutationError = useCallback(
    (caught: unknown, ticket: CounterBoardTicket, fallback: string) => {
      const info = readCounterErrorInfo(caught);
      if (info?.status === 401) {
        setReassignmentTarget(null);
        setReassignmentError(null);
        setReassignmentReasonError(null);
        setActionError(null);
        setConflictBanner(null);
        setConflictRecovery(null);
        markSessionExpired();
        return;
      }
      if (info?.errorCode && STALE_TICKET_ERROR_CODES.has(info.errorCode)) {
        setReassignmentTarget(null);
        setReassignmentError(null);
        setReassignmentReasonError(null);
        setActionError(null);
        setConflictRecovery(null);
        const conflictMessage = resolveCounterErrorMessage(caught, QUEUE_CONFLICT_FALLBACK_MESSAGE);
        setConflictBanner(`Phiếu ${ticket.ticketCode}: ${conflictMessage}`);
        pendingConflictRef.current = {
          ticketId: ticket.id,
          ticketCode: ticket.ticketCode,
          expectedStatus: ticket.status,
          snapshotAtConflict: snapshot,
        };
        refresh();
        return;
      }
      if (info?.fieldErrors?.reason) {
        setReassignmentReasonError(info.fieldErrors.reason);
        setReassignmentError(null);
        return;
      }
      setReassignmentError(resolveCounterErrorMessage(caught, fallback));
      if (info?.errorCode && RESERVATION_CONFLICT_ERROR_CODES.has(info.errorCode)) {
        refresh();
      }
    },
    [markSessionExpired, refresh, snapshot]
  );

  const handleConfirmReassign = useCallback(
    async (payload: ReassignmentSubmissionPayload) => {
      if (!activeReassignmentTicket || isMutationInFlight) {
        return;
      }
      const ticket = activeReassignmentTicket;
      setReassignmentError(null);
      setReassignmentReasonError(null);
      setReassignmentPendingMode('reassign');
      setPendingAction({ type: 'reassign', ticketId: ticket.id });
      try {
        await runMutation(async () => {
          try {
            const expectedVersion = ticket.version ?? undefined;
            const updated = await reassignTicketServicePoint(ticket.id, {
              ...payload,
              ...(expectedVersion !== undefined ? { expectedVersion } : {}),
            });
            setConflictRecovery((current) => (current?.ticketId === ticket.id ? null : current));
            setActionError(null);
            setConflictBanner(null);
            pendingConflictRef.current = null;
            setReassignmentTarget(null);
            if (updated.providerId && selectedProviderId === updated.providerId) {
              setSelectedProviderId(null);
            }
            const message = payload.autoRoute
              ? `Đã chuyển phiếu ${updated.ticketCode} sang Tự động cân bằng.`
              : `Đã chuyển phiếu ${updated.ticketCode} sang ${updated.providerName?.trim() || 'Điểm phục vụ mới'}.`;
            pushToast(message);
          } catch (caught) {
            handleReassignmentMutationError(caught, ticket, REASSIGNMENT_ERROR_FALLBACK);
          }
        });
      } finally {
        setPendingAction(null);
        setReassignmentPendingMode(null);
      }
    },
    [
      activeReassignmentTicket,
      isMutationInFlight,
      runMutation,
      selectedProviderId,
      pushToast,
      handleReassignmentMutationError,
    ]
  );

  const handleConfirmImmediateIntake = useCallback(
    async (payload: ReassignmentSubmissionPayload) => {
      if (!activeReassignmentTicket || isMutationInFlight) {
        return;
      }
      const ticket = activeReassignmentTicket;
      const label = normalizeCounterCallLabel(callLabel);
      setReassignmentError(null);
      setReassignmentReasonError(null);
      setReassignmentPendingMode('immediate-intake');
      setPendingAction({ type: 'immediate-intake', ticketId: ticket.id });
      try {
        await runMutation(async () => {
          try {
            const expectedVersion = ticket.version ?? undefined;
            const updated = await immediateIntakeTicket(ticket.id, {
              ...payload,
              ...(label ? { counterLabel: label } : {}),
              ...(expectedVersion !== undefined ? { expectedVersion } : {}),
            });
            if (label) {
              saveCallLabel(label);
            }
            if (localClaim?.ticketId === updated.id) {
              clearCounterLocalClaim(tenantCode, userId);
            }
            setSelectedProviderId(null);
            setConflictRecovery((current) => (current?.ticketId === ticket.id ? null : current));
            setActionError(null);
            setConflictBanner(null);
            pendingConflictRef.current = null;
            setReassignmentTarget(null);
            pushToast(`Đã chuyển và tiếp nhận phục vụ phiếu ${updated.ticketCode}.`);
          } catch (caught) {
            handleReassignmentMutationError(caught, ticket, IMMEDIATE_INTAKE_ERROR_FALLBACK);
          }
        });
      } finally {
        setPendingAction(null);
        setReassignmentPendingMode(null);
      }
    },
    [
      activeReassignmentTicket,
      isMutationInFlight,
      callLabel,
      runMutation,
      saveCallLabel,
      localClaim,
      tenantCode,
      userId,
      pushToast,
      handleReassignmentMutationError,
    ]
  );

  useEffect(() => {
    if (!shortcutsEnabled) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        sessionExpired ||
        activeNoShowConfirmTicket !== null ||
        activeReassignmentTicket !== null
      ) {
        return;
      }
      const shortcut = resolveCounterShortcut(event, document.activeElement);
      if (!shortcut) {
        return;
      }

      if (shortcut === 'call-next') {
        if (!selectedService || isMutationInFlight) {
          return;
        }
        event.preventDefault();
        void handleCallNext();
        return;
      }

      if (shortcut === 'complete') {
        const resolution = resolveServingShortcutTarget(
          servingTickets,
          getFocusedServingTicketId(document.activeElement),
          activeSelectedServingTicketId
        );
        if (resolution.kind === 'none') {
          return;
        }
        if (resolution.kind === 'ambiguous') {
          event.preventDefault();
          pushToast(MULTI_SERVING_COMPLETE_MESSAGE);
          return;
        }
        if (isMutationInFlight) {
          return;
        }
        event.preventDefault();
        handleComplete(resolution.ticket);
        return;
      }

      const activeCallingTicket = resolveActiveCallingTicket(callingTickets, localClaim);
      if (!activeCallingTicket) {
        return;
      }
      if (shortcut === 'recall') {
        if (isMutationInFlight) {
          return;
        }
        event.preventDefault();
        handleRecall(activeCallingTicket);
      } else if (shortcut === 'serve') {
        if (isMutationInFlight) {
          return;
        }
        event.preventDefault();
        handleServe(activeCallingTicket);
      } else if (shortcut === 'no-show') {
        const noShowUnlocked = isNoShowUnlocked(
          activeCallingTicket,
          resolveServerAdjustedNowMs(serverClockOffsetMs, Date.now())
        );
        if (isMutationInFlight && noShowUnlocked) {
          return;
        }
        event.preventDefault();
        handleNoShow(activeCallingTicket);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    shortcutsEnabled,
    sessionExpired,
    activeNoShowConfirmTicket,
    activeReassignmentTicket,
    selectedService,
    isMutationInFlight,
    serverClockOffsetMs,
    handleCallNext,
    servingTickets,
    activeSelectedServingTicketId,
    handleComplete,
    pushToast,
    callingTickets,
    localClaim,
    handleRecall,
    handleServe,
    handleNoShow,
  ]);

  const callNextHint = !trimmedUrlServiceId
    ? 'Chọn dịch vụ đang phụ trách để gọi số tiếp theo.'
    : services.length > 0 && !selectedService
      ? 'Dịch vụ đang chọn không còn hoạt động. Vui lòng chọn dịch vụ khác.'
      : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-nt-paper" data-testid="counter-console">
      <h1 className="sr-only">Bảng điều phối hàng đợi</h1>

      <ActiveDeskStrip
        services={activeServices}
        selectedServiceId={selectedService?.id ?? null}
        onServiceChange={handleServiceChange}
        callLabel={callLabel}
        onCallLabelChange={handleCallLabelChange}
        onCallLabelBlur={handleCallLabelBlur}
        callLabelError={callLabelError}
        callLabelInputRef={callLabelInputRef}
        recentCallLabels={recentCallLabels}
        onSelectRecentCallLabel={handleSelectRecentCallLabel}
        shortcutsEnabled={shortcutsEnabled}
        onToggleShortcuts={handleToggleShortcuts}
        spotlight={spotlight}
        subscribeCountdown={subscribeCountdown}
        getCountdownSeconds={getCountdownSeconds}
        isRefreshing={isRefreshing}
        onRefresh={refresh}
      />

      <div className="nt-counter-scroll-pane flex-1 overflow-y-auto">
        {sessionExpired ? (
          <CounterSessionExpiredCard tenantCode={tenantCode} onRetry={handleRetrySession} />
        ) : (
          <div className="space-y-3 p-4">
            {snapshotError && (
              <Alert variant="destructive" data-testid="snapshot-error-banner">
                <AlertDescription>{snapshotError}</AlertDescription>
              </Alert>
            )}
            {servicesError && (
              <Alert variant="warning" data-testid="services-error-banner">
                <AlertDescription>{servicesError}</AlertDescription>
              </Alert>
            )}
            {conflictBanner && (
              <Alert variant="warning" data-testid="conflict-banner">
                <AlertTitle>Phiếu thứ tự vừa thay đổi</AlertTitle>
                <AlertDescription>{conflictBanner}</AlertDescription>
              </Alert>
            )}
            {actionError && (
              <Alert variant="destructive" data-testid="action-error-banner">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <AlertDescription>{actionError}</AlertDescription>
                  {actionErrorRecoveryTicket && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      data-testid="action-error-reassign-button"
                      disabled={isMutationInFlight}
                      onClick={() => handleOpenReassignment(actionErrorRecoveryTicket)}
                    >
                      Chuyển Điểm phục vụ
                    </Button>
                  )}
                </div>
              </Alert>
            )}
            {!snapshot && isRefreshing ? (
              <BoardSkeleton
                columns={3}
                cardsPerColumn={3}
                showDock={Boolean(selectedService)}
                label="Đang tải bảng điều phối..."
              />
            ) : (
              <div className="flex min-h-0 flex-col items-stretch gap-4 lg:flex-row lg:items-start">
                <div className="min-w-0 flex-1">
                  <CounterKanbanBoard
                    callingTickets={board?.callingTickets ?? EMPTY_TICKETS}
                    servingTickets={board?.servingTickets ?? EMPTY_TICKETS}
                    waitingTickets={waitingTickets}
                    localClaim={localClaim}
                    deskCallLabel={callLabel}
                    isBusy={isMutationInFlight}
                    pendingAction={pendingAction}
                    serverNowMs={serverNowMs}
                    serverClockOffsetMs={serverClockOffsetMs}
                    onRecall={handleRecall}
                    onServe={handleServe}
                    onComplete={handleComplete}
                    onNoShow={handleNoShow}
                    onReassign={handleOpenReassignment}
                    reassignmentBlocksByTicketId={reassignmentBlocksByTicketId}
                    registerCallingCard={registerCallingCard}
                    highlightedCallingTicketId={highlightedCallingTicketId}
                    selectedServingTicketId={activeSelectedServingTicketId}
                    onSelectServingTicket={handleSelectServingTicket}
                    services={services}
                    fullTickets={snapshotTickets}
                    autoCompletionEnabled={autoCompletionEnabled}
                    shortcutsEnabled={shortcutsEnabled}
                  />
                </div>
                {selectedService ? (
                  <CounterServicePointDock
                    servicePoints={servicePoints}
                    evaluation={reservationEvaluation}
                    selectedProviderId={selectedProviderId}
                    isOverrideLocked={isDockOverrideLocked}
                    onSelectProvider={handleSelectProvider}
                  />
                ) : null}
              </div>
            )}
          </div>
        )}
      </div>

      {!sessionExpired && (
        <CounterActionBar
          waitingCount={waitingTickets.length}
          eligibleWaitingCount={eligibleWaitingCount}
          canCallNext={Boolean(selectedService)}
          callNextHint={callNextHint}
          isBusy={isMutationInFlight}
          isCallNextPending={pendingAction?.type === 'call-next'}
          shortcutsEnabled={shortcutsEnabled}
          onCallNext={handleCallNextClick}
        />
      )}

      {toasts.length > 0 && (
        <div
          className="pointer-events-none fixed inset-x-4 z-50 ml-auto flex max-w-sm flex-col gap-2 sm:left-auto sm:right-4 sm:w-full"
          style={{ bottom: 'calc(var(--nt-sticky-counter-action-bar-height) + 1rem)' }}
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              role="status"
              aria-live="off"
              onMouseEnter={() => handleToastMouseEnter(toast.id)}
              onMouseLeave={() => handleToastMouseLeave(toast.id)}
              onFocus={() => handleToastFocus(toast.id)}
              onBlur={(event) => handleToastBlur(toast.id, event)}
              className="pointer-events-auto flex items-start justify-between gap-3 rounded-nt-pane border border-nt-rule-strong bg-nt-surface px-3 py-2 text-sm text-nt-ink shadow-nt-popover"
            >
              <span className="min-w-0 break-words">{toast.message}</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => dismissToast(toast.id)}
                className="shrink-0 px-2 text-xs text-nt-brand"
              >
                Đóng
              </Button>
            </div>
          ))}
        </div>
      )}
      <ConfirmDialog
        open={activeNoShowConfirmTicket !== null}
        onCancel={handleCancelNoShow}
        onConfirm={() => {
          void handleConfirmNoShow();
        }}
        title="Xác nhận đánh dấu vắng mặt?"
        description={
          <>
            Phiếu{' '}
            <span className="font-tabular font-mono font-semibold text-nt-ink">
              {activeNoShowConfirmTicket?.ticketCode}
            </span>{' '}
            sẽ bị hủy với trạng thái vắng mặt và không thể hoàn tác. Bạn có chắc muốn tiếp tục?
          </>
        }
        confirmLabel="Xác nhận vắng mặt"
        cancelLabel="Hủy"
        variant="destructive"
        isPending={
          activeNoShowConfirmTicket !== null &&
          pendingAction?.type === 'no-show' &&
          pendingAction.ticketId === activeNoShowConfirmTicket.id
        }
        onCloseAutoFocus={(event) => {
          const ticketId = pendingFocusTicketIdRef.current;
          pendingFocusTicketIdRef.current = null;
          if (ticketId && focusCallingCard(ticketId)) {
            event.preventDefault();
          }
        }}
      />
      <CounterTicketReassignmentDialog
        open={activeReassignmentTicket !== null}
        sessionKey={reassignmentTarget?.sessionKey ?? 0}
        ticket={activeReassignmentTicket}
        blockedReason={activeReassignmentBlockedReason}
        servicePoints={servicePoints}
        evaluation={reservationEvaluation}
        isPending={
          activeReassignmentTicket !== null &&
          (pendingAction?.type === 'reassign' || pendingAction?.type === 'immediate-intake') &&
          pendingAction.ticketId === activeReassignmentTicket.id
        }
        pendingMode={reassignmentPendingMode}
        errorMessage={reassignmentError}
        reasonError={reassignmentReasonError}
        onReasonChange={() => setReassignmentReasonError(null)}
        onCancel={handleCancelReassignment}
        onConfirmReassign={(payload) => {
          void handleConfirmReassign(payload);
        }}
        onConfirmImmediateIntake={(payload) => {
          void handleConfirmImmediateIntake(payload);
        }}
      />
    </div>
  );
}
