'use client';

import { Loader2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { SemanticStatusBadge } from '@/components/ui/semantic-status-badge';
import { getCallLabelDiffNote, isWaitingTicketLocked } from './counter-queue-view';
import { COUNTER_SHORTCUT_KEYS } from './counter-keyboard-shortcuts';
import { ServingServiceTimer } from './counter-serving-timer';
import type { CounterBoardTicket } from './counter-snapshot.schema';
import { isNoShowUnlocked, NO_SHOW_LOCKED_MESSAGE } from './counter-workstation-timing';
import { cn } from '@/lib/utils';

function CustomerTypeBadge({ ticket }: { ticket: CounterBoardTicket }) {
  if (!ticket.customerType) {
    return null;
  }
  return <SemanticStatusBadge status={ticket.customerType} />;
}

export interface PendingCounterAction {
  type: 'call-next' | 'recall' | 'serve' | 'complete' | 'no-show';
  ticketId?: string;
}

export interface CallingTicketCardProps {
  ticket: CounterBoardTicket;
  isClaimed: boolean;
  deskCallLabel: string;
  isBusy: boolean;
  pendingAction?: PendingCounterAction | null;
  serverNowMs?: number;
  onRecall: (ticket: CounterBoardTicket) => void;
  onServe: (ticket: CounterBoardTicket) => void;
  onNoShow: (ticket: CounterBoardTicket) => void;
  registerRef?: (ticketId: string, element: HTMLDivElement | null) => void;
  shortcutsEnabled?: boolean;
}

/**
 * CALLING column card. Shows the clerk's local ownership badge, clerk name,
 * snapshotted Call Label, inline label-diff note, and the three supported FSM
 * actions.
 */
export function CallingTicketCard({
  ticket,
  isClaimed,
  deskCallLabel,
  isBusy,
  pendingAction = null,
  serverNowMs = Number.NaN,
  onRecall,
  onServe,
  onNoShow,
  registerRef,
  shortcutsEnabled = true,
}: CallingTicketCardProps) {
  const label = ticket.counterLabel?.trim() || 'Chưa ghi nhận';
  const staffName = ticket.counterStaffName?.trim() || 'Chưa ghi nhận';
  const diffNote = getCallLabelDiffNote(ticket, deskCallLabel);
  const appointedProviderName = ticket.providerId
    ? ticket.providerName?.trim() || 'Chưa phân công'
    : null;
  const noShowLocked = !isNoShowUnlocked(ticket, serverNowMs);
  const isRecallPending = pendingAction?.type === 'recall' && pendingAction.ticketId === ticket.id;
  const isServePending = pendingAction?.type === 'serve' && pendingAction.ticketId === ticket.id;
  const isNoShowPending = pendingAction?.type === 'no-show' && pendingAction.ticketId === ticket.id;

  return (
    <div
      ref={(element) => {
        registerRef?.(ticket.id, element);
      }}
      data-testid={`calling-card-${ticket.id}`}
      data-ticket-id={ticket.id}
      data-claimed={isClaimed ? 'true' : 'false'}
      data-appointed={appointedProviderName ? 'true' : 'false'}
      tabIndex={-1}
      aria-label={`Phiếu ${ticket.ticketCode}`}
      className={cn(
        'rounded-nt-pane border bg-nt-surface p-3 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-nt-brand/25',
        isClaimed ? 'border-nt-amber-border shadow-nt-calling' : 'border-nt-rule'
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-tabular font-mono text-base font-semibold text-nt-ink">
            {ticket.ticketCode}
          </span>
          {isClaimed && (
            <span className="rounded-full border border-nt-amber-border bg-nt-amber-wash px-2 py-0.5 text-[11px] font-semibold text-nt-amber-ink">
              Của bạn
            </span>
          )}
          <CustomerTypeBadge ticket={ticket} />
        </div>
      </div>

      <dl className="mt-2 space-y-1 text-xs text-nt-ink-muted">
        <div className="flex gap-1">
          <dt>Nhân viên quầy:</dt>
          <dd className="font-medium text-nt-ink">{staffName}</dd>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <dt>Quầy phục vụ:</dt>
          <dd>
            <span
              data-testid="calling-counter-label"
              className="inline-flex rounded-nt-control border border-nt-amber-border bg-nt-amber-wash px-1.5 py-0.5 font-semibold text-nt-amber-ink"
            >
              {label}
            </span>
          </dd>
        </div>
        {diffNote && (
          <p data-testid="call-label-diff-note" className="text-[11px] text-nt-ink-muted">
            {diffNote}
          </p>
        )}
      </dl>

      {appointedProviderName && (
        <p
          data-testid="calling-appointed-provider"
          className="mt-2 rounded-nt-control border border-nt-brand-border bg-nt-brand-wash px-2 py-1 text-xs font-medium text-nt-brand"
        >
          Đặt hẹn: {appointedProviderName}
        </p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => onRecall(ticket)}
          disabled={isBusy}
          aria-busy={isRecallPending ? 'true' : undefined}
          aria-keyshortcuts={shortcutsEnabled ? COUNTER_SHORTCUT_KEYS.recall : undefined}
        >
          {isRecallPending ? (
            <>
              <Loader2
                className="h-4 w-4 animate-spin motion-reduce:animate-none"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>Đang gọi lại…</span>
            </>
          ) : (
            'Gọi lại'
          )}
        </Button>
        <Button
          size="sm"
          onClick={() => onServe(ticket)}
          disabled={isBusy}
          aria-busy={isServePending ? 'true' : undefined}
          aria-keyshortcuts={shortcutsEnabled ? COUNTER_SHORTCUT_KEYS.serve : undefined}
        >
          {isServePending ? (
            <>
              <Loader2
                className="h-4 w-4 animate-spin motion-reduce:animate-none"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>Đang tiếp nhận…</span>
            </>
          ) : (
            'Tiếp nhận phục vụ'
          )}
        </Button>
        <span
          data-testid={`no-show-wrapper-${ticket.id}`}
          aria-disabled={noShowLocked ? 'true' : undefined}
          className="group relative inline-flex"
        >
          <Button
            variant="destructive"
            size="sm"
            onClick={() => onNoShow(ticket)}
            disabled={isBusy}
            aria-busy={isNoShowPending ? 'true' : undefined}
            aria-disabled={noShowLocked ? 'true' : undefined}
            aria-describedby={noShowLocked ? `no-show-tooltip-${ticket.id}` : undefined}
            aria-keyshortcuts={shortcutsEnabled ? COUNTER_SHORTCUT_KEYS.noShow : undefined}
            className="aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
          >
            {isNoShowPending ? (
              <>
                <Loader2
                  className="h-4 w-4 animate-spin motion-reduce:animate-none"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span>Đang đánh dấu…</span>
              </>
            ) : (
              'Vắng mặt'
            )}
          </Button>
          {noShowLocked && (
            <span
              id={`no-show-tooltip-${ticket.id}`}
              role="tooltip"
              data-testid={`no-show-tooltip-${ticket.id}`}
              className="pointer-events-none absolute left-0 top-full z-20 mt-1 hidden whitespace-nowrap rounded-nt-control border border-nt-rule-strong bg-nt-ink px-2 py-1 text-xs font-medium text-nt-surface shadow-nt-popover group-hover:block group-focus-within:block"
            >
              {NO_SHOW_LOCKED_MESSAGE}
            </span>
          )}
        </span>
      </div>
    </div>
  );
}

export interface ServingTicketCardProps {
  ticket: CounterBoardTicket;
  isBusy: boolean;
  pendingAction?: PendingCounterAction | null;
  onComplete: (ticket: CounterBoardTicket) => void;
  serviceStandardDuration?: number | null;
  serverNowMs?: number;
  autoCompletionEnabled?: boolean;
  shortcutsEnabled?: boolean;
}

/**
 * SERVING column card with the internal Service Point name, the live elapsed
 * service timer, and the Complete action.
 */
export function ServingTicketCard({
  ticket,
  isBusy,
  pendingAction = null,
  onComplete,
  serviceStandardDuration = null,
  serverNowMs = Number.NaN,
  autoCompletionEnabled = true,
  shortcutsEnabled = true,
}: ServingTicketCardProps) {
  const staffName = ticket.counterStaffName?.trim() || 'Chưa ghi nhận';
  const providerName = ticket.providerName?.trim() || 'Chưa phân công';
  const isCompletePending =
    pendingAction?.type === 'complete' && pendingAction.ticketId === ticket.id;

  return (
    <div
      data-testid={`serving-card-${ticket.id}`}
      data-ticket-id={ticket.id}
      data-card-status="SERVING"
      tabIndex={-1}
      aria-label={`Phiếu ${ticket.ticketCode}`}
      className="rounded-nt-pane border border-nt-rule bg-nt-surface p-3 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-nt-brand/25"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-tabular font-mono text-base font-semibold text-nt-ink">
            {ticket.ticketCode}
          </span>
          <CustomerTypeBadge ticket={ticket} />
        </div>
      </div>

      <dl className="mt-2 space-y-1 text-xs text-nt-ink-muted">
        <div className="flex gap-1">
          <dt>Nhân viên quầy:</dt>
          <dd className="font-medium text-nt-ink">{staffName}</dd>
        </div>
        <div className="flex gap-1">
          <dt>Điểm phục vụ:</dt>
          <dd className="font-medium text-nt-ink">{providerName}</dd>
        </div>
      </dl>

      <div className="mt-2">
        <p className="text-[11px] font-medium text-nt-ink-subtle">Thời gian phục vụ</p>
        <div data-slot="serving-timer" data-testid={`serving-timer-${ticket.id}`}>
          <ServingServiceTimer
            ticket={ticket}
            serviceStandardDuration={serviceStandardDuration}
            serverNowMs={serverNowMs}
            autoCompletionEnabled={autoCompletionEnabled}
          />
        </div>
      </div>

      <div className="mt-3">
        <Button
          size="sm"
          onClick={() => onComplete(ticket)}
          disabled={isBusy}
          aria-busy={isCompletePending ? 'true' : undefined}
          aria-keyshortcuts={shortcutsEnabled ? COUNTER_SHORTCUT_KEYS.complete : undefined}
        >
          {isCompletePending ? (
            <>
              <Loader2
                className="h-4 w-4 animate-spin motion-reduce:animate-none"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>Đang hoàn thành…</span>
            </>
          ) : (
            'Hoàn thành'
          )}
        </Button>
      </div>
    </div>
  );
}

export interface WaitingTicketCardProps {
  ticket: CounterBoardTicket;
}

/**
 * WAITING column card. Preserves backend priority order, marks APPOINTMENT
 * cards with the 3px pine-teal stripe and Đặt hẹn badge, and visually disables
 * cards only when the backend supplies `callEligible=false`.
 */
export function WaitingTicketCard({ ticket }: WaitingTicketCardProps) {
  const locked = isWaitingTicketLocked(ticket);
  const appointment = ticket.customerType === 'APPOINTMENT';

  return (
    <div
      data-testid={`waiting-card-${ticket.id}`}
      data-ticket-id={ticket.id}
      data-appointment={appointment ? 'true' : 'false'}
      data-locked={locked ? 'true' : 'false'}
      aria-disabled={locked ? 'true' : undefined}
      className={cn(
        'rounded-nt-pane border border-nt-rule bg-nt-surface p-3',
        appointment && 'border-l-[3px] border-l-nt-brand',
        locked && 'cursor-not-allowed opacity-60'
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-tabular font-mono text-base font-semibold text-nt-ink">
            {ticket.ticketCode}
          </span>
          <CustomerTypeBadge ticket={ticket} />
        </div>
      </div>

      <div className="mt-2 space-y-1 text-xs text-nt-ink-muted">
        {ticket.waitingMinutes !== null && <p>Đã chờ {ticket.waitingMinutes} phút</p>}
        {locked && ticket.callIneligibilityReason && (
          <p className="font-medium text-nt-crimson-ink">{ticket.callIneligibilityReason}</p>
        )}
      </div>
    </div>
  );
}
