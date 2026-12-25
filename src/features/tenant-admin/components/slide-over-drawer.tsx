'use client';

import { type ReactNode, useCallback, useState } from 'react';

import { ConfirmDialog } from '@/components/ui/confirm-dialog';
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
import { useUnsavedChangesWarning } from '@/components/ui/use-unsaved-changes-warning';
import { cn } from '@/lib/utils';

export interface SlideOverDrawerFooterControls {
  requestClose: () => void;
}

export interface SlideOverDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode | ((controls: SlideOverDrawerFooterControls) => ReactNode);
  widthClassName?: string;
  preventClose?: boolean;
  isDirty?: boolean;
}

/**
 * Accessible right-hand Operational slide-over drawer with backdrop, focus trap,
 * scroll lock, Escape close, in-flight save close guard, and unsaved-changes confirmation
 * backed by Radix Dialog primitives.
 */
export function SlideOverDrawer({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  widthClassName = 'max-w-[520px]',
  preventClose = false,
  isDirty = false,
}: SlideOverDrawerProps) {
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  const showDiscardConfirm = open && confirmDiscardOpen;

  useUnsavedChangesWarning(open && isDirty);

  const requestClose = useCallback(() => {
    if (preventClose) {
      return;
    }
    if (isDirty) {
      setConfirmDiscardOpen(true);
      return;
    }
    onClose();
  }, [preventClose, isDirty, onClose]);

  const resolvedFooter = typeof footer === 'function' ? footer({ requestClose }) : footer;

  return (
    <>
      <Drawer
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            requestClose();
          }
        }}
      >
        <DrawerContent
          showCloseButton={false}
          preventClose={preventClose || showDiscardConfirm}
          className={cn(widthClassName)}
        >
          <DrawerHeader>
            <div className="min-w-0 space-y-1">
              <DrawerTitle>{title}</DrawerTitle>
              {description ? (
                <DrawerDescription>{description}</DrawerDescription>
              ) : (
                <DrawerDescription className="sr-only">{title}</DrawerDescription>
              )}
            </div>
            <DrawerCloseButton label="Đóng bảng chi tiết" disabled={preventClose} />
          </DrawerHeader>

          <DrawerBody>{children}</DrawerBody>

          {resolvedFooter ? (
            <DrawerFooter className="bg-nt-paper">{resolvedFooter}</DrawerFooter>
          ) : null}
        </DrawerContent>
      </Drawer>

      <ConfirmDialog
        open={showDiscardConfirm}
        onCancel={() => setConfirmDiscardOpen(false)}
        onConfirm={() => {
          setConfirmDiscardOpen(false);
          onClose();
        }}
        title="Bỏ các thay đổi chưa lưu?"
        description="Bạn có các thay đổi chưa được lưu. Nếu đóng ngay bây giờ, toàn bộ nội dung đang chỉnh sửa sẽ bị mất."
        cancelLabel="Tiếp tục chỉnh sửa"
        confirmLabel="Bỏ thay đổi"
        variant="warning"
      />
    </>
  );
}
