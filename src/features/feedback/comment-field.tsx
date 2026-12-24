'use client';

import { useEffect, useRef } from 'react';

import { useLiveAnnouncer } from '@/components/ui/live-announcer';
import { FEEDBACK_COMMENT_MAX_LENGTH } from '@/features/feedback/feedback.schema';

type CharacterThresholdTier = 0 | 80 | 95 | 100;

function resolveCharacterThresholdTier(length: number, maxLength: number): CharacterThresholdTier {
  if (maxLength <= 0) {
    return 0;
  }
  const ratio = length / maxLength;
  if (ratio >= 1) {
    return 100;
  }
  if (ratio >= 0.95) {
    return 95;
  }
  if (ratio >= 0.8) {
    return 80;
  }
  return 0;
}

export interface CommentFieldProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

/**
 * Optional comment box with a 500-character counter that announces only
 * discrete capacity thresholds (80%, 95%, 100%) via `useLiveAnnouncer`.
 */
export function CommentField({ value, onChange, disabled = false }: CommentFieldProps) {
  const counterId = 'feedback-comment-counter';
  const { announce } = useLiveAnnouncer();
  const lastTierRef = useRef<CharacterThresholdTier>(
    resolveCharacterThresholdTier(value.length, FEEDBACK_COMMENT_MAX_LENGTH)
  );

  useEffect(() => {
    const nextTier = resolveCharacterThresholdTier(value.length, FEEDBACK_COMMENT_MAX_LENGTH);
    const previousTier = lastTierRef.current;
    lastTierRef.current = nextTier;

    if (nextTier > previousTier) {
      const remaining = Math.max(0, FEEDBACK_COMMENT_MAX_LENGTH - value.length);
      if (nextTier === 100) {
        announce(`Đã đạt giới hạn tối đa ${FEEDBACK_COMMENT_MAX_LENGTH} ký tự.`, 'polite');
      } else if (nextTier === 95) {
        announce(
          `Sắp đạt giới hạn: đã nhập ${value.length} trên ${FEEDBACK_COMMENT_MAX_LENGTH} ký tự, còn lại ${remaining} ký tự.`,
          'polite'
        );
      } else if (nextTier === 80) {
        announce(
          `Đã nhập ${value.length} trên ${FEEDBACK_COMMENT_MAX_LENGTH} ký tự, còn lại ${remaining} ký tự.`,
          'polite'
        );
      }
    }
  }, [announce, value.length]);

  return (
    <div className="space-y-2">
      <label htmlFor="feedback-comment" className="text-sm font-medium text-nt-ink">
        Ý kiến đóng góp (không bắt buộc)
      </label>
      <textarea
        id="feedback-comment"
        rows={4}
        value={value}
        maxLength={FEEDBACK_COMMENT_MAX_LENGTH}
        disabled={disabled}
        aria-describedby={counterId}
        onChange={(event) => onChange(event.target.value.slice(0, FEEDBACK_COMMENT_MAX_LENGTH))}
        placeholder="Chia sẻ thêm cảm nhận của bạn về chất lượng phục vụ..."
        className="flex min-h-[120px] w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3.5 py-2.5 text-sm text-nt-ink transition-colors duration-150 placeholder:text-nt-ink-subtle focus-visible:border-nt-brand focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-nt-brand/15 disabled:cursor-not-allowed disabled:bg-nt-well disabled:text-nt-ink-subtle motion-reduce:transition-none"
      />
      <p id={counterId} className="text-right text-xs text-nt-ink-subtle">
        {value.length}/{FEEDBACK_COMMENT_MAX_LENGTH} ký tự
      </p>
    </div>
  );
}
