'use client';

import { useMemo } from 'react';

import { TimerDisplay, type TimerMilestone } from '@/components/ui/timer-display';
import { cn } from '@/lib/utils';
import type { CounterBoardTicket } from './counter-snapshot.schema';
import {
  AUTO_COMPLETE_IMMINENT_LABEL,
  AUTO_COMPLETE_NOTE,
  OVERTIME_STATUS_LABEL,
  evaluateServingTimer,
  type ServingTimerTone,
} from './counter-workstation-timing';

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
 * Tenant auto-completion is enabled, announcing only milestone transitions via
 * `TimerDisplay` and `useLiveAnnouncer`.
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

  const elapsedSeconds =
    evaluation.elapsedMs === null ? null : Math.max(0, Math.floor(evaluation.elapsedMs / 1_000));

  const milestones = useMemo<readonly TimerMilestone[]>(() => {
    if (!serviceStandardDuration || serviceStandardDuration <= 0) {
      return [];
    }
    const standardSeconds = serviceStandardDuration * 60;
    const list: TimerMilestone[] = [
      {
        id: 'serving-overtime',
        atSeconds: standardSeconds,
        message: `Phiếu ${ticket.ticketCode}: ${OVERTIME_STATUS_LABEL}.`,
        politeness: 'polite',
      },
    ];
    if (autoCompletionEnabled) {
      list.push({
        id: 'serving-auto-complete-imminent',
        atSeconds: Math.round(standardSeconds * 1.5),
        message: `Phiếu ${ticket.ticketCode}: ${AUTO_COMPLETE_IMMINENT_LABEL} (${AUTO_COMPLETE_NOTE}).`,
        politeness: 'assertive',
      });
    }
    return list;
  }, [autoCompletionEnabled, serviceStandardDuration, ticket.ticketCode]);

  return (
    <div
      data-testid={`serving-timer-content-${ticket.id}`}
      data-tone={evaluation.tone}
      className={TONE_CLASSES[evaluation.tone]}
    >
      <TimerDisplay
        seconds={elapsedSeconds}
        formattedValue={evaluation.elapsedLabel}
        direction="up"
        resetKey={ticket.id}
        milestones={milestones}
        label={`Thời gian phục vụ phiếu ${ticket.ticketCode}`}
        data-testid={`serving-elapsed-${ticket.id}`}
        className="text-lg font-semibold"
      />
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
