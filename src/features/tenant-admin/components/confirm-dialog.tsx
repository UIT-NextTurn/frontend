'use client';

import { AlertCircle } from 'lucide-react';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';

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
  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isPending) {
          onCancel();
        }
      }}
    >
      <DialogContent
        role="alertdialog"
        preventClose={isPending}
        showCloseButton={false}
        className="max-w-[440px] p-5"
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
            <DialogTitle className="text-base font-semibold text-nt-ink">{title}</DialogTitle>
            <DialogDescription asChild>
              <div className="text-sm leading-relaxed text-nt-ink-muted">{description}</div>
            </DialogDescription>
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

        <DialogFooter className="mt-5 pt-0">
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
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
