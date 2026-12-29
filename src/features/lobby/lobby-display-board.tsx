'use client';

import { Bell, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ConnectionStatusBadge } from '@/components/ui/connection-status-badge';
import { useLiveAnnouncer } from '@/components/ui/live-announcer';
import {
  LOBBY_CALL_HIGHLIGHT_MS,
  LOBBY_CARDS_PER_PAGE,
  LOBBY_PAGE_ROTATION_MS,
  computeLobbyVisibleRowCount,
  paginateLobbyColumn,
  sortCallingTickets,
  sortServingTickets,
  type LobbyCallHighlightKind,
} from '@/features/lobby/lobby-board-logic';
import { LobbyChimeController, type AudioContextFactory } from '@/features/lobby/lobby-chime';
import { useLobbyStream } from '@/features/lobby/use-lobby-stream';
import type { SseEventSourceFactory } from '@/lib/sse/lifecycle';
import type { LobbyDisplay, LobbyTicket } from '@/lib/sse/lobby';
import { cn } from '@/lib/utils';

export interface LobbyDisplayBoardProps {
  tenantCode: string;
  tenantName: string;
  initialDisplay?: LobbyDisplay | null;
  eventSourceFactory?: SseEventSourceFactory;
  gracePeriodMs?: number;
  createAudioContext?: AudioContextFactory;
}

interface HighlightEntry {
  kind: LobbyCallHighlightKind;
  expiresAtMs: number;
}

function formatClockTime(date: Date): string {
  return new Intl.DateTimeFormat('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

interface LobbyCardProps {
  ticket: LobbyTicket;
  column: 'calling' | 'serving';
  highlightKind?: LobbyCallHighlightKind;
}

function LobbyTicketCard({ ticket, column, highlightKind }: LobbyCardProps) {
  const isCalling = column === 'calling';
  const destinationLabel = ticket.counterLabel?.trim() || 'Quầy phục vụ';

  return (
    <article
      data-lobby-card={column}
      data-ticket-code={ticket.ticketCode}
      data-highlight={highlightKind ?? undefined}
      className={cn(
        'relative flex h-full min-h-0 items-center justify-between gap-4 rounded-nt-pane bg-nt-lobby-panel px-[clamp(1rem,2vw,2rem)] py-[clamp(0.75rem,1.4vw,1.5rem)] transition-colors duration-150',
        highlightKind
          ? 'border-[3px] border-nt-lobby-call-beacon shadow-nt-calling after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:ring-2 after:ring-nt-amber-border after:shadow-nt-calling after:animate-nt-calling-pulse motion-reduce:after:animate-none'
          : 'border border-nt-lobby-divider'
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1">
        <div className="flex items-center gap-3">
          <span className="font-tabular text-[clamp(2.25rem,3.8vw,3.5rem)] font-bold leading-[1.05] tracking-tight text-nt-lobby-ink">
            {ticket.ticketCode}
          </span>
          {highlightKind ? (
            <span
              data-callout-tag={highlightKind}
              className="inline-flex items-center gap-1 rounded-nt-control bg-nt-lobby-call-beacon px-2.5 py-1 text-[clamp(0.75rem,1vw,1rem)] font-semibold text-nt-ink"
            >
              <Bell className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{highlightKind === 'recalled' ? 'Gọi lại' : 'Mới gọi'}</span>
            </span>
          ) : null}
        </div>
        <p className="truncate text-[clamp(0.95rem,1.35vw,1.35rem)] font-medium leading-[1.35] text-nt-lobby-muted">
          {ticket.serviceName}
        </p>
      </div>

      <div className="shrink-0">
        <span
          className={cn(
            'inline-flex items-center justify-center rounded-nt-control px-[clamp(0.85rem,1.4vw,1.5rem)] py-[clamp(0.5rem,0.9vw,0.9rem)] text-[clamp(1.1rem,1.8vw,1.75rem)] font-bold leading-tight whitespace-nowrap',
            isCalling
              ? 'bg-nt-lobby-call-beacon text-nt-ink'
              : 'border-2 border-nt-lobby-serve-dot text-nt-lobby-serve-dot'
          )}
        >
          {destinationLabel}
        </span>
      </div>
    </article>
  );
}

interface ColumnHeaderProps {
  title: string;
  totalCount: number;
  pageIndex: number;
  pageCount: number;
  accent: 'calling' | 'serving';
}

function LobbyColumnHeader({ title, totalCount, pageIndex, pageCount, accent }: ColumnHeaderProps) {
  return (
    <header className="flex shrink-0 items-center justify-between gap-3 border-b border-nt-lobby-divider pb-[clamp(0.6rem,1vw,1rem)]">
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className={cn(
            'h-3 w-3 shrink-0 rounded-full',
            accent === 'calling' ? 'bg-nt-lobby-call-beacon' : 'bg-nt-lobby-serve-dot'
          )}
        />
        <h2 className="text-[clamp(1.25rem,2vw,1.9rem)] font-bold leading-[1.2] text-nt-lobby-ink">
          {title}
        </h2>
        <span
          data-column-total={accent}
          className="font-tabular rounded-nt-control border border-nt-lobby-divider bg-nt-lobby-panel px-2.5 py-0.5 text-[clamp(0.85rem,1.1vw,1.1rem)] font-semibold text-nt-lobby-ink"
        >
          {totalCount}
        </span>
      </div>

      {pageCount > 1 ? (
        <div
          data-column-pager={accent}
          className="flex items-center gap-2 text-[clamp(0.8rem,1vw,1rem)] font-semibold text-nt-lobby-muted"
        >
          <span className="sr-only">
            Trang {pageIndex + 1} trên {pageCount}
          </span>
          <span className="flex items-center gap-1.5" aria-hidden="true">
            {[...Array(pageCount).keys()].map((index) => (
              <span
                key={index}
                className={cn(
                  'h-2 w-2 rounded-full transition-colors',
                  index === pageIndex
                    ? accent === 'calling'
                      ? 'bg-nt-lobby-call-beacon'
                      : 'bg-nt-lobby-serve-dot'
                    : 'bg-nt-lobby-divider'
                )}
              />
            ))}
          </span>
          <span className="font-tabular" aria-hidden="true">
            {pageIndex + 1}/{pageCount}
          </span>
        </div>
      ) : null}
    </header>
  );
}

/**
 * Full-viewport Deep Spruce Lobby Display (`/<tenantSlug>/display`).
 * Renders symmetric 50%-50% `Đang gọi số` and `Đang phục vụ` columns with
 * equal-height 4-card paging, 3-second reduced-motion-safe Signal Amber
 * highlights, a non-blocking Web Audio prompt bar, and the ISS-005 connection
 * badge without manual refresh.
 */
export function LobbyDisplayBoard({
  tenantCode,
  tenantName,
  initialDisplay = null,
  eventSourceFactory,
  gracePeriodMs,
  createAudioContext,
}: LobbyDisplayBoardProps) {
  const {
    display: streamDisplay,
    lastEvent,
    label,
  } = useLobbyStream({
    tenantCode,
    eventSourceFactory,
    gracePeriodMs,
  });

  const activeDisplay = streamDisplay ?? initialDisplay;

  const callingTickets = useMemo(
    () => sortCallingTickets(activeDisplay?.callingTickets ?? []),
    [activeDisplay]
  );
  const servingTickets = useMemo(
    () => sortServingTickets(activeDisplay?.servingTickets ?? []),
    [activeDisplay]
  );

  const { announce } = useLiveAnnouncer();

  const [callingPage, setCallingPage] = useState(0);
  const [servingPage, setServingPage] = useState(0);
  const [callingTimerNonce, setCallingTimerNonce] = useState(0);
  const [isRotationPaused, setIsRotationPaused] = useState(false);
  const [highlights, setHighlights] = useState<Record<string, HighlightEntry>>({});
  const [audioPromptDismissed, setAudioPromptDismissed] = useState(false);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [clockText, setClockText] = useState<string>('--:--:--');

  const chimeControllerRef = useRef<LobbyChimeController | null>(null);
  const previousEventKeyRef = useRef<string | null>(null);
  const audioToggleButtonRef = useRef<HTMLButtonElement | null>(null);
  const shouldFocusAudioToggleRef = useRef(false);

  useEffect(() => {
    const controller = new LobbyChimeController({ createAudioContext });
    chimeControllerRef.current = controller;
    return () => {
      controller.destroy();
      chimeControllerRef.current = null;
    };
  }, [createAudioContext]);

  // Live local-time clock in footer (initialized client-side to avoid SSR hydration mismatch).
  useEffect(() => {
    const initialHandle = window.setTimeout(() => {
      setClockText(formatClockTime(new Date()));
    }, 0);

    const handle = window.setInterval(() => {
      setClockText(formatClockTime(new Date()));
    }, 1_000);

    return () => {
      window.clearTimeout(initialHandle);
      window.clearInterval(handle);
    };
  }, []);

  const callingSlice = useMemo(
    () => paginateLobbyColumn(callingTickets, callingPage),
    [callingTickets, callingPage]
  );
  const servingSlice = useMemo(
    () => paginateLobbyColumn(servingTickets, servingPage),
    [servingTickets, servingPage]
  );

  // Independent 8-second rotation for `Đang gọi số`.
  useEffect(() => {
    if (isRotationPaused || callingSlice.pageCount <= 1) {
      return;
    }

    const handle = window.setInterval(() => {
      setCallingPage((current) => (current + 1) % callingSlice.pageCount);
    }, LOBBY_PAGE_ROTATION_MS);

    return () => window.clearInterval(handle);
  }, [callingSlice.pageCount, callingTimerNonce, isRotationPaused]);

  // Independent 8-second rotation for `Đang phục vụ`.
  useEffect(() => {
    if (isRotationPaused || servingSlice.pageCount <= 1) {
      return;
    }

    const handle = window.setInterval(() => {
      setServingPage((current) => (current + 1) % servingSlice.pageCount);
    }, LOBBY_PAGE_ROTATION_MS);

    return () => window.clearInterval(handle);
  }, [isRotationPaused, servingSlice.pageCount]);

  // React to incoming SSE frames: chime audio, jump to the target ticket's page, and record 3-second highlights.
  useEffect(() => {
    if (!lastEvent) {
      return;
    }

    const eventKey = `${lastEvent.eventName}:${lastEvent.lastEventId}:${String(lastEvent.isReset)}:${lastEvent.ticket?.ticketCode ?? ''}`;
    if (previousEventKeyRef.current === eventKey && lastEvent.lastEventId.length > 0) {
      return;
    }
    previousEventKeyRef.current = eventKey;

    chimeControllerRef.current?.handleStreamEvent(lastEvent);

    let cancelled = false;
    const eventTicket = lastEvent.ticket;
    const matchedIndex = eventTicket
      ? callingTickets.findIndex((ticket) => ticket.ticketCode === eventTicket.ticketCode)
      : -1;
    const targetTicket =
      matchedIndex >= 0 ? callingTickets[matchedIndex] : (eventTicket ?? callingTickets[0] ?? null);
    const targetPage = matchedIndex >= 0 ? Math.floor(matchedIndex / LOBBY_CARDS_PER_PAGE) : 0;

    void Promise.resolve().then(() => {
      if (cancelled) {
        return;
      }

      if (lastEvent.isReset) {
        setCallingPage(0);
        setServingPage(0);
        setHighlights({});
        return;
      }

      if (lastEvent.eventName === 'TICKET_CALLED' || lastEvent.eventName === 'TICKET_RECALLED') {
        const kind: LobbyCallHighlightKind =
          lastEvent.eventName === 'TICKET_RECALLED' ? 'recalled' : 'called';
        setCallingPage(targetPage);
        setCallingTimerNonce((nonce) => nonce + 1);
        if (targetTicket) {
          const targetTicketCode = targetTicket.ticketCode;
          const destinationLabel = targetTicket.counterLabel?.trim() || 'Quầy phục vụ';
          announce(
            kind === 'recalled'
              ? `Gọi lại số ${targetTicketCode}, mời tới ${destinationLabel}.`
              : `Mời số ${targetTicketCode} tới ${destinationLabel}.`,
            'polite'
          );
          setHighlights((prev) => ({
            ...prev,
            [targetTicketCode]: {
              kind,
              expiresAtMs: Date.now() + LOBBY_CALL_HIGHLIGHT_MS,
            },
          }));
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, [announce, lastEvent, callingTickets]);

  // Sweep all expired highlights using a single timer scheduled for the earliest expiry.
  useEffect(() => {
    const entries = Object.values(highlights);
    if (entries.length === 0) {
      return;
    }

    const earliestExpiry = Math.min(...entries.map((entry) => entry.expiresAtMs));
    const delayMs = Math.max(0, earliestExpiry - Date.now()) + 10;

    const clearHandle = window.setTimeout(() => {
      const now = Date.now();
      setHighlights((prev) => {
        const next: Record<string, HighlightEntry> = {};
        let changed = false;
        for (const [code, entry] of Object.entries(prev)) {
          if (entry.expiresAtMs > now) {
            next[code] = entry;
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, delayMs);

    return () => window.clearTimeout(clearHandle);
  }, [highlights]);

  // Transfer focus to the persistent footer audio toggle after the prompt bar unmounts.
  useEffect(() => {
    if ((!audioUnlocked && !audioPromptDismissed) || !shouldFocusAudioToggleRef.current) {
      return;
    }

    shouldFocusAudioToggleRef.current = false;
    const frameHandle = window.requestAnimationFrame(() => {
      audioToggleButtonRef.current?.focus();
    });

    return () => {
      window.cancelAnimationFrame(frameHandle);
    };
  }, [audioPromptDismissed, audioUnlocked]);

  const handleEnableAudio = useCallback(async () => {
    const unlocked = (await chimeControllerRef.current?.unlock()) ?? false;
    setAudioUnlocked(unlocked);
    if (unlocked) {
      shouldFocusAudioToggleRef.current = true;
      setAudioPromptDismissed(true);
    }
    announce(
      unlocked ? 'Đã bật âm thanh thông báo.' : 'Chưa thể bật âm thanh thông báo.',
      'polite'
    );
  }, [announce]);

  const handleDismissAudioPrompt = useCallback(() => {
    chimeControllerRef.current?.mute();
    shouldFocusAudioToggleRef.current = true;
    setAudioUnlocked(false);
    setAudioPromptDismissed(true);
    announce('Đã ẩn thông báo bật âm thanh.', 'polite');
  }, [announce]);

  const handleToggleRotation = useCallback(() => {
    const nextPaused = !isRotationPaused;
    setIsRotationPaused(nextPaused);
    announce(
      nextPaused ? 'Đã tạm dừng tự động chuyển trang.' : 'Đã tiếp tục tự động chuyển trang.',
      'polite'
    );
  }, [announce, isRotationPaused]);

  const handleToggleAudioChip = useCallback(async () => {
    if (audioUnlocked) {
      chimeControllerRef.current?.mute();
      setAudioUnlocked(false);
      announce('Đã tắt âm thanh thông báo.', 'polite');
      return;
    }

    const unlocked = (await chimeControllerRef.current?.unlock()) ?? false;
    setAudioUnlocked(unlocked);
    if (unlocked) {
      setAudioPromptDismissed(true);
    }
    announce(
      unlocked ? 'Đã bật âm thanh thông báo.' : 'Chưa thể bật âm thanh thông báo.',
      'polite'
    );
  }, [announce, audioUnlocked]);

  const visibleRowCount = computeLobbyVisibleRowCount(
    callingSlice.items.length,
    servingSlice.items.length
  );

  return (
    <div
      data-lobby-board="true"
      className="relative flex h-screen w-screen flex-col overflow-hidden bg-nt-lobby-bg text-nt-lobby-ink select-none"
    >
      <main className="flex min-h-0 flex-1 flex-col">
        <h1 className="sr-only">{tenantName} — Màn hình sảnh</h1>
        <div className="grid min-h-0 flex-1 grid-cols-2 gap-[clamp(1rem,2vw,2.25rem)] p-[clamp(1rem,2vw,2.25rem)]">
          {/* Left Column: Đang gọi số */}
          <section
            aria-label="Đang gọi số"
            className="flex min-h-0 flex-col gap-[clamp(0.75rem,1.2vw,1.25rem)] border-r border-nt-lobby-divider pr-[clamp(1rem,2vw,2.25rem)]"
          >
            <LobbyColumnHeader
              title="Đang gọi số"
              totalCount={callingSlice.totalCount}
              pageIndex={callingSlice.pageIndex}
              pageCount={callingSlice.pageCount}
              accent="calling"
            />

            {callingSlice.items.length === 0 ? (
              <div className="flex flex-1 items-center justify-center rounded-nt-pane border border-dashed border-nt-lobby-divider bg-nt-lobby-panel/40 p-6 text-center">
                <p className="text-[clamp(1rem,1.4vw,1.4rem)] font-medium text-nt-lobby-muted">
                  Chưa có số đang gọi
                </p>
              </div>
            ) : (
              <div
                data-column-grid="calling"
                data-visible-rows={visibleRowCount}
                className="grid min-h-0 flex-1 gap-[clamp(0.75rem,1.2vw,1.25rem)]"
                style={{ gridTemplateRows: `repeat(${visibleRowCount}, minmax(0, 1fr))` }}
              >
                {callingSlice.items.map((ticket) => (
                  <LobbyTicketCard
                    key={ticket.ticketCode}
                    ticket={ticket}
                    column="calling"
                    highlightKind={highlights[ticket.ticketCode]?.kind}
                  />
                ))}
              </div>
            )}
          </section>

          {/* Right Column: Đang phục vụ */}
          <section
            aria-label="Đang phục vụ"
            className="flex min-h-0 flex-col gap-[clamp(0.75rem,1.2vw,1.25rem)]"
          >
            <LobbyColumnHeader
              title="Đang phục vụ"
              totalCount={servingSlice.totalCount}
              pageIndex={servingSlice.pageIndex}
              pageCount={servingSlice.pageCount}
              accent="serving"
            />

            {servingSlice.items.length === 0 ? (
              <div className="flex flex-1 items-center justify-center rounded-nt-pane border border-dashed border-nt-lobby-divider bg-nt-lobby-panel/40 p-6 text-center">
                <p className="text-[clamp(1rem,1.4vw,1.4rem)] font-medium text-nt-lobby-muted">
                  Chưa có số đang phục vụ
                </p>
              </div>
            ) : (
              <div
                data-column-grid="serving"
                data-visible-rows={visibleRowCount}
                className="grid min-h-0 flex-1 gap-[clamp(0.75rem,1.2vw,1.25rem)]"
                style={{ gridTemplateRows: `repeat(${visibleRowCount}, minmax(0, 1fr))` }}
              >
                {servingSlice.items.map((ticket) => (
                  <LobbyTicketCard key={ticket.ticketCode} ticket={ticket} column="serving" />
                ))}
              </div>
            )}
          </section>
        </div>
      </main>

      {/* Non-blocking Audio Unlock Prompt Bar */}
      {!audioUnlocked && !audioPromptDismissed ? (
        <div
          role="region"
          aria-label="Thông báo bật âm thanh"
          data-lobby-audio-prompt="true"
          className="w-full shrink-0 px-[clamp(1rem,2vw,2.25rem)] pb-3"
        >
          <div className="flex w-full items-center justify-between gap-4 rounded-nt-pane border border-nt-lobby-divider border-l-4 border-l-nt-lobby-call-beacon bg-nt-lobby-panel px-5 py-2.5">
            <div className="flex min-w-0 items-center gap-3">
              <VolumeX className="h-5 w-5 shrink-0 text-nt-lobby-call-beacon" aria-hidden="true" />
              <p className="truncate text-[clamp(0.875rem,1.05vw,1rem)] font-medium text-nt-lobby-ink">
                Âm thanh thông báo đang tắt. Nhấn Bật âm thanh để phát chuông khi gọi số mới.
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              <Button
                type="button"
                variant="outline"
                focusTone="inverse"
                size="sm"
                onClick={handleDismissAudioPrompt}
                className="border-nt-lobby-muted bg-nt-lobby-bg px-3.5 text-nt-lobby-ink hover:border-nt-lobby-muted hover:bg-nt-lobby-bg/80"
              >
                Ẩn thông báo
              </Button>
              <Button
                type="button"
                focusTone="inverse"
                size="sm"
                onClick={() => void handleEnableAudio()}
                className="bg-nt-lobby-call-beacon px-4 font-bold text-nt-ink hover:bg-nt-lobby-call-beacon/90"
              >
                Bật âm thanh
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Footer Strip */}
      <footer className="flex shrink-0 items-center justify-between gap-4 border-t border-nt-lobby-divider bg-nt-lobby-panel px-[clamp(1rem,2vw,2.25rem)] py-[clamp(0.6rem,1vw,1rem)]">
        <div className="flex min-w-0 items-center gap-3">
          <p className="truncate text-[clamp(1rem,1.4vw,1.35rem)] font-bold text-nt-lobby-ink">
            {tenantName}
          </p>
          <span className="text-[clamp(0.8rem,1vw,0.95rem)] font-medium text-nt-lobby-muted">
            Màn hình sảnh
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-4">
          <span
            data-lobby-clock="true"
            className="font-mono font-tabular text-[clamp(0.95rem,1.25vw,1.2rem)] font-semibold text-nt-lobby-ink"
          >
            {clockText}
          </span>

          <Button
            type="button"
            variant="outline"
            focusTone="inverse"
            size="sm"
            aria-pressed={isRotationPaused}
            onClick={handleToggleRotation}
            className="gap-1.5 border-nt-lobby-muted bg-nt-lobby-bg px-3 text-xs text-nt-lobby-ink hover:border-nt-lobby-muted hover:bg-nt-lobby-bg/80"
          >
            {isRotationPaused ? (
              <Play className="h-4 w-4 text-nt-lobby-call-beacon" aria-hidden="true" />
            ) : (
              <Pause className="h-4 w-4 text-nt-lobby-muted" aria-hidden="true" />
            )}
            <span>{isRotationPaused ? 'Tiếp tục chuyển trang' : 'Tạm dừng chuyển trang'}</span>
          </Button>

          <Button
            ref={audioToggleButtonRef}
            type="button"
            variant="outline"
            focusTone="inverse"
            size="sm"
            aria-pressed={audioUnlocked}
            onClick={() => void handleToggleAudioChip()}
            className="gap-1.5 border-nt-lobby-muted bg-nt-lobby-bg px-3 text-xs text-nt-lobby-ink hover:border-nt-lobby-muted hover:bg-nt-lobby-bg/80"
          >
            {audioUnlocked ? (
              <Volume2 className="h-4 w-4 text-nt-lobby-serve-dot" aria-hidden="true" />
            ) : (
              <VolumeX className="h-4 w-4 text-nt-lobby-muted" aria-hidden="true" />
            )}
            <span>{audioUnlocked ? 'Âm thanh: Bật' : 'Âm thanh: Tắt'}</span>
          </Button>

          <ConnectionStatusBadge label={label} />
        </div>
      </footer>
    </div>
  );
}
