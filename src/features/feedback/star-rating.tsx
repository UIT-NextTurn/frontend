'use client';

import { Star } from 'lucide-react';

import { cn } from '@/lib/utils';

export const FEEDBACK_RATING_LABELS: Record<number, string> = {
  1: 'Rất không hài lòng',
  2: 'Không hài lòng',
  3: 'Bình thường',
  4: 'Hài lòng',
  5: 'Rất hài lòng',
};

const RATING_SCORES = [1, 2, 3, 4, 5] as const;

export interface StarRatingProps {
  value: number | null;
  onChange: (score: number) => void;
  disabled?: boolean;
}

/**
 * Accessible 1-to-5 star selector. Every star is a radio with a 48px touch
 * target, and the selected score is announced with its Vietnamese label.
 */
export function StarRating({ value, onChange, disabled = false }: StarRatingProps) {
  return (
    <div
      role="radiogroup"
      aria-label="Mức độ hài lòng"
      className="flex items-center justify-between gap-2"
    >
      {RATING_SCORES.map((score) => {
        const isChecked = value === score;
        const isFilled = value !== null && score <= value;

        return (
          <button
            key={score}
            type="button"
            role="radio"
            aria-checked={isChecked}
            aria-label={`${score} sao - ${FEEDBACK_RATING_LABELS[score]}`}
            disabled={disabled}
            onClick={() => onChange(score)}
            className={cn(
              'flex h-12 w-12 items-center justify-center rounded-nt-control border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-nt-brand/25 disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none',
              isFilled
                ? 'border-nt-amber-ink bg-nt-amber-wash text-nt-amber-ink'
                : 'border-nt-rule-strong bg-nt-surface text-nt-ink-subtle'
            )}
          >
            <Star
              className="h-6 w-6"
              aria-hidden="true"
              fill={isFilled ? 'currentColor' : 'none'}
            />
          </button>
        );
      })}
    </div>
  );
}
