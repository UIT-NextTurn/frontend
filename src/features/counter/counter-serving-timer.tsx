'use client';

import { cn } from '@/lib/utils';
import type { CounterBoardTicket } from './counter-snapshot.schema';
import { evaluateServingTimer, type ServingTimerTone } from './counter-workstation-timing';

export interface ServingServiceTimerProps {
  ticket: Pick<CounterBoardTicket, 'id' | 'servedAt' | 'ticketCode'>;
  serviceStandardDuration: number | null;
  serverNowMs: number;
  autoCompletionEnabled: boolean;
}

const TONE_CLASSES: Record<ServingTimerTone, string> = {
  normal: 'text-nt-brand',
  overtime:
    'rounded-nt-control border border-nt-amber-border bg-nt-amber-wash px-2 py-1 text-nt-amber-ink',
  auto_complete_imminent:
    'rounded-nt-control border border-nt-crimson-border bg-nt-crimson-wash px-2 py-1 text-nt-crimson-ink',
};

/**
 * Live `mm:ss` elapsed service timer for SERVING cards. Escalates to Signal
 * Amber at 100% of the standard duration and Clinical Crimson at 150% while
 * Tenant auto-completion is enabled.
 */
export function ServingServiceTimer({
  ticket,
  serviceStandardDuration,
  serverNowMs,
  autoCompletionEnabled,
}: ServingServiceTimerProps) {
  const evaluation = evaluateServingTimer({
    servedAt: ticket.servedAt,
    serviceStandardDuration,
    serverNowMs,
    autoCompletionEnabled,
  });

  return (
    <div
      data-testid={`serving-timer-content-${ticket.id}`}
      data-tone={evaluation.tone}
      className={TONE_CLASSES[evaluation.tone]}
    >
      <span
        data-testid={`serving-elapsed-${ticket.id}`}
        className="font-tabular font-mono text-lg font-semibold"
      >
        {evaluation.elapsedLabel}
      </span>
      {evaluation.statusLabel && (
        <p
          data-testid={`serving-timer-status-${ticket.id}`}
          className={cn(
            'text-[11px] font-semibold',
            evaluation.tone === 'auto_complete_imminent'
              ? 'text-nt-crimson-ink'
              : 'text-nt-amber-ink'
          )}
        >
          {evaluation.statusLabel}
        </p>
      )}
      {evaluation.autoCompleteNote && (
        <p
          data-testid={`serving-timer-auto-note-${ticket.id}`}
          className="text-[11px] font-medium text-nt-crimson-ink"
        >
          {evaluation.autoCompleteNote}
        </p>
      )}
    </div>
  );
}
