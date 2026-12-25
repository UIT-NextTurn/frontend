'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ComponentProps } from 'react';

import { Button } from '@/components/ui/button';
import { useRestoreFocusOnClose } from '@/components/ui/use-restore-focus';
import { cn } from '@/lib/utils';

export const Drawer = DialogPrimitive.Root;
export const DrawerTrigger = DialogPrimitive.Trigger;
export const DrawerPortal = DialogPrimitive.Portal;
export const DrawerClose = DialogPrimitive.Close;

export type DrawerSide = 'left' | 'right';

export type DrawerOverlayProps = ComponentProps<typeof DialogPrimitive.Overlay> & {
  'data-testid'?: string;
};

export function DrawerOverlay({ className, ...props }: DrawerOverlayProps) {
  return (
    <DialogPrimitive.Overlay
      className={cn('fixed inset-0 z-50 bg-nt-ink/40', className)}
      {...props}
    />
  );
}

export interface DrawerCloseButtonProps {
  label?: string;
  disabled?: boolean;
  className?: string;
}

export function DrawerCloseButton({
  label = 'Đóng',
  disabled = false,
  className,
}: DrawerCloseButtonProps) {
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

export interface DrawerContentProps extends ComponentProps<typeof DialogPrimitive.Content> {
  side?: DrawerSide;
  overlayClassName?: string;
  overlayProps?: DrawerOverlayProps;
  preventClose?: boolean;
  showCloseButton?: boolean;
  closeLabel?: string;
}

export function DrawerContent({
  className,
  side = 'right',
  overlayClassName,
  overlayProps,
  preventClose = false,
  showCloseButton = true,
  closeLabel = 'Đóng',
  children,
  onEscapeKeyDown,
  onPointerDownOutside,
  onInteractOutside,
  onOpenAutoFocus,
  onCloseAutoFocus,
  ...props
}: DrawerContentProps) {
  const { handleOpenAutoFocus, handleCloseAutoFocus } = useRestoreFocusOnClose({
    onOpenAutoFocus,
    onCloseAutoFocus,
  });
  const { className: overlayPropsClassName, ...restOverlayProps } = overlayProps ?? {};

  return (
    <DrawerPortal>
      <DrawerOverlay
        className={cn(overlayClassName, overlayPropsClassName)}
        {...restOverlayProps}
      />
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
          'fixed inset-y-0 z-50 flex h-full w-full max-w-md flex-col border-nt-rule bg-nt-surface text-nt-ink shadow-nt-modal focus:outline-none',
          side === 'left' ? 'left-0 border-r' : 'right-0 border-l',
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton ? (
          <DrawerCloseButton
            label={closeLabel}
            disabled={preventClose}
            className="absolute top-3 right-3"
          />
        ) : null}
      </DialogPrimitive.Content>
    </DrawerPortal>
  );
}

export function DrawerHeader({ className, ...props }: ComponentProps<'header'>) {
  return (
    <header
      className={cn(
        'flex items-start justify-between gap-3 border-b border-nt-rule px-5 py-4',
        className
      )}
      {...props}
    />
  );
}

export function DrawerBody({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex-1 overflow-y-auto px-5 py-4', className)} {...props} />;
}

export function DrawerFooter({ className, ...props }: ComponentProps<'footer'>) {
  return (
    <footer
      className={cn(
        'flex flex-wrap items-center justify-end gap-2 border-t border-nt-rule px-5 py-3',
        className
      )}
      {...props}
    />
  );
}

export function DrawerTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      className={cn('text-base font-semibold text-nt-ink', className)}
      {...props}
    />
  );
}

export function DrawerDescription({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      className={cn('text-xs leading-relaxed text-nt-ink-muted', className)}
      {...props}
    />
  );
}
