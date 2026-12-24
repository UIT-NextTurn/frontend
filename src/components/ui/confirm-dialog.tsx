'use client';

import { AlertCircle, Loader2 } from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';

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

const ENTER_PASSTHROUGH_SELECTOR = 'input, textarea, select, a[href], [contenteditable]';

/**
 * Operational confirmation modal supporting `role="alertdialog"`, the ISS-008
 * Signal Amber warning circle (`40px` `--nt-amber-border` circle with white `!`),
 * initial confirm-button focus, `Enter` confirmation, and `Escape` cancellation.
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
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const confirmButtonRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      if (!confirmDisabled && !isPending) {
        confirmButtonRef.current?.focus();
      } else {
        cancelButtonRef.current?.focus();
      }
    }
    wasOpenRef.current = open;
  }, [open, confirmDisabled, isPending]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.repeat) {
        return;
      }
      if (event.key === 'Escape') {
        if (!isPending) {
          event.preventDefault();
          onCancel();
        }
        return;
      }
      if (event.key === 'Enter') {
        if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) {
          return;
        }
        if (isPending || confirmDisabled) {
          return;
        }
        const activeElement = document.activeElement;
        if (
          activeElement === cancelButtonRef.current ||
          (activeElement instanceof Element &&
            activeElement.closest(ENTER_PASSTHROUGH_SELECTOR) !== null)
        ) {
          return;
        }
        event.preventDefault();
        onConfirm();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, isPending, confirmDisabled, onCancel, onConfirm]);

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
          <Button
            ref={cancelButtonRef}
            type="button"
            variant="secondary"
            onClick={onCancel}
            disabled={isPending}
          >
            {cancelLabel}
          </Button>
          <Button
            ref={confirmButtonRef}
            type="button"
            variant={variant === 'destructive' ? 'destructive' : 'default'}
            onClick={onConfirm}
            disabled={isPending || confirmDisabled}
            aria-busy={isPending ? 'true' : undefined}
            title={confirmTitle}
          >
            {isPending ? (
              <>
                <Loader2
                  className="h-4 w-4 animate-spin motion-reduce:animate-none"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span>Đang xử lý…</span>
              </>
            ) : (
              confirmLabel
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
