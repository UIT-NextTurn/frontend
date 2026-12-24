'use client';

import type { ReactNode } from 'react';

import {
  Drawer,
  DrawerBody,
  DrawerCloseButton,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';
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
 * Accessible right-hand Operational slide-over drawer with backdrop, focus trap,
 * scroll lock, and Escape close backed by Radix Dialog primitives.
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
  return (
    <Drawer
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          onClose();
        }
      }}
    >
      <DrawerContent showCloseButton={false} className={cn(widthClassName)}>
        <DrawerHeader>
          <div className="min-w-0 space-y-1">
            <DrawerTitle>{title}</DrawerTitle>
            {description ? (
              <DrawerDescription>{description}</DrawerDescription>
            ) : (
              <DrawerDescription className="sr-only">{title}</DrawerDescription>
            )}
          </div>
          <DrawerCloseButton label="Đóng bảng chi tiết" />
        </DrawerHeader>

        <DrawerBody>{children}</DrawerBody>

        {footer ? <DrawerFooter className="bg-nt-paper">{footer}</DrawerFooter> : null}
      </DrawerContent>
    </Drawer>
  );
}
