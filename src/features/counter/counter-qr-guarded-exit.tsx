'use client';

import { ArrowLeft } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useLiveAnnouncer } from '@/components/ui/live-announcer';

function exitFullscreenSafely(): void {
  if (typeof document === 'undefined' || !document.fullscreenElement) {
    return;
  }
  try {
    const result = document.exitFullscreen?.();
    if (result && typeof result.catch === 'function') {
      void result.catch(() => {});
    }
  } catch {
    // Fullscreen exit is best-effort and must not block staff navigation.
  }
}

export interface CounterQrGuardedExitProps {
  onExit: () => void;
}

/**
 * Corner control on `/<tenantSlug>/counter/qr/stand` that opens a confirmation
 * dialog before exiting fullscreen and returning staff to the Reception Point
 * setup screen. Provides two-step protection against accidental customer taps
 * without requiring timed keystrokes or pointer holds.
 */
export function CounterQrGuardedExit({ onExit }: CounterQrGuardedExitProps) {
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const triggerButtonRef = useRef<HTMLButtonElement>(null);
  const didConfirmRef = useRef(false);
  const { announce } = useLiveAnnouncer();

  const handleOpenConfirm = useCallback(() => {
    didConfirmRef.current = false;
    setIsConfirmOpen(true);
  }, []);

  const handleCancelExit = useCallback(() => {
    setIsConfirmOpen(false);
    announce('Đã hủy thoát. Tiếp tục ở màn hình hiển thị QR.', 'polite');
  }, [announce]);

  const handleConfirmExit = useCallback(() => {
    didConfirmRef.current = true;
    setIsConfirmOpen(false);
    announce('Đang thoát màn hình hiển thị QR về màn hình thiết lập.', 'polite');
    exitFullscreenSafely();
    onExit();
  }, [announce, onExit]);

  return (
    <div className="fixed right-4 bottom-4 z-20">
      <Button
        ref={triggerButtonRef}
        type="button"
        variant="outline"
        size="sm"
        data-testid="qr-stand-guarded-exit"
        onClick={handleOpenConfirm}
        className="gap-2 border-nt-rule-strong bg-nt-surface px-3.5 py-2 text-xs font-medium text-nt-ink-muted shadow-xs hover:bg-nt-well hover:text-nt-ink"
      >
        <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Thoát màn hình hiển thị</span>
      </Button>

      <ConfirmDialog
        open={isConfirmOpen}
        onCancel={handleCancelExit}
        onConfirm={handleConfirmExit}
        title="Thoát màn hình hiển thị QR?"
        description="Bạn sẽ quay về màn hình thiết lập Điểm tiếp đón và tắt chế độ toàn màn hình nếu đang bật."
        confirmLabel="Xác nhận thoát"
        cancelLabel="Hủy"
        variant="warning"
        onCloseAutoFocus={(event) => {
          if (didConfirmRef.current) {
            return;
          }
          const trigger = triggerButtonRef.current;
          if (trigger?.isConnected) {
            event.preventDefault();
            trigger.focus();
          }
        }}
      />
    </div>
  );
}
