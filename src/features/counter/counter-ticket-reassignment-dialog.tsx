'use client';

import { LoaderCircle } from 'lucide-react';
import { useMemo, useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { focusRing } from '@/lib/focus-ring';
import { cn } from '@/lib/utils';

import type { CounterReservationEvaluation } from './counter-appointment-reservation';
import { REASSIGNMENT_COPY } from './counter-intake-copy';
import { AUTO_BALANCE_LABEL } from './counter-service-point-dispatch';
import type { CounterBoardTicket, CounterServicePointLoad } from './counter-snapshot.schema';
import { buildReassignmentServicePointOptions } from './counter-ticket-reassignment';

const MAX_REASSIGN_REASON_LENGTH = 500;
const AUTO_SELECTION_VALUE = '__AUTO__';

export interface ReassignmentSubmissionPayload {
  providerId?: string;
  autoRoute?: boolean;
  reason?: string;
}

export interface CounterTicketReassignmentDialogProps {
  open: boolean;
  sessionKey: number;
  ticket: CounterBoardTicket | null;
  blockedReason: string | null;
  servicePoints: CounterServicePointLoad[];
  evaluation: CounterReservationEvaluation;
  isPending: boolean;
  pendingMode: 'reassign' | 'immediate-intake' | null;
  errorMessage: string | null;
  reasonError?: string | null;
  onReasonChange?: () => void;
  onCancel: () => void;
  onConfirmReassign: (payload: ReassignmentSubmissionPayload) => void;
  onConfirmImmediateIntake: (payload: ReassignmentSubmissionPayload) => void;
  onCloseAutoFocus?: (event: Event) => void;
}

interface ReassignmentDialogBodyProps {
  ticket: CounterBoardTicket;
  blockedReason: string | null;
  servicePoints: CounterServicePointLoad[];
  evaluation: CounterReservationEvaluation;
  isPending: boolean;
  pendingMode: 'reassign' | 'immediate-intake' | null;
  errorMessage: string | null;
  reasonError?: string | null;
  onReasonChange?: () => void;
  onCancel: () => void;
  onConfirmReassign: (payload: ReassignmentSubmissionPayload) => void;
  onConfirmImmediateIntake: (payload: ReassignmentSubmissionPayload) => void;
}

function buildSubmissionPayload(selection: string, reason: string): ReassignmentSubmissionPayload {
  const trimmedReason = reason.trim();
  const target =
    selection === AUTO_SELECTION_VALUE ? { autoRoute: true } : { providerId: selection };
  return {
    ...target,
    ...(trimmedReason.length > 0 ? { reason: trimmedReason } : {}),
  };
}

function ReassignmentDialogBody({
  ticket,
  blockedReason,
  servicePoints,
  evaluation,
  isPending,
  pendingMode,
  errorMessage,
  reasonError = null,
  onReasonChange,
  onCancel,
  onConfirmReassign,
  onConfirmImmediateIntake,
}: ReassignmentDialogBodyProps) {
  const [selection, setSelection] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [consentConfirmed, setConsentConfirmed] = useState(false);

  const currentProviderName = ticket.providerName?.trim() || 'Chưa phân công';
  const statusLabel = ticket.status === 'CALLING' ? 'Đang gọi' : 'Đang chờ';

  const { options, eligibleCount } = useMemo(
    () =>
      buildReassignmentServicePointOptions({
        servicePoints,
        evaluation,
        currentProviderId: ticket.providerId,
      }),
    [servicePoints, evaluation, ticket.providerId]
  );

  const selectedOptionValid =
    selection === AUTO_SELECTION_VALUE ||
    options.some((option) => option.providerId === selection && option.eligible);
  const isStaleSelection =
    selection !== null && selection !== AUTO_SELECTION_VALUE && !selectedOptionValid;

  const canReassign = !isPending && consentConfirmed && selectedOptionValid;
  const canImmediateIntake = canReassign && eligibleCount > 0;
  const isReassignPending = isPending && pendingMode === 'reassign';
  const isImmediatePending = isPending && pendingMode === 'immediate-intake';

  const submit = (handler: (payload: ReassignmentSubmissionPayload) => void) => {
    if (!selection || !selectedOptionValid || !consentConfirmed || isPending) {
      return;
    }
    handler(buildSubmissionPayload(selection, reason));
  };

  return (
    <>
      <DialogHeader className="pr-10">
        <DialogTitle>{REASSIGNMENT_COPY.heading}</DialogTitle>
        <DialogDescription>
          Phiếu{' '}
          <span className="font-tabular font-mono font-semibold text-nt-ink">
            {ticket.ticketCode}
          </span>{' '}
          ({statusLabel}) đang đặt hẹn với{' '}
          <span className="font-semibold text-nt-ink">{currentProviderName}</span>. Chỉ chuyển sau
          khi khách hàng xác nhận đồng ý.
        </DialogDescription>
      </DialogHeader>

      <div className="mt-4 space-y-4">
        {blockedReason && (
          <p
            data-testid="reassignment-blocked-reason"
            className="rounded-nt-control border border-nt-amber-border bg-nt-amber-wash px-3 py-2 text-xs font-medium text-nt-amber-ink"
          >
            {blockedReason}
          </p>
        )}

        {errorMessage && (
          <Alert variant="destructive" data-testid="reassignment-dialog-error">
            <AlertDescription>{errorMessage}</AlertDescription>
          </Alert>
        )}

        <fieldset className="space-y-2" disabled={isPending}>
          <legend className="text-xs font-semibold text-nt-ink">
            Chọn Điểm phục vụ thay thế hoặc {AUTO_BALANCE_LABEL}
          </legend>

          <div
            role="radiogroup"
            aria-label="Chọn Điểm phục vụ thay thế"
            className="max-h-56 space-y-2 overflow-y-auto pr-1"
          >
            <label
              className={cn(
                'flex cursor-pointer items-start gap-2.5 rounded-nt-control border px-3 py-2 text-xs transition-colors',
                selection === AUTO_SELECTION_VALUE
                  ? 'border-nt-brand bg-nt-brand-wash'
                  : 'border-nt-rule-strong bg-nt-well hover:bg-nt-brand-wash/60'
              )}
            >
              <input
                type="radio"
                name="reassign-service-point"
                value={AUTO_SELECTION_VALUE}
                checked={selection === AUTO_SELECTION_VALUE}
                onChange={() => setSelection(AUTO_SELECTION_VALUE)}
                className={cn('mt-0.5 h-4 w-4 accent-nt-brand', focusRing())}
              />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-nt-ink">{AUTO_BALANCE_LABEL}</span>
                <span className="mt-0.5 block text-[11px] text-nt-ink-muted">
                  Nền tảng tự động chọn Điểm phục vụ khả dụng phù hợp nhất.
                </span>
              </span>
            </label>

            {options.map((option) => (
              <label
                key={option.key}
                data-testid={`reassign-option-${option.providerId}`}
                data-state={option.state}
                className={cn(
                  'flex items-start gap-2.5 rounded-nt-control border px-3 py-2 text-xs transition-colors',
                  option.eligible ? 'cursor-pointer' : 'cursor-not-allowed opacity-70',
                  selection === option.providerId
                    ? 'border-nt-brand bg-nt-brand-wash'
                    : 'border-nt-rule-strong bg-nt-surface',
                  option.eligible && 'hover:bg-nt-brand-wash/60'
                )}
              >
                <input
                  type="radio"
                  name="reassign-service-point"
                  value={option.providerId}
                  checked={selection === option.providerId}
                  disabled={!option.eligible}
                  onChange={() => setSelection(option.providerId)}
                  className={cn('mt-0.5 h-4 w-4 accent-nt-brand', focusRing())}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-nt-ink">{option.fullName}</span>
                    <span
                      className={cn(
                        'text-[11px] font-medium',
                        option.eligible ? 'text-nt-brand' : 'text-nt-crimson-ink'
                      )}
                    >
                      {option.availabilityLabel}
                    </span>
                  </span>
                  {option.reservationLabel && (
                    <span className="mt-0.5 block text-[11px] font-medium text-nt-amber-ink">
                      {option.reservationLabel}
                    </span>
                  )}
                  {option.commitmentLabel && (
                    <span className="mt-0.5 block text-[11px] text-nt-ink-muted">
                      {option.commitmentLabel}
                    </span>
                  )}
                  <span className="mt-0.5 block text-[11px] text-nt-ink-muted">
                    Đang phục vụ: {option.busyServingCount}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {isStaleSelection && (
          <p
            role="alert"
            data-testid="reassignment-stale-selection-note"
            className="text-xs font-medium text-nt-crimson-ink"
          >
            Điểm phục vụ đã chọn trước đó hiện không còn khả dụng. Vui lòng chọn Điểm phục vụ khác
            hoặc {AUTO_BALANCE_LABEL}.
          </p>
        )}

        {eligibleCount === 0 && (
          <p
            data-testid="reassignment-no-eligible-note"
            className="text-xs leading-relaxed text-nt-ink-muted"
          >
            Hiện chưa có Điểm phục vụ khả dụng để tiếp nhận ngay. Bạn vẫn có thể chọn{' '}
            {AUTO_BALANCE_LABEL} để chuyển phiếu trong hàng chờ.
          </p>
        )}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="reassign-reason-input" className="text-xs font-semibold text-nt-ink">
              {REASSIGNMENT_COPY.reasonLabel}
            </Label>
            <span className="font-tabular font-mono text-[11px] text-nt-ink-subtle">
              {reason.length}/{MAX_REASSIGN_REASON_LENGTH}
            </span>
          </div>
          <Textarea
            id="reassign-reason-input"
            value={reason}
            maxLength={MAX_REASSIGN_REASON_LENGTH}
            disabled={isPending}
            placeholder="Ví dụ: Điểm phục vụ ban đầu đang bận kéo dài, khách hàng đồng ý chuyển"
            aria-invalid={reasonError ? 'true' : undefined}
            aria-describedby={reasonError ? 'reassign-reason-error' : undefined}
            onChange={(event) => {
              setReason(event.target.value.slice(0, MAX_REASSIGN_REASON_LENGTH));
              onReasonChange?.();
            }}
            className="min-h-[72px] text-xs"
          />
          {reasonError && (
            <p
              id="reassign-reason-error"
              role="alert"
              className="text-xs font-medium text-nt-crimson-ink"
            >
              {reasonError}
            </p>
          )}
        </div>

        <label className="flex cursor-pointer items-start gap-2.5 rounded-nt-control border border-nt-rule-strong bg-nt-well px-3 py-2.5 text-xs text-nt-ink">
          <input
            id="reassign-consent-checkbox"
            type="checkbox"
            checked={consentConfirmed}
            disabled={isPending}
            onChange={(event) => setConsentConfirmed(event.target.checked)}
            className={cn('mt-0.5 h-4 w-4 accent-nt-brand', focusRing())}
          />
          <span className="font-medium leading-snug">{REASSIGNMENT_COPY.consentLabel}</span>
        </label>
      </div>

      <DialogFooter className="mt-5">
        <Button type="button" variant="secondary" onClick={onCancel} disabled={isPending}>
          Hủy
        </Button>
        <Button
          type="button"
          variant={eligibleCount > 0 ? 'outline' : 'default'}
          data-testid="confirm-reassign-button"
          disabled={!canReassign}
          aria-busy={isReassignPending ? 'true' : undefined}
          onClick={() => submit(onConfirmReassign)}
        >
          {isReassignPending ? (
            <>
              <LoaderCircle
                className="h-4 w-4 animate-spin motion-reduce:animate-none"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>{REASSIGNMENT_COPY.submittingLabel}</span>
            </>
          ) : (
            REASSIGNMENT_COPY.confirmLabel
          )}
        </Button>
        <Button
          type="button"
          variant="default"
          data-testid="confirm-immediate-intake-button"
          disabled={!canImmediateIntake}
          aria-busy={isImmediatePending ? 'true' : undefined}
          onClick={() => submit(onConfirmImmediateIntake)}
        >
          {isImmediatePending ? (
            <>
              <LoaderCircle
                className="h-4 w-4 animate-spin motion-reduce:animate-none"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>Đang tiếp nhận…</span>
            </>
          ) : (
            'Chuyển và tiếp nhận ngay'
          )}
        </Button>
      </DialogFooter>
    </>
  );
}

/**
 * Accessible modal for Consensual Service Point Reassignment and optional
 * Immediate Intake into `SERVING` for blocked appointed `WAITING` or `CALLING`
 * Queue Tickets.
 */
export function CounterTicketReassignmentDialog({
  open,
  sessionKey,
  ticket,
  blockedReason,
  servicePoints,
  evaluation,
  isPending,
  pendingMode,
  errorMessage,
  reasonError = null,
  onReasonChange,
  onCancel,
  onConfirmReassign,
  onConfirmImmediateIntake,
  onCloseAutoFocus,
}: CounterTicketReassignmentDialogProps) {
  return (
    <Dialog
      open={open && ticket !== null}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isPending) {
          onCancel();
        }
      }}
    >
      <DialogContent
        preventClose={isPending}
        onCloseAutoFocus={onCloseAutoFocus}
        className="max-w-[520px] p-5"
      >
        {ticket ? (
          <ReassignmentDialogBody
            key={`${ticket.id}-${sessionKey}`}
            ticket={ticket}
            blockedReason={blockedReason}
            servicePoints={servicePoints}
            evaluation={evaluation}
            isPending={isPending}
            pendingMode={pendingMode}
            errorMessage={errorMessage}
            reasonError={reasonError}
            onReasonChange={onReasonChange}
            onCancel={onCancel}
            onConfirmReassign={onConfirmReassign}
            onConfirmImmediateIntake={onConfirmImmediateIntake}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
