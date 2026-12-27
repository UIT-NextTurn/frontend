'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ComponentProps } from 'react';

import { Button } from '@/components/ui/button';
import { usePortalContainer } from '@/components/ui/portal-container-context';
import { useRestoreFocusOnClose } from '@/components/ui/use-restore-focus';
import { cn } from '@/lib/utils';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogPortal = DialogPrimitive.Portal;
export const DialogClose = DialogPrimitive.Close;

export type DialogOverlayProps = ComponentProps<typeof DialogPrimitive.Overlay>;

export function DialogOverlay({ className, ...props }: DialogOverlayProps) {
  return (
    <DialogPrimitive.Overlay
      className={cn('fixed inset-0 z-50 bg-nt-ink/45', className)}
      {...props}
    />
  );
}

export interface DialogCloseButtonProps {
  label?: string;
  disabled?: boolean;
  className?: string;
}

export function DialogCloseButton({
  label = 'Đóng',
  disabled = false,
  className,
}: DialogCloseButtonProps) {
  return (
    <DialogPrimitive.Close asChild>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={label}
        disabled={disabled}
        className={cn('h-11 w-11 shrink-0 text-nt-ink-muted hover:text-nt-ink', className)}
      >
        <X className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
      </Button>
    </DialogPrimitive.Close>
  );
}

export interface DialogContentProps extends ComponentProps<typeof DialogPrimitive.Content> {
  overlayClassName?: string;
  preventClose?: boolean;
  showCloseButton?: boolean;
  closeLabel?: string;
  align?: 'center' | 'bottom-sm-center';
  container?: ComponentProps<typeof DialogPrimitive.Portal>['container'];
}

export function DialogContent({
  className,
  overlayClassName,
  preventClose = false,
  showCloseButton = true,
  closeLabel = 'Đóng',
  align = 'center',
  container,
  children,
  onEscapeKeyDown,
  onPointerDownOutside,
  onInteractOutside,
  onOpenAutoFocus,
  onCloseAutoFocus,
  ...props
}: DialogContentProps) {
  const contextPortalContainer = usePortalContainer();
  const resolvedContainer =
    container !== undefined ? (container ?? undefined) : (contextPortalContainer ?? undefined);

  const { handleOpenAutoFocus, handleCloseAutoFocus } = useRestoreFocusOnClose({
    onOpenAutoFocus,
    onCloseAutoFocus,
  });

  return (
    <DialogPortal container={resolvedContainer}>
      <DialogOverlay className={overlayClassName} />
      <DialogPrimitive.Content
        onOpenAutoFocus={handleOpenAutoFocus}
        onCloseAutoFocus={handleCloseAutoFocus}
        onEscapeKeyDown={(event) => {
          if (preventClose) {
            event.preventDefault();
          }
          onEscapeKeyDown?.(event);
        }}
        onPointerDownOutside={(event) => {
          if (preventClose) {
            event.preventDefault();
          }
          onPointerDownOutside?.(event);
        }}
        onInteractOutside={(event) => {
          if (preventClose) {
            event.preventDefault();
          }
          onInteractOutside?.(event);
        }}
        className={cn(
          'fixed z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto overscroll-contain rounded-nt-pane border border-nt-rule bg-nt-surface p-6 text-nt-ink shadow-nt-modal focus:outline-none',
          align === 'bottom-sm-center'
            ? 'inset-x-4 bottom-4 mx-auto sm:inset-auto sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2'
            : 'top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2',
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton ? (
          <DialogCloseButton
            label={closeLabel}
            disabled={preventClose}
            className="absolute top-3 right-3"
          />
        ) : null}
      </DialogPrimitive.Content>
    </DialogPortal>
  );
}

export function DialogHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex flex-col space-y-1.5', className)} {...props} />;
}

export function DialogFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn('flex flex-wrap items-center justify-end gap-2 pt-2', className)}
      {...props}
    />
  );
}

export function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      className={cn('text-lg font-bold leading-snug text-nt-ink', className)}
      {...props}
    />
  );
}

export function DialogDescription({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      className={cn('text-sm leading-relaxed text-nt-ink-muted', className)}
      {...props}
    />
  );
}
