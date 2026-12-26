'use client';

import { Check } from 'lucide-react';

import { Button } from '@/components/ui/button';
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
          <Button
            key={tag}
            type="button"
            variant="outline"
            aria-pressed={isSelected}
            disabled={disabled}
            onClick={() => onToggle(tag)}
            className={cn(
              'gap-1.5 rounded-full px-4 py-2 font-medium',
              isSelected
                ? 'border-nt-brand-border bg-nt-brand-wash text-nt-brand-ink hover:bg-nt-brand-wash'
                : 'border-nt-rule-strong bg-nt-surface text-nt-ink-muted'
            )}
          >
            {isSelected ? <Check className="h-4 w-4" aria-hidden="true" /> : null}
            {tag}
          </Button>
        );
      })}
    </div>
  );
}
