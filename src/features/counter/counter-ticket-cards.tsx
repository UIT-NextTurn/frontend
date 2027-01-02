'use client';

import { LoaderCircle } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { SemanticStatusBadge } from '@/components/ui/semantic-status-badge';
import { Tooltip } from '@/components/ui/tooltip';
import { getCallLabelDiffNote, isWaitingTicketLocked } from './counter-queue-view';
import { COUNTER_SHORTCUT_KEYS } from './counter-keyboard-shortcuts';
import { ServingServiceTimer } from './counter-serving-timer';
import type { CounterBoardTicket } from './counter-snapshot.schema';
import { evaluateNoShowGate } from './counter-workstation-timing';
import { focusRing } from '@/lib/focus-ring';
import { cn } from '@/lib/utils';

function CustomerTypeBadge({ ticket }: { ticket: CounterBoardTicket }) {
  if (!ticket.customerType) {
    return null;
  }
  return (
    <SemanticStatusBadge
      status={ticket.customerType}
      className="h-7 px-2.5 py-0 text-sm leading-none"
    />
  );
}

export interface PendingCounterAction {
  type: 'call-next' | 'recall' | 'serve' | 'complete' | 'no-show' | 'reassign' | 'immediate-intake';
  ticketId?: string;
}

export interface CallingTicketCardProps {
  ticket: CounterBoardTicket;
  isClaimed: boolean;
  isHighlighted?: boolean;
  deskCallLabel: string;
  isBusy: boolean;
  pendingAction?: PendingCounterAction | null;
  serverNowMs?: number;
  isReassignBlocked?: boolean;
  blockedReason?: string | null;
  onRecall: (ticket: CounterBoardTicket) => void;
  onServe: (ticket: CounterBoardTicket) => void;
  onNoShow: (ticket: CounterBoardTicket) => void;
  onReassign?: (ticket: CounterBoardTicket) => void;
  registerRef?: (ticketId: string, element: HTMLDivElement | null) => void;
  shortcutsEnabled?: boolean;
}

/**
 * CALLING column card. Shows the clerk's local ownership badge, clerk name,
 * snapshotted Call Label, inline label-diff note, and a guided action footer
 * that tracks no-show unlock progress and highlights the recommended next step.
 */
export function CallingTicketCard({
  ticket,
  isClaimed,
  isHighlighted = false,
  deskCallLabel,
  isBusy,
  pendingAction = null,
  serverNowMs = Number.NaN,
  isReassignBlocked = false,
  blockedReason = null,
  onRecall,
  onServe,
  onNoShow,
  onReassign,
  registerRef,
  shortcutsEnabled = true,
}: CallingTicketCardProps) {
  const label = ticket.counterLabel?.trim() || 'Chưa ghi nhận';
  const staffName = ticket.counterStaffName?.trim() || 'Chưa ghi nhận';
  const diffNote = getCallLabelDiffNote(ticket, deskCallLabel);
  const appointedProviderName = ticket.providerId
    ? ticket.providerName?.trim() || 'Chưa phân công'
    : null;
  const noShowGate = evaluateNoShowGate(ticket, serverNowMs);
  const noShowLocked = !noShowGate.unlocked;
  const isRecallRecommended = noShowGate.recommendedAction === 'recall';
  const isNoShowRecommended = noShowGate.recommendedAction === 'no-show';
  const isRecallPending = pendingAction?.type === 'recall' && pendingAction.ticketId === ticket.id;
  const isServePending = pendingAction?.type === 'serve' && pendingAction.ticketId === ticket.id;
  const isNoShowPending = pendingAction?.type === 'no-show' && pendingAction.ticketId === ticket.id;

  return (
    <div
      ref={(element) => {
        registerRef?.(ticket.id, element);
      }}
      role="region"
      data-testid={`calling-card-${ticket.id}`}
      data-ticket-id={ticket.id}
      data-claimed={isClaimed ? 'true' : 'false'}
      data-appointed={appointedProviderName ? 'true' : 'false'}
      data-highlighted={isHighlighted ? 'true' : 'false'}
      tabIndex={-1}
      aria-label={`Phiếu ${ticket.ticketCode}`}
      className={cn(
        'rounded-nt-pane border bg-nt-surface transition-shadow duration-150',
        focusRing(),
        isClaimed ? 'border-2 border-nt-amber-border shadow-nt-calling' : 'border-nt-rule',
        isHighlighted && 'ring-2 ring-nt-amber-border ring-offset-2'
      )}
    >
      <div className="rounded-t-nt-pane p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex h-7 items-center font-tabular font-mono text-base font-semibold leading-none text-nt-ink">
              {ticket.ticketCode}
            </span>
            <CustomerTypeBadge ticket={ticket} />
          </div>
          {isClaimed && (
            <span className="inline-flex h-7 items-center rounded-nt-control border border-nt-amber-border bg-nt-amber-wash px-2.5 text-xs font-semibold leading-none text-nt-amber-ink">
              Của bạn
            </span>
          )}
        </div>

        <dl className="mt-2 space-y-1 text-xs text-nt-ink-muted">
          <div className="flex items-center justify-between gap-2">
            <dt>Nhân viên quầy:</dt>
            <dd className="font-medium text-nt-ink">{staffName}</dd>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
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
        </dl>

        {diffNote && (
          <p data-testid="call-label-diff-note" className="mt-2 text-[11px] text-nt-ink-muted">
            {diffNote}
          </p>
        )}

        {appointedProviderName && (
          <p
            data-testid="calling-appointed-provider"
            className="mt-2 rounded-nt-control border border-nt-brand-border bg-nt-brand-wash px-2 py-1 text-xs font-medium text-nt-brand"
          >
            Đặt hẹn: {appointedProviderName}
          </p>
        )}

        {isReassignBlocked && blockedReason && (
          <p
            data-testid={`calling-blocked-reason-${ticket.id}`}
            className="mt-2 rounded-nt-control border border-nt-amber-border bg-nt-amber-wash px-2 py-1 text-[11px] font-medium text-nt-amber-ink"
          >
            {blockedReason}
          </p>
        )}
      </div>

      <div
        data-testid={`calling-action-footer-${ticket.id}`}
        data-recommended-action={noShowGate.recommendedAction}
        className={cn(
          'space-y-2.5 rounded-b-nt-pane border-t p-3',
          noShowLocked
            ? 'border-nt-amber-border/40 bg-nt-amber-wash/40'
            : 'border-nt-crimson-border/60 bg-nt-crimson-wash/35'
        )}
      >
        <div className="space-y-1">
          <span
            data-testid={`calling-no-show-badge-${ticket.id}`}
            className={cn(
              'inline-flex items-center rounded-nt-control border px-2 py-0.5 font-tabular font-mono text-[11px] font-medium',
              noShowLocked
                ? 'border-nt-amber-border/70 bg-nt-amber-wash text-nt-amber-ink'
                : 'border-nt-crimson-border bg-nt-crimson-wash text-nt-crimson-ink'
            )}
          >
            {noShowGate.statusBadgeLabel}
          </span>
          <p
            data-testid={`calling-guidance-${ticket.id}`}
            className="text-xs leading-snug text-nt-ink-muted"
          >
            {noShowGate.guidanceText}
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <Button
              variant={isRecallRecommended ? 'warning-wash' : 'secondary'}
              size="sm"
              onClick={() => onRecall(ticket)}
              disabled={isBusy}
              aria-busy={isRecallPending ? 'true' : undefined}
              aria-keyshortcuts={shortcutsEnabled ? COUNTER_SHORTCUT_KEYS.recall : undefined}
              data-recommended={isRecallRecommended ? 'true' : 'false'}
              className="flex-auto"
            >
              {isRecallPending ? (
                <>
                  <LoaderCircle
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
              className="flex-auto"
            >
              {isServePending ? (
                <>
                  <LoaderCircle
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
          </div>
          <Tooltip
            content={noShowGate.lockedMessage}
            disabled={!noShowLocked}
            testId={`no-show-tooltip-${ticket.id}`}
            contentClassName="max-w-xs whitespace-normal"
          >
            <Button
              variant="destructive"
              size="sm"
              onClick={() => onNoShow(ticket)}
              disabled={isBusy}
              aria-busy={isNoShowPending ? 'true' : undefined}
              aria-disabled={noShowLocked ? 'true' : undefined}
              aria-keyshortcuts={shortcutsEnabled ? COUNTER_SHORTCUT_KEYS.noShow : undefined}
              data-recommended={isNoShowRecommended ? 'true' : 'false'}
              className={cn(
                'w-full aria-disabled:cursor-not-allowed aria-disabled:opacity-60',
                isNoShowRecommended && 'shadow-sm'
              )}
            >
              {isNoShowPending ? (
                <>
                  <LoaderCircle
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
          </Tooltip>

          {isReassignBlocked && onReassign && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid={`calling-reassign-${ticket.id}`}
              disabled={isBusy}
              onClick={() => onReassign(ticket)}
              className="w-full cursor-pointer"
            >
              Chuyển Điểm phục vụ
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

export interface ServingTicketCardProps {
  ticket: CounterBoardTicket;
  isBusy: boolean;
  isSelected?: boolean;
  onSelect?: (ticketId: string) => void;
  pendingAction?: PendingCounterAction | null;
  onComplete: (ticket: CounterBoardTicket) => void;
  serviceStandardDuration?: number | null;
  serverNowMs?: number;
  serverClockOffsetMs?: number | null;
  autoCompletionEnabled?: boolean;
  shortcutsEnabled?: boolean;
}

/**
 * SERVING column card with explicit keyboard/pointer selection state, the
 * internal Service Point name, the live elapsed service timer, and the
 * Complete action.
 */
export function ServingTicketCard({
  ticket,
  isBusy,
  isSelected = false,
  onSelect,
  pendingAction = null,
  onComplete,
  serviceStandardDuration = null,
  serverNowMs = Number.NaN,
  serverClockOffsetMs,
  autoCompletionEnabled = true,
  shortcutsEnabled = true,
}: ServingTicketCardProps) {
  const staffName = ticket.counterStaffName?.trim() || 'Chưa ghi nhận';
  const providerName = ticket.providerName?.trim() || 'Chưa phân công';
  const isCompletePending =
    pendingAction?.type === 'complete' && pendingAction.ticketId === ticket.id;

  return (
    <div
      role="region"
      data-testid={`serving-card-${ticket.id}`}
      data-ticket-id={ticket.id}
      data-card-status="SERVING"
      data-selected={isSelected ? 'true' : 'false'}
      aria-label={`Phiếu ${ticket.ticketCode}`}
      className={cn(
        'relative overflow-hidden rounded-nt-pane bg-nt-surface transition-colors duration-150',
        isSelected
          ? 'border-2 border-nt-brand shadow-sm'
          : 'border border-nt-rule hover:border-nt-rule-strong'
      )}
    >
      <div
        className={cn(
          'flex flex-wrap items-center justify-between gap-2 px-3 py-2.5',
          isSelected && 'border-b border-nt-brand-border/60 bg-nt-brand-wash'
        )}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            size="xs"
            aria-pressed={isSelected}
            aria-label={`Chọn phiếu ${ticket.ticketCode}`}
            onClick={() => onSelect?.(ticket.id)}
            className={cn(
              'h-7 min-h-0 cursor-pointer px-0 py-0 font-tabular font-mono text-base font-semibold leading-none hover:bg-transparent after:absolute after:inset-0 after:content-[""]',
              focusRing(),
              isSelected ? 'text-nt-brand' : 'text-nt-ink'
            )}
          >
            {ticket.ticketCode}
          </Button>
          <CustomerTypeBadge ticket={ticket} />
        </div>
        {isSelected && (
          <span
            data-testid={`serving-selected-badge-${ticket.id}`}
            className="inline-flex h-7 items-center rounded-nt-control bg-nt-brand px-2.5 text-xs font-semibold leading-none text-nt-on-brand"
          >
            {shortcutsEnabled ? `Đang chọn · ${COUNTER_SHORTCUT_KEYS.complete}` : 'Đang chọn'}
          </span>
        )}
      </div>

      <div className={cn('px-3 pb-3', isSelected ? 'pt-2.5' : 'pt-0')}>
        <dl className="space-y-1 text-xs text-nt-ink-muted">
          <div className="flex gap-1">
            <dt>Nhân viên quầy:</dt>
            <dd className="font-medium text-nt-ink">{staffName}</dd>
          </div>
          <div className="flex gap-1">
            <dt>Điểm phục vụ:</dt>
            <dd className="font-medium text-nt-ink">{providerName}</dd>
          </div>
        </dl>

        <div className="mt-2.5 flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-[11px] font-medium text-nt-ink-subtle">Thời gian phục vụ</p>
            <div data-slot="serving-timer" data-testid={`serving-timer-${ticket.id}`}>
              <ServingServiceTimer
                ticket={ticket}
                serviceStandardDuration={serviceStandardDuration}
                serverNowMs={serverClockOffsetMs === undefined ? serverNowMs : undefined}
                serverClockOffsetMs={serverClockOffsetMs}
                autoCompletionEnabled={autoCompletionEnabled}
              />
            </div>
          </div>

          <Button
            variant={isSelected ? 'default' : 'secondary'}
            size="sm"
            onClick={() => onComplete(ticket)}
            disabled={isBusy}
            aria-busy={isCompletePending ? 'true' : undefined}
            aria-keyshortcuts={
              shortcutsEnabled && isSelected ? COUNTER_SHORTCUT_KEYS.complete : undefined
            }
            className="relative z-10"
          >
            {isCompletePending ? (
              <>
                <LoaderCircle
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
    </div>
  );
}

export interface WaitingTicketCardProps {
  ticket: CounterBoardTicket;
  isReassignBlocked?: boolean;
  blockedReason?: string | null;
  isBusy?: boolean;
  onReassign?: (ticket: CounterBoardTicket) => void;
}

/**
 * WAITING column card. Preserves backend priority order, marks APPOINTMENT
 * cards with the 3px pine-teal stripe and Đặt hẹn badge, visually disables
 * cards only when the backend supplies `callEligible=false`, and surfaces an
 * explicit recovery button when an appointed ticket is blocked.
 */
export function WaitingTicketCard({
  ticket,
  isReassignBlocked = false,
  blockedReason = null,
  isBusy = false,
  onReassign,
}: WaitingTicketCardProps) {
  const locked = isWaitingTicketLocked(ticket);
  const appointment = ticket.customerType === 'APPOINTMENT';
  const appointedProviderName = ticket.providerId
    ? ticket.providerName?.trim() || 'Chưa phân công'
    : null;
  const effectiveBlockedReason =
    blockedReason && blockedReason !== ticket.callIneligibilityReason ? blockedReason : null;

  return (
    <div
      data-testid={`waiting-card-${ticket.id}`}
      data-ticket-id={ticket.id}
      data-appointment={appointment ? 'true' : 'false'}
      data-locked={locked ? 'true' : 'false'}
      className={cn(
        'rounded-nt-pane border p-3',
        locked
          ? 'cursor-not-allowed border-dashed border-nt-rule-strong bg-nt-paper'
          : 'border-nt-rule bg-nt-surface',
        appointment && 'border-l-[3px] border-l-nt-brand'
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={cn(
              'inline-flex h-7 items-center font-tabular font-mono text-base font-semibold leading-none',
              locked ? 'text-nt-ink-muted' : 'text-nt-ink'
            )}
          >
            {ticket.ticketCode}
          </span>
          <CustomerTypeBadge ticket={ticket} />
        </div>
      </div>

      <div className="mt-2 space-y-1 text-xs text-nt-ink-muted">
        {ticket.waitingMinutes !== null && <p>Đã chờ {ticket.waitingMinutes} phút</p>}
        {appointedProviderName && isReassignBlocked && (
          <p
            data-testid="waiting-appointed-provider"
            className="rounded-nt-control border border-nt-brand-border bg-nt-brand-wash px-2 py-1 font-medium text-nt-brand"
          >
            Đặt hẹn: {appointedProviderName}
          </p>
        )}
        {locked && ticket.callIneligibilityReason && (
          <p className="font-medium text-nt-crimson-ink">{ticket.callIneligibilityReason}</p>
        )}
        {effectiveBlockedReason && isReassignBlocked && (
          <p
            data-testid={`waiting-blocked-reason-${ticket.id}`}
            className="font-medium text-nt-amber-ink"
          >
            {effectiveBlockedReason}
          </p>
        )}
      </div>

      {isReassignBlocked && onReassign && (
        <div className="mt-2.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid={`waiting-reassign-${ticket.id}`}
            disabled={isBusy}
            onClick={() => onReassign(ticket)}
            className="w-full cursor-pointer"
          >
            Chuyển Điểm phục vụ
          </Button>
        </div>
      )}
    </div>
  );
}
