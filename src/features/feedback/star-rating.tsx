'use client';

import { Star } from 'lucide-react';

import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-card-group';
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
 * Accessible 1-to-5 star selector built on Radix `RadioGroup`. Every star is a
 * radio with a 48px touch target, roving `tabIndex`, arrow-key navigation, and
 * its Vietnamese accessible label.
 */
export function StarRating({ value, onChange, disabled = false }: StarRatingProps) {
  return (
    <RadioGroup
      aria-label="Mức độ hài lòng"
      value={value !== null ? String(value) : ''}
      disabled={disabled}
      onValueChange={(nextValue) => {
        const parsed = Number(nextValue);
        if (!Number.isNaN(parsed)) {
          onChange(parsed);
        }
      }}
      className="flex items-center justify-between gap-2"
    >
      {RATING_SCORES.map((score) => {
        const isFilled = value !== null && score <= value;

        return (
          <RadioGroupItem
            key={score}
            value={String(score)}
            aria-label={`${score} sao - ${FEEDBACK_RATING_LABELS[score]}`}
            disabled={disabled}
            className={cn(
              'inline-flex h-12 w-12 items-center justify-center rounded-nt-control border',
              isFilled
                ? 'border-nt-amber-ink bg-nt-amber-wash text-nt-amber-ink hover:bg-nt-amber-wash'
                : 'border-nt-rule-strong bg-nt-surface text-nt-ink-subtle hover:bg-nt-well'
            )}
          >
            <Star
              className="h-6 w-6"
              aria-hidden="true"
              fill={isFilled ? 'currentColor' : 'none'}
            />
          </RadioGroupItem>
        );
      })}
    </RadioGroup>
  );
}
