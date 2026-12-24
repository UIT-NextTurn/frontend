'use client';

import { ArrowLeft } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { cn } from '@/lib/utils';

export const GUARDED_EXIT_HOLD_DURATION_MS = 3_000;
const HOLD_PROGRESS_INTERVAL_MS = 50;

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
  holdDurationMs?: number;
}

/**
 * Subtle corner control on `/<tenantSlug>/counter/qr/stand` that requires a
 * continuous 3-second press-and-hold before returning staff to the Reception
 * Point setup screen. Single taps and Escape key presses are ignored.
 */
export function CounterQrGuardedExit({
  onExit,
  holdDurationMs = GUARDED_EXIT_HOLD_DURATION_MS,
}: CounterQrGuardedExitProps) {
  const [isHolding, setIsHolding] = useState(false);
  const [progress, setProgress] = useState(0);

  const holdTimeoutRef = useRef<number | null>(null);
  const progressIntervalRef = useRef<number | null>(null);
  const holdStartMsRef = useRef<number | null>(null);
  const onExitRef = useRef(onExit);

  useEffect(() => {
    onExitRef.current = onExit;
  }, [onExit]);

  const clearTimers = useCallback(() => {
    if (holdTimeoutRef.current !== null) {
      window.clearTimeout(holdTimeoutRef.current);
      holdTimeoutRef.current = null;
    }
    if (progressIntervalRef.current !== null) {
      window.clearInterval(progressIntervalRef.current);
      progressIntervalRef.current = null;
    }
    holdStartMsRef.current = null;
  }, []);

  const cancelHold = useCallback(() => {
    clearTimers();
    setIsHolding(false);
    setProgress(0);
  }, [clearTimers]);

  const startHold = useCallback(() => {
    if (holdTimeoutRef.current !== null) {
      return;
    }
    const startedAt = Date.now();
    holdStartMsRef.current = startedAt;
    setIsHolding(true);
    setProgress(0);

    progressIntervalRef.current = window.setInterval(() => {
      if (holdStartMsRef.current === null) {
        return;
      }
      const elapsed = Date.now() - holdStartMsRef.current;
      setProgress(Math.min(1, elapsed / holdDurationMs));
    }, HOLD_PROGRESS_INTERVAL_MS);

    holdTimeoutRef.current = window.setTimeout(() => {
      clearTimers();
      setIsHolding(false);
      setProgress(1);
      exitFullscreenSafely();
      onExitRef.current();
    }, holdDurationMs);
  }, [clearTimers, holdDurationMs]);

  useEffect(() => {
    return () => {
      clearTimers();
    };
  }, [clearTimers]);

  const remainingSeconds = Math.max(1, Math.ceil(((1 - progress) * holdDurationMs) / 1_000));

  return (
    <div className="fixed right-4 bottom-4 z-20">
      <button
        type="button"
        data-testid="qr-stand-guarded-exit"
        data-holding={isHolding ? 'true' : 'false'}
        aria-label="Giữ 3 giây để thoát màn hình hiển thị"
        onPointerDown={(event) => {
          if (event.button !== 0 && event.pointerType === 'mouse') {
            return;
          }
          startHold();
        }}
        onPointerUp={cancelHold}
        onPointerLeave={cancelHold}
        onPointerCancel={cancelHold}
        onBlur={cancelHold}
        onContextMenu={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (!event.repeat) {
              startHold();
            }
          }
        }}
        onKeyUp={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            cancelHold();
          }
        }}
        className={cn(
          'relative inline-flex min-h-11 items-center gap-2 overflow-hidden rounded-nt-control border px-3.5 py-2 text-xs font-medium shadow-xs backdrop-blur-xs transition-colors select-none touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nt-brand-border',
          isHolding
            ? 'border-nt-brand bg-nt-surface text-nt-ink'
            : 'border-nt-rule bg-nt-surface/80 text-nt-ink-muted hover:border-nt-rule-strong hover:text-nt-ink'
        )}
      >
        <span
          aria-hidden="true"
          data-testid="qr-stand-exit-progress"
          className="pointer-events-none absolute inset-y-0 left-0 bg-nt-brand/15 transition-[width] duration-75 ease-linear motion-reduce:transition-none"
          style={{ width: `${Math.round(progress * 100)}%` }}
        />
        <ArrowLeft className="relative h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="relative">
          {isHolding ? `Đang giữ (${remainingSeconds}s)...` : 'Giữ 3 giây để thoát'}
        </span>
      </button>
    </div>
  );
}
