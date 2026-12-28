'use client';

import { LoaderCircle, Megaphone } from 'lucide-react';
import { memo, useRef } from 'react';

import { Button } from '@/components/ui/button';
import { useStickyHeightToken } from '@/lib/a11y/use-sticky-height-token';
import { COUNTER_SHORTCUT_KEYS } from './counter-keyboard-shortcuts';

export interface CounterActionBarProps {
  waitingCount: number;
  eligibleWaitingCount: number;
  canCallNext: boolean;
  callNextHint?: string | null;
  isBusy: boolean;
  isCallNextPending?: boolean;
  shortcutsEnabled?: boolean;
  onCallNext: () => void;
}

/**
 * Viewport-anchored bottom action bar for the Counter Workstation. Keeps the
 * primary `Gọi số tiếp theo` action accessible regardless of Kanban column
 * height while surfacing queue readiness and shortcut hints.
 */
export const CounterActionBar = memo(function CounterActionBar({
  waitingCount,
  eligibleWaitingCount,
  canCallNext,
  callNextHint = null,
  isBusy,
  isCallNextPending = false,
  shortcutsEnabled = true,
  onCallNext,
}: CounterActionBarProps) {
  const barRef = useRef<HTMLDivElement>(null);
  useStickyHeightToken(barRef, '--nt-counter-action-bar-height');

  return (
    <div
      ref={barRef}
      data-testid="counter-action-bar"
      className="sticky bottom-0 z-20 shrink-0 border-t border-nt-rule bg-nt-surface/95 px-4 py-3 shadow-[0_-2px_8px_rgba(16,32,27,0.06)] backdrop-blur-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          {callNextHint ? (
            <p className="text-xs font-medium text-nt-ink-muted">{callNextHint}</p>
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-nt-ink-muted">
              <span>
                Hàng chờ:{' '}
                <strong className="font-tabular font-mono font-semibold text-nt-ink">
                  {waitingCount}
                </strong>{' '}
                phiếu
                {waitingCount > 0 && eligibleWaitingCount < waitingCount ? (
                  <>
                    {' '}
                    (
                    <span className="font-tabular font-mono font-semibold text-nt-brand">
                      {eligibleWaitingCount}
                    </span>{' '}
                    sẵn sàng)
                  </>
                ) : null}
              </span>
              {shortcutsEnabled && (
                <span className="hidden items-center gap-1.5 sm:inline-flex">
                  <span>Phím tắt:</span>
                  <kbd className="rounded-nt-control border border-nt-rule bg-nt-paper px-1.5 py-0.5 font-mono text-[11px] font-semibold text-nt-ink">
                    {COUNTER_SHORTCUT_KEYS.callNext}
                  </kbd>
                </span>
              )}
            </div>
          )}
        </div>

        <Button
          className="w-full sm:w-auto sm:min-w-[220px]"
          onClick={onCallNext}
          disabled={!canCallNext || isBusy}
          aria-busy={isCallNextPending ? 'true' : undefined}
          aria-keyshortcuts={shortcutsEnabled ? COUNTER_SHORTCUT_KEYS.callNext : undefined}
        >
          {isCallNextPending ? (
            <>
              <LoaderCircle
                className="h-4 w-4 animate-spin motion-reduce:animate-none"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>Đang gọi số…</span>
            </>
          ) : (
            <>
              <Megaphone className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Gọi số tiếp theo</span>
            </>
          )}
        </Button>
      </div>
    </div>
  );
});
