'use client';

import { memo, useMemo, type ReactNode } from 'react';

import {
  CallingTicketCard,
  ServingTicketCard,
  WaitingTicketCard,
  type PendingCounterAction,
} from './counter-ticket-cards';
import {
  getCallingColumnTickets,
  getStatusColumnTickets,
  isCallingTicketClaimed,
} from './counter-queue-view';
import type { CounterLocalClaim } from './counter-queue-storage';
import type { CounterBoardTicket, CounterService, CounterTicket } from './counter-snapshot.schema';
import type { TicketReassignmentBlockState } from './counter-ticket-reassignment';
import { resolveTicketStandardDuration } from './counter-workstation-timing';

export type { PendingCounterAction } from './counter-ticket-cards';

export interface CounterKanbanBoardProps {
  callingTickets: CounterBoardTicket[];
  servingTickets: CounterBoardTicket[];
  waitingTickets: CounterBoardTicket[];
  localClaim: CounterLocalClaim | null;
  deskCallLabel: string;
  isBusy: boolean;
  pendingAction?: PendingCounterAction | null;
  serverNowMs?: number;
  serverClockOffsetMs?: number | null;
  onRecall: (ticket: CounterBoardTicket) => void;
  onServe: (ticket: CounterBoardTicket) => void;
  onComplete: (ticket: CounterBoardTicket) => void;
  onNoShow: (ticket: CounterBoardTicket) => void;
  onReassign?: (ticket: CounterBoardTicket) => void;
  reassignmentBlocksByTicketId?: Record<string, TicketReassignmentBlockState>;
  registerCallingCard?: (ticketId: string, element: HTMLDivElement | null) => void;
  highlightedCallingTicketId?: string | null;
  selectedServingTicketId?: string | null;
  onSelectServingTicket?: (ticketId: string) => void;
  services?: CounterService[];
  fullTickets?: CounterTicket[];
  autoCompletionEnabled?: boolean;
  shortcutsEnabled?: boolean;
}

interface BoardColumnProps {
  id: string;
  title: string;
  count: number;
  emptyMessage: string;
  children: ReactNode;
}

function BoardColumn({ id, title, count, emptyMessage, children }: BoardColumnProps) {
  const headingId = `${id}-column-heading`;

  return (
    <section
      aria-labelledby={headingId}
      data-testid={`${id}-column`}
      className="flex min-h-[320px] flex-col overflow-hidden rounded-nt-pane border border-nt-rule bg-nt-well"
    >
      <div className="flex min-h-[60px] items-center justify-between gap-2 border-b border-nt-rule bg-nt-surface px-4 py-1.5">
        <h2 id={headingId} className="text-base font-semibold leading-[1.38] text-nt-ink">
          {title}
        </h2>
        <span className="font-tabular font-mono text-xs text-nt-ink-muted">{count}</span>
      </div>
      <div className="flex-1 space-y-2 p-3">
        {count === 0 ? <p className="text-xs text-nt-ink-subtle">{emptyMessage}</p> : children}
      </div>
    </section>
  );
}

const EMPTY_SERVICES: CounterService[] = [];
const EMPTY_FULL_TICKETS: CounterTicket[] = [];
const EMPTY_REASSIGNMENT_BLOCKS: Record<string, TicketReassignmentBlockState> = {};

/**
 * Primary 3-column Kanban board (Đang gọi, Đang phục vụ, Đang chờ). Contains
 * zero HOLD, SKIP, or TRANSFER controls.
 */
export const CounterKanbanBoard = memo(function CounterKanbanBoard({
  callingTickets,
  servingTickets,
  waitingTickets,
  localClaim,
  deskCallLabel,
  isBusy,
  pendingAction = null,
  serverNowMs = Number.NaN,
  serverClockOffsetMs,
  onRecall,
  onServe,
  onComplete,
  onNoShow,
  onReassign,
  reassignmentBlocksByTicketId = EMPTY_REASSIGNMENT_BLOCKS,
  registerCallingCard,
  highlightedCallingTicketId = null,
  selectedServingTicketId = null,
  onSelectServingTicket,
  services = EMPTY_SERVICES,
  fullTickets = EMPTY_FULL_TICKETS,
  autoCompletionEnabled = true,
  shortcutsEnabled = true,
}: CounterKanbanBoardProps) {
  const calling = getCallingColumnTickets(callingTickets, localClaim);
  const serving = getStatusColumnTickets(servingTickets, 'SERVING');
  const waiting = getStatusColumnTickets(waitingTickets, 'WAITING');

  const ticketsById = useMemo(() => {
    const map = new Map<string, CounterTicket>();
    for (const ticket of fullTickets) {
      if (!map.has(ticket.id)) {
        map.set(ticket.id, ticket);
      }
    }
    return map;
  }, [fullTickets]);

  const servicesById = useMemo(() => {
    const map = new Map<string, CounterService>();
    for (const service of services) {
      if (!map.has(service.id)) {
        map.set(service.id, service);
      }
    }
    return map;
  }, [services]);

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <BoardColumn
        id="calling"
        title="Đang gọi"
        count={calling.length}
        emptyMessage="Chưa có phiếu đang gọi"
      >
        {calling.map((ticket) => {
          const blockState = reassignmentBlocksByTicketId[ticket.id];
          return (
            <CallingTicketCard
              key={ticket.id}
              ticket={ticket}
              isClaimed={isCallingTicketClaimed(ticket, localClaim)}
              isHighlighted={highlightedCallingTicketId === ticket.id}
              deskCallLabel={deskCallLabel}
              isBusy={isBusy}
              pendingAction={pendingAction}
              serverNowMs={serverNowMs}
              isReassignBlocked={Boolean(blockState?.isBlocked)}
              blockedReason={blockState?.reason ?? null}
              onRecall={onRecall}
              onServe={onServe}
              onNoShow={onNoShow}
              onReassign={onReassign}
              registerRef={registerCallingCard}
              shortcutsEnabled={shortcutsEnabled}
            />
          );
        })}
      </BoardColumn>

      <BoardColumn
        id="serving"
        title="Đang phục vụ"
        count={serving.length}
        emptyMessage="Chưa có phiếu đang phục vụ"
      >
        {serving.map((ticket) => (
          <ServingTicketCard
            key={ticket.id}
            ticket={ticket}
            isBusy={isBusy}
            isSelected={selectedServingTicketId === ticket.id}
            onSelect={onSelectServingTicket}
            pendingAction={pendingAction}
            onComplete={onComplete}
            serviceStandardDuration={resolveTicketStandardDuration(
              ticket,
              ticketsById,
              servicesById
            )}
            serverNowMs={serverNowMs}
            serverClockOffsetMs={serverClockOffsetMs}
            autoCompletionEnabled={autoCompletionEnabled}
            shortcutsEnabled={shortcutsEnabled}
          />
        ))}
      </BoardColumn>

      <BoardColumn
        id="waiting"
        title="Đang chờ"
        count={waiting.length}
        emptyMessage="Hàng chờ trống"
      >
        {waiting.map((ticket) => {
          const blockState = reassignmentBlocksByTicketId[ticket.id];
          return (
            <WaitingTicketCard
              key={ticket.id}
              ticket={ticket}
              isReassignBlocked={Boolean(blockState?.isBlocked)}
              blockedReason={blockState?.reason ?? null}
              isBusy={isBusy}
              onReassign={onReassign}
            />
          );
        })}
      </BoardColumn>
    </div>
  );
});
