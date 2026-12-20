'use client';

import { Check } from 'lucide-react';

import { cn } from '@/lib/utils';

export interface CriteriaTagsProps {
  tags: string[];
  selected: string[];
  onToggle: (tag: string) => void;
  disabled?: boolean;
}

/**
 * Suggested criteria chips returned by the backend. Each chip toggles
 * independently and keeps a 44px minimum touch target.
 */
export function CriteriaTags({ tags, selected, onToggle, disabled = false }: CriteriaTagsProps) {
  if (tags.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Tiêu chí gợi ý">
      {tags.map((tag) => {
        const isSelected = selected.includes(tag);

        return (
          <button
            key={tag}
            type="button"
            aria-pressed={isSelected}
            disabled={disabled}
            onClick={() => onToggle(tag)}
            className={cn(
              'inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-nt-brand/25 disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none',
              isSelected
                ? 'border-nt-brand bg-nt-brand-wash text-nt-brand'
                : 'border-nt-rule-strong bg-nt-surface text-nt-ink-muted'
            )}
          >
            {isSelected ? <Check className="h-4 w-4" aria-hidden="true" /> : null}
            {tag}
          </button>
        );
      })}
    </div>
  );
}
