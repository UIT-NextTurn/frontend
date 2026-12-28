'use client';

import { CircleExclamationPoint, LoaderCircle } from 'lucide-react';
import { type ReactNode, useRef } from 'react';

import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { QueryErrorBanner } from '@/components/ui/query-error-banner';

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
  onErrorRetry?: () => void;
  isErrorRetrying?: boolean;
  onCloseAutoFocus?: (event: Event) => void;
}

/**
 * Operational confirmation modal supporting `role="alertdialog"`, the ISS-008
 * Signal Amber warning circle (`40px` `--nt-amber-border` circle with white `!`),
 * initial confirm-button focus (enabling native `Enter` activation on the focused
 * button), and `Escape` cancellation via Radix `AlertDialog`.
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
  onErrorRetry,
  isErrorRetrying = false,
  onCloseAutoFocus,
}: ConfirmDialogProps) {
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const confirmButtonRef = useRef<HTMLButtonElement>(null);

  return (
    <AlertDialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isPending) {
          onCancel();
        }
      }}
    >
      <AlertDialogContent
        preventClose={isPending}
        onEscapeKeyDown={(event) => {
          if (isPending) {
            event.preventDefault();
          }
        }}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          if (!confirmDisabled && !isPending) {
            confirmButtonRef.current?.focus();
          } else {
            cancelButtonRef.current?.focus();
          }
        }}
        onCloseAutoFocus={onCloseAutoFocus}
        className="max-w-[440px] p-5"
      >
        <div className="flex items-start gap-3.5">
          {variant === 'warning' && (
            <div
              aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-nt-amber-border text-nt-on-brand"
            >
              <CircleExclamationPoint className="h-5 w-5" strokeWidth={2} />
            </div>
          )}

          <div className="min-w-0 flex-1 space-y-2">
            <AlertDialogTitle className="text-base font-semibold text-nt-ink">
              {title}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="text-sm leading-relaxed text-nt-ink-muted">{description}</div>
            </AlertDialogDescription>
          </div>
        </div>

        {errorMessage &&
          (onErrorRetry ? (
            <QueryErrorBanner
              message={errorMessage}
              onRetry={onErrorRetry}
              isRetrying={isErrorRetrying}
              className="mt-4 px-3 py-2 text-xs"
            />
          ) : (
            <div
              role="alert"
              className="mt-4 rounded-nt-control border border-nt-crimson-border bg-nt-crimson-wash px-3 py-2 text-xs text-nt-crimson-ink"
            >
              {errorMessage}
            </div>
          ))}

        <AlertDialogFooter className="mt-5 pt-0">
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
                <LoaderCircle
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
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
