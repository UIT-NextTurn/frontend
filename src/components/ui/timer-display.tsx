'use client';

import { useEffect, useRef } from 'react';

import { type LiveAnnouncerPoliteness, useLiveAnnouncer } from '@/components/ui/live-announcer';
import { cn } from '@/lib/utils';

export interface TimerMilestone {
  /** Stable identifier used to ensure each milestone fires at most once per timer cycle. */
  id: string;
  /**
   * Threshold in whole seconds:
   * - `direction="down"`: fires when `seconds <= atSeconds`.
   * - `direction="up"`: fires when `seconds >= atSeconds`.
   */
  atSeconds: number;
  /** Accessible announcement text routed to `useLiveAnnouncer`. */
  message: string;
  /** Politeness level for the milestone announcement (defaults to `polite`). */
  politeness?: LiveAnnouncerPoliteness;
}

export interface TimerDisplayProps {
  /** Current timer reading in whole seconds, or `null` when unavailable. */
  seconds: number | null;
  /** Optional custom formatted readout (defaults to zero-padded `mm:ss` or `--:--`). */
  formattedValue?: string;
  /** Direction of timer progression used for milestone threshold checks. Defaults to `'down'`. */
  direction?: 'down' | 'up';
  /** Discrete milestones announced via `useLiveAnnouncer` instead of per-second speech. */
  milestones?: readonly TimerMilestone[];
  /** Changing this key resets fired milestones (for example, when a hold is extended). */
  resetKey?: string | number;
  /** Accessible label for the `role="timer"` element. */
  label?: string;
  /** Optional visual classes for the readout. */
  className?: string;
  /** Optional test identifier. */
  'data-testid'?: string;
}

/**
 * Formats a non-negative whole-second value as zero-padded `mm:ss`.
 */
export function formatTimerMmSs(totalSeconds: number | null): string {
  if (totalSeconds === null || !Number.isFinite(totalSeconds)) {
    return '--:--';
  }
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = String(Math.floor(safe / 60)).padStart(2, '0');
  const seconds = String(safe % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}

/**
 * Accessible ticking timer readout (`role="timer"`) without `aria-live` on the
 * visual clock. Routes only discrete configured milestones through `useLiveAnnouncer`
 * so assistive technology is never spammed every second.
 */
export function TimerDisplay({
  seconds,
  formattedValue,
  direction = 'down',
  milestones,
  resetKey,
  label,
  className,
  'data-testid': testId,
}: TimerDisplayProps) {
  const { announce } = useLiveAnnouncer();
  const firedIdsRef = useRef<Set<string>>(new Set());
  const lastResetKeyRef = useRef<string | number | undefined>(resetKey);

  useEffect(() => {
    if (lastResetKeyRef.current !== resetKey) {
      lastResetKeyRef.current = resetKey;
      firedIdsRef.current = new Set();
    }

    if (seconds === null || !milestones || milestones.length === 0) {
      return;
    }

    const crossedUnfired = milestones.filter((milestone) => {
      if (firedIdsRef.current.has(milestone.id)) {
        return false;
      }
      return direction === 'down' ? seconds <= milestone.atSeconds : seconds >= milestone.atSeconds;
    });

    if (crossedUnfired.length === 0) {
      return;
    }

    // Mark all crossed milestones as fired and announce only the most urgent one
    // (lowest threshold for countdown, highest threshold for count-up).
    for (const milestone of crossedUnfired) {
      firedIdsRef.current.add(milestone.id);
    }

    const mostUrgent = crossedUnfired.reduce((selected, candidate) => {
      if (direction === 'down') {
        return candidate.atSeconds < selected.atSeconds ? candidate : selected;
      }
      return candidate.atSeconds > selected.atSeconds ? candidate : selected;
    });

    announce(mostUrgent.message, mostUrgent.politeness ?? 'polite');
  }, [announce, direction, milestones, resetKey, seconds]);

  const displayText = formattedValue ?? formatTimerMmSs(seconds);

  return (
    <span
      role="timer"
      aria-label={label}
      data-testid={testId}
      className={cn('font-mono font-tabular', className)}
    >
      {displayText}
    </span>
  );
}
