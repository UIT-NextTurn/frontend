'use client';

import { X } from 'lucide-react';
import { type ReactNode, useEffect } from 'react';

import { cn } from '@/lib/utils';

export interface SlideOverDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  widthClassName?: string;
}

/**
 * Accessible right-hand Operational slide-over drawer with backdrop and Escape close.
 */
export function SlideOverDrawer({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  widthClassName = 'max-w-[520px]',
}: SlideOverDrawerProps) {
  useEffect(() => {
    if (!open) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-nt-ink/40"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          'flex h-full w-full flex-col border-l border-nt-rule bg-nt-surface text-nt-ink shadow-nt-modal',
          widthClassName
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-nt-rule px-5 py-4">
          <div className="min-w-0 space-y-1">
            <h2 className="text-base font-semibold text-nt-ink">{title}</h2>
            {description && (
              <p className="text-xs leading-relaxed text-nt-ink-muted">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng chi tiết"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-nt-control text-nt-ink-muted transition-colors hover:bg-nt-well hover:text-nt-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nt-brand/30"
          >
            <X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>

        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-nt-rule bg-nt-paper px-5 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
