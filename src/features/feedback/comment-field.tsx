'use client';

import { FEEDBACK_COMMENT_MAX_LENGTH } from '@/features/feedback/feedback.schema';

export interface CommentFieldProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

/**
 * Optional comment box with a live 500-character counter. Input is clipped at
 * the backend limit so an over-length comment can never be submitted.
 */
export function CommentField({ value, onChange, disabled = false }: CommentFieldProps) {
  const counterId = 'feedback-comment-counter';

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
      <p id={counterId} aria-live="polite" className="text-right text-xs text-nt-ink-subtle">
        {value.length}/{FEEDBACK_COMMENT_MAX_LENGTH} ký tự
      </p>
    </div>
  );
}
