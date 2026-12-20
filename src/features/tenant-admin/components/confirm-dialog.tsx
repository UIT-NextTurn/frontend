'use client';

import { AlertCircle } from 'lucide-react';
import { type ReactNode, useEffect } from 'react';

import { Button } from '@/components/ui/button';

export interface ConfirmDialogProps {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  variant?: 'default' | 'warning' | 'destructive';
  isPending?: boolean;
  confirmDisabled?: boolean;
  confirmTitle?: string;
  errorMessage?: string | null;
}

/**
 * Operational confirmation modal supporting `role="alertdialog"` and the ISS-008
 * Signal Amber warning circle (`40px` `--nt-amber-border` circle with white `!`).
 */
export function ConfirmDialog({
  open,
  onCancel,
  onConfirm,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Hủy',
  variant = 'default',
  isPending = false,
  confirmDisabled = false,
  confirmTitle,
  errorMessage = null,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isPending) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, isPending, onCancel]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-nt-ink/45 p-4"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isPending) {
          onCancel();
        }
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="nt-confirm-dialog-title"
        aria-describedby="nt-confirm-dialog-description"
        className="w-full max-w-[440px] rounded-nt-pane border border-nt-rule bg-nt-surface p-5 text-nt-ink shadow-nt-modal"
      >
        <div className="flex items-start gap-3.5">
          {variant === 'warning' && (
            <div
              aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-nt-amber-border text-nt-on-brand"
            >
              <AlertCircle className="h-5 w-5" strokeWidth={2} />
            </div>
          )}

          <div className="min-w-0 flex-1 space-y-2">
            <h2 id="nt-confirm-dialog-title" className="text-base font-semibold text-nt-ink">
              {title}
            </h2>
            <div
              id="nt-confirm-dialog-description"
              className="text-sm leading-relaxed text-nt-ink-muted"
            >
              {description}
            </div>
          </div>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="mt-4 rounded-nt-control border border-nt-crimson-border bg-nt-crimson-wash px-3 py-2 text-xs text-nt-crimson-ink"
          >
            {errorMessage}
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onCancel} disabled={isPending}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={variant === 'destructive' ? 'destructive' : 'default'}
            onClick={onConfirm}
            disabled={isPending || confirmDisabled}
            title={confirmTitle}
          >
            {isPending ? 'Đang xử lý…' : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
