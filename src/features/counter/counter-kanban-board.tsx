'use client';

import { Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import {
  CallingTicketCard,
  ServingTicketCard,
  WaitingTicketCard,
  type PendingCounterAction,
} from './counter-ticket-cards';
import { COUNTER_SHORTCUT_KEYS } from './counter-keyboard-shortcuts';
import {
  getCallingColumnTickets,
  getStatusColumnTickets,
  isCallingTicketClaimed,
} from './counter-queue-view';
import type { CounterLocalClaim } from './counter-queue-storage';
import type { CounterBoardTicket, CounterService, CounterTicket } from './counter-snapshot.schema';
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
  canCallNext: boolean;
  callNextHint?: string | null;
  onCallNext: () => void;
  onRecall: (ticket: CounterBoardTicket) => void;
  onServe: (ticket: CounterBoardTicket) => void;
  onComplete: (ticket: CounterBoardTicket) => void;
  onNoShow: (ticket: CounterBoardTicket) => void;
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
  pendingAction = null,
  serverNowMs = Number.NaN,
  canCallNext,
  callNextHint,
  onCallNext,
  onRecall,
  onServe,
  onComplete,
  onNoShow,
  registerCallingCard,
  highlightedCallingTicketId = null,
  selectedServingTicketId = null,
  onSelectServingTicket,
  services = [],
  fullTickets = [],
  autoCompletionEnabled = true,
  shortcutsEnabled = true,
}: CounterKanbanBoardProps) {
  const calling = getCallingColumnTickets(callingTickets, localClaim);
  const serving = getStatusColumnTickets(servingTickets, 'SERVING');
  const waiting = getStatusColumnTickets(waitingTickets, 'WAITING');
  const isCallNextPending = pendingAction?.type === 'call-next';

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
            isHighlighted={highlightedCallingTicketId === ticket.id}
            deskCallLabel={deskCallLabel}
            isBusy={isBusy}
            pendingAction={pendingAction}
            serverNowMs={serverNowMs}
            onRecall={onRecall}
            onServe={onServe}
            onNoShow={onNoShow}
            registerRef={registerCallingCard}
            shortcutsEnabled={shortcutsEnabled}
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
            isSelected={selectedServingTicketId === ticket.id}
            onSelect={onSelectServingTicket}
            pendingAction={pendingAction}
            onComplete={onComplete}
            serviceStandardDuration={resolveTicketStandardDuration(ticket, fullTickets, services)}
            serverNowMs={serverNowMs}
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
        footer={
          <>
            <Button
              className="w-full"
              onClick={onCallNext}
              disabled={!canCallNext || isBusy}
              aria-busy={isCallNextPending ? 'true' : undefined}
              aria-keyshortcuts={shortcutsEnabled ? COUNTER_SHORTCUT_KEYS.callNext : undefined}
            >
              {isCallNextPending ? (
                <>
                  <Loader2
                    className="h-4 w-4 animate-spin motion-reduce:animate-none"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <span>Đang gọi số…</span>
                </>
              ) : (
                'Gọi số tiếp theo'
              )}
            </Button>
            {callNextHint && <p className="mt-1.5 text-xs text-nt-ink-muted">{callNextHint}</p>}
          </>
        }
      >
        {waiting.map((ticket) => (
          <WaitingTicketCard key={ticket.id} ticket={ticket} />
        ))}
      </BoardColumn>
    </div>
  );
}
