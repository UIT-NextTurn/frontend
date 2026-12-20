'use client';

import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import {
  CallingTicketCard,
  ServingTicketCard,
  WaitingTicketCard,
  type CounterCardRenderSlots,
} from './counter-ticket-cards';
import { COUNTER_SHORTCUT_KEYS } from './counter-keyboard-shortcuts';
import {
  getCallingColumnTickets,
  getStatusColumnTickets,
  isCallingTicketClaimed,
} from './counter-queue-view';
import type { CounterLocalClaim } from './counter-queue-storage';
import type { CounterBoardTicket } from './counter-snapshot.schema';

export interface CounterKanbanBoardProps {
  callingTickets: CounterBoardTicket[];
  servingTickets: CounterBoardTicket[];
  waitingTickets: CounterBoardTicket[];
  localClaim: CounterLocalClaim | null;
  deskCallLabel: string;
  isBusy: boolean;
  serverNowMs?: number;
  canCallNext: boolean;
  callNextHint?: string | null;
  onCallNext: () => void;
  onRecall: (ticket: CounterBoardTicket) => void;
  onServe: (ticket: CounterBoardTicket) => void;
  onComplete: (ticket: CounterBoardTicket) => void;
  onNoShow: (ticket: CounterBoardTicket) => void;
  registerCallingCard?: (ticketId: string, element: HTMLDivElement | null) => void;
  renderServingTimer?: (ticket: CounterBoardTicket) => ReactNode;
  cardSlots?: CounterCardRenderSlots;
}

interface BoardColumnProps {
  id: string;
  title: string;
  count: number;
  emptyMessage: string;
  children: ReactNode;
  footer?: ReactNode;
}

function BoardColumn({ id, title, count, emptyMessage, children, footer }: BoardColumnProps) {
  const headingId = `${id}-column-heading`;

  return (
    <section
      aria-labelledby={headingId}
      data-testid={`${id}-column`}
      className="flex min-h-[320px] flex-col rounded-nt-pane border border-nt-rule bg-nt-well"
    >
      <div className="flex items-center justify-between border-b border-nt-rule bg-nt-surface px-4 py-3">
        <h2 id={headingId} className="text-base font-semibold leading-[1.38] text-nt-ink">
          {title}
        </h2>
        <span className="font-tabular font-mono text-xs text-nt-ink-muted">{count}</span>
      </div>
      <div className="flex-1 space-y-2 p-3">
        {count === 0 ? <p className="text-xs text-nt-ink-subtle">{emptyMessage}</p> : children}
      </div>
      {footer && <div className="border-t border-nt-rule bg-nt-surface p-3">{footer}</div>}
    </section>
  );
}

/**
 * Primary 3-column Kanban board (Đang gọi, Đang phục vụ, Đang chờ). Contains
 * zero HOLD, SKIP, or TRANSFER controls.
 */
export function CounterKanbanBoard({
  callingTickets,
  servingTickets,
  waitingTickets,
  localClaim,
  deskCallLabel,
  isBusy,
  serverNowMs = Number.NaN,
  canCallNext,
  callNextHint,
  onCallNext,
  onRecall,
  onServe,
  onComplete,
  onNoShow,
  registerCallingCard,
  renderServingTimer,
  cardSlots,
}: CounterKanbanBoardProps) {
  const calling = getCallingColumnTickets(callingTickets, localClaim);
  const serving = getStatusColumnTickets(servingTickets, 'SERVING');
  const waiting = getStatusColumnTickets(waitingTickets, 'WAITING');

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <BoardColumn
        id="calling"
        title="Đang gọi"
        count={calling.length}
        emptyMessage="Chưa có phiếu đang gọi"
      >
        {calling.map((ticket) => (
          <CallingTicketCard
            key={ticket.id}
            ticket={ticket}
            isClaimed={isCallingTicketClaimed(ticket, localClaim)}
            deskCallLabel={deskCallLabel}
            isBusy={isBusy}
            serverNowMs={serverNowMs}
            onRecall={onRecall}
            onServe={onServe}
            onNoShow={onNoShow}
            registerRef={registerCallingCard}
            slots={cardSlots?.calling?.(ticket)}
          />
        ))}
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
            onComplete={onComplete}
            renderTimer={renderServingTimer}
            slots={cardSlots?.serving?.(ticket)}
          />
        ))}
      </BoardColumn>

      <BoardColumn
        id="waiting"
        title="Đang chờ"
        count={waiting.length}
        emptyMessage="Hàng chờ trống"
        footer={
          <>
            <Button
              className="w-full"
              onClick={onCallNext}
              disabled={!canCallNext || isBusy}
              aria-keyshortcuts={COUNTER_SHORTCUT_KEYS.callNext}
            >
              Gọi số tiếp theo
            </Button>
            {callNextHint && <p className="mt-1.5 text-xs text-nt-ink-muted">{callNextHint}</p>}
          </>
        }
      >
        {waiting.map((ticket) => (
          <WaitingTicketCard key={ticket.id} ticket={ticket} slots={cardSlots?.waiting?.(ticket)} />
        ))}
      </BoardColumn>
    </div>
  );
}
