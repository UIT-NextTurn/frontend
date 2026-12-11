'use client';

import { Hourglass, XCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { parseBackendTimestamp } from '@/lib/bff/timestamp';

export interface HoldCountdownBannerProps {
  holdingExpiresAt: string;
  slotLabel: string;
  isReleasing?: boolean;
  onRelease: () => void | Promise<void>;
  onExpired: () => void;
}

function computeRemainingSeconds(expiresAtRaw: string): number {
  const parsed = parseBackendTimestamp(expiresAtRaw);
  if (!parsed) {
    return 0;
  }

  return Math.max(0, Math.ceil((parsed.getTime() - Date.now()) / 1000));
}

function formatMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = String(Math.floor(safe / 60)).padStart(2, '0');
  const seconds = String(safe % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}

function HoldCountdownBannerContent({
  holdingExpiresAt,
  slotLabel,
  isReleasing = false,
  onRelease,
  onExpired,
}: HoldCountdownBannerProps) {
  const [remainingSeconds, setRemainingSeconds] = useState<number>(() =>
    computeRemainingSeconds(holdingExpiresAt)
  );
  const expiredNotifiedRef = useRef<boolean>(false);

  useEffect(() => {
    expiredNotifiedRef.current = false;
    if (computeRemainingSeconds(holdingExpiresAt) <= 0) {
      expiredNotifiedRef.current = true;
      const timerId = window.setTimeout(() => {
        onExpired();
      }, 0);
      return () => window.clearTimeout(timerId);
    }

    const intervalId = window.setInterval(() => {
      const next = computeRemainingSeconds(holdingExpiresAt);
      setRemainingSeconds(next);
      if (next <= 0 && !expiredNotifiedRef.current) {
        expiredNotifiedRef.current = true;
        window.clearInterval(intervalId);
        onExpired();
      }
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [holdingExpiresAt, onExpired]);

  return (
    <div
      role="status"
      aria-live="polite"
      className="sticky top-2 z-20 flex flex-wrap items-center justify-between gap-3 rounded-nt-pane border border-nt-amber-border bg-nt-amber-wash px-4 py-3 text-nt-amber-ink shadow-nt-calling"
    >
      <div className="flex items-center gap-2.5">
        <Hourglass className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
        <div className="text-sm leading-snug">
          <p className="font-semibold">
            Giữ chỗ còn{' '}
            <span className="font-mono font-tabular font-bold">{formatMmSs(remainingSeconds)}</span>
          </p>
          <p className="text-xs">Khung giờ đang giữ: {slotLabel}</p>
        </div>
      </div>

      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={isReleasing}
        onClick={() => {
          void onRelease();
        }}
        className="min-h-[44px] border-nt-amber-border bg-nt-customer-card text-nt-ink hover:bg-nt-well"
      >
        <XCircle className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        <span>{isReleasing ? 'Đang hủy...' : 'Hủy giữ chỗ'}</span>
      </Button>
    </div>
  );
}

/**
 * Sticky Signal Amber countdown banner pinned to UTC `holdingExpiresAt` with
 * an explicit `Hủy giữ chỗ` release control.
 */
export function HoldCountdownBanner(props: HoldCountdownBannerProps) {
  return <HoldCountdownBannerContent key={props.holdingExpiresAt} {...props} />;
}
