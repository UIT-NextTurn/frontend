'use client';

import { Hourglass, RefreshCw, XCircle } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { TimerDisplay, type TimerMilestone } from '@/components/ui/timer-display';
import { useCustomerWebShell } from '@/features/customer/customer-web-shell-context';
import { useStickyHeightToken } from '@/lib/a11y/use-sticky-height-token';
import { parseBackendTimestamp } from '@/lib/bff/timestamp';
import { cn } from '@/lib/utils';

export const DEFAULT_HOLD_WARNING_SECONDS = 60;

export interface HoldCountdownBannerProps {
  holdingExpiresAt: string;
  slotLabel: string;
  presentation?: 'web' | 'widget';
  isReleasing?: boolean;
  isExtending?: boolean;
  warningThresholdSeconds?: number;
  onRelease: () => void | Promise<void>;
  onExtend?: () => void | Promise<void>;
  onExpired: () => void;
}

function computeRemainingSeconds(expiresAtRaw: string): number {
  const parsed = parseBackendTimestamp(expiresAtRaw);
  if (!parsed) {
    return 0;
  }

  return Math.max(0, Math.ceil((parsed.getTime() - Date.now()) / 1000));
}

function HoldCountdownBannerContent({
  holdingExpiresAt,
  slotLabel,
  presentation,
  isReleasing = false,
  isExtending = false,
  warningThresholdSeconds = DEFAULT_HOLD_WARNING_SECONDS,
  onRelease,
  onExtend,
  onExpired,
}: HoldCountdownBannerProps) {
  const { isInsideShell } = useCustomerWebShell();
  const isWebSticky = presentation ? presentation === 'web' : isInsideShell;
  const bannerRef = useRef<HTMLDivElement>(null);

  useStickyHeightToken(bannerRef, '--nt-sticky-hold-banner-height', {
    extraPx: 8,
    fallback: '5.5rem',
  });

  const [remainingSeconds, setRemainingSeconds] = useState<number>(() =>
    computeRemainingSeconds(holdingExpiresAt)
  );
  const expiredNotifiedRef = useRef<boolean>(false);

  const milestones = useMemo<readonly TimerMilestone[]>(
    () => [
      {
        id: 'hold-60s',
        atSeconds: 60,
        message: 'Thời gian giữ chỗ còn 60 giây. Bạn có thể gia hạn giữ chỗ để tiếp tục.',
        politeness: 'polite',
      },
      {
        id: 'hold-30s',
        atSeconds: 30,
        message:
          'Cảnh báo: Thời gian giữ chỗ còn 30 giây. Chọn Gia hạn giữ chỗ để giữ thêm thời gian.',
        politeness: 'assertive',
      },
      {
        id: 'hold-expired',
        atSeconds: 0,
        message: 'Thời gian giữ chỗ đã hết hạn.',
        politeness: 'assertive',
      },
    ],
    []
  );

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

  const showExpiryWarning = remainingSeconds > 0 && remainingSeconds <= warningThresholdSeconds;

  return (
    <div
      ref={bannerRef}
      data-testid="hold-countdown-banner"
      data-hold-warning={showExpiryWarning ? 'true' : undefined}
      className={cn(
        'sticky z-20 flex flex-wrap items-center justify-between gap-3 rounded-nt-pane border px-4 py-3 shadow-nt-calling',
        isWebSticky ? 'top-[calc(var(--nt-customer-header-height,4rem)+0.5rem)]' : 'top-2',
        showExpiryWarning
          ? 'border-nt-crimson-border bg-nt-crimson-wash text-nt-crimson-ink'
          : 'border-nt-amber-border bg-nt-amber-wash text-nt-amber-ink'
      )}
    >
      <div className="flex items-center gap-2.5">
        <Hourglass className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
        <div className="text-sm leading-snug">
          <p className="font-semibold">
            Giữ chỗ còn{' '}
            <TimerDisplay
              seconds={remainingSeconds}
              direction="down"
              resetKey={holdingExpiresAt}
              milestones={milestones}
              label="Thời gian giữ chỗ còn lại"
              className="font-bold"
            />
          </p>
          <p className="text-xs">Khung giờ đang giữ: {slotLabel}</p>
          {showExpiryWarning ? (
            <p data-hold-expiry-warning="true" className="mt-1 text-xs font-semibold">
              Sắp hết thời gian giữ chỗ. Chọn Gia hạn giữ chỗ nếu bạn cần thêm thời gian.
            </p>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {onExtend ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={isExtending || isReleasing}
            onClick={() => {
              void onExtend();
            }}
            className="min-h-[44px] border-nt-amber-ink bg-nt-customer-card text-nt-ink hover:bg-nt-well"
          >
            <RefreshCw className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            <span>{isExtending ? 'Đang gia hạn...' : 'Gia hạn giữ chỗ'}</span>
          </Button>
        ) : null}

        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={isReleasing || isExtending}
          onClick={() => {
            void onRelease();
          }}
          className="min-h-[44px] border-nt-amber-ink bg-nt-customer-card text-nt-ink hover:bg-nt-well"
        >
          <XCircle className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          <span>{isReleasing ? 'Đang hủy...' : 'Hủy giữ chỗ'}</span>
        </Button>
      </div>
    </div>
  );
}

/**
 * Sticky Signal Amber countdown banner pinned to UTC `holdingExpiresAt` with
 * milestone-only announcements, an expiry warning prompt, and explicit
 * `Gia hạn giữ chỗ` / `Hủy giữ chỗ` controls.
 */
export function HoldCountdownBanner(props: HoldCountdownBannerProps) {
  return <HoldCountdownBannerContent key={props.holdingExpiresAt} {...props} />;
}
