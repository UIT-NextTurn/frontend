import { parseBackendTimestamp } from '@/lib/bff/timestamp';
import type { LobbyTicket } from '@/lib/sse/lobby';

/** Fixed 4-card page capacity per Lobby Display column (ISS-010 §L2). */
export const LOBBY_CARDS_PER_PAGE = 4;

/** Independent column page rotation cadence in milliseconds. */
export const LOBBY_PAGE_ROTATION_MS = 8_000;

/** Duration of the Signal Amber highlight on newly called or recalled tickets. */
export const LOBBY_CALL_HIGHLIGHT_MS = 3_000;

/** Auto-dismiss timeout for the initial audio setup gate so unattended reloads recover. */
export const LOBBY_AUDIO_GATE_DISMISS_MS = 12_000;

export type LobbyCallHighlightKind = 'called' | 'recalled';

export interface LobbyColumnSlice {
  items: LobbyTicket[];
  pageIndex: number;
  pageCount: number;
  totalCount: number;
}

function readTimestampMs(value: string | null): number {
  if (!value) {
    return Number.NaN;
  }
  const parsed = parseBackendTimestamp(value);
  if (parsed) {
    return parsed.getTime();
  }
  return Date.parse(value);
}

/**
 * Sorts `Đang gọi số` newest `calledAt` first so incoming calls land on page 1.
 */
export function sortCallingTickets(tickets: readonly LobbyTicket[]): LobbyTicket[] {
  return [...tickets].sort((left, right) => {
    const leftMs = readTimestampMs(left.calledAt);
    const rightMs = readTimestampMs(right.calledAt);
    const leftValid = Number.isFinite(leftMs);
    const rightValid = Number.isFinite(rightMs);

    if (leftValid && rightValid && rightMs !== leftMs) {
      return rightMs - leftMs;
    }
    if (leftValid !== rightValid) {
      return rightValid ? 1 : -1;
    }
    return left.ticketCode.localeCompare(right.ticketCode);
  });
}

/**
 * Sorts `Đang phục vụ` oldest `servedAt` first so long-running service stays visible.
 */
export function sortServingTickets(tickets: readonly LobbyTicket[]): LobbyTicket[] {
  return [...tickets].sort((left, right) => {
    const leftMs = readTimestampMs(left.servedAt);
    const rightMs = readTimestampMs(right.servedAt);
    const leftValid = Number.isFinite(leftMs);
    const rightValid = Number.isFinite(rightMs);

    if (leftValid && rightValid && leftMs !== rightMs) {
      return leftMs - rightMs;
    }
    if (leftValid !== rightValid) {
      return leftValid ? -1 : 1;
    }
    return left.ticketCode.localeCompare(right.ticketCode);
  });
}

/**
 * Slices one Lobby Display column into pages of at most 4 cards.
 */
export function paginateLobbyColumn(
  tickets: readonly LobbyTicket[],
  requestedPageIndex: number,
  pageSize: number = LOBBY_CARDS_PER_PAGE
): LobbyColumnSlice {
  const totalCount = tickets.length;
  const pageCount = Math.max(1, Math.ceil(totalCount / pageSize));
  const safeIndex = ((requestedPageIndex % pageCount) + pageCount) % pageCount;
  const start = safeIndex * pageSize;

  return {
    items: tickets.slice(start, start + pageSize),
    pageIndex: safeIndex,
    pageCount,
    totalCount,
  };
}

/**
 * Computes the shared visible row count across both columns: shrinks to the
 * larger visible count when both columns hold fewer than 4 cards so no empty
 * slots appear while keeping card heights identical across columns.
 */
export function computeLobbyVisibleRowCount(
  callingVisibleCount: number,
  servingVisibleCount: number
): number {
  const maxVisible = Math.max(callingVisibleCount, servingVisibleCount);
  if (maxVisible <= 0) {
    return 1;
  }
  return Math.min(LOBBY_CARDS_PER_PAGE, maxVisible);
}
