'use client';

import { Keyboard, RefreshCw } from 'lucide-react';
import {
  memo,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { COUNTER_SHORTCUT_KEYS } from './counter-keyboard-shortcuts';
import { MAX_CALL_LABEL_LENGTH, type CounterLocalClaim } from './counter-queue-storage';
import { resolveActiveCallingTicket } from './counter-service-point-dispatch';
import type { CounterBoardTicket, CounterService } from './counter-snapshot.schema';
import { COUNTER_REFRESH_INTERVAL_SECONDS } from './use-counter-snapshot';
import { useStickyHeightToken } from '@/lib/a11y/use-sticky-height-token';
import { cn } from '@/lib/utils';

const NOOP_SUBSCRIBE = () => () => {};

interface RefreshCountdownLabelProps {
  countdownSeconds?: number;
  subscribeCountdown?: (onStoreChange: () => void) => () => void;
  getCountdownSeconds?: () => number;
}

function RefreshCountdownLabel({
  countdownSeconds = COUNTER_REFRESH_INTERVAL_SECONDS,
  subscribeCountdown,
  getCountdownSeconds,
}: RefreshCountdownLabelProps) {
  const liveCountdownSeconds = useSyncExternalStore(
    subscribeCountdown ?? NOOP_SUBSCRIBE,
    getCountdownSeconds ?? (() => countdownSeconds),
    () => countdownSeconds
  );

  return (
    <span
      data-testid="refresh-countdown"
      className="font-tabular whitespace-nowrap font-mono text-xs text-nt-ink-muted"
    >
      Làm mới sau {liveCountdownSeconds}s
    </span>
  );
}

const SHORTCUT_LEGEND = [
  { keys: COUNTER_SHORTCUT_KEYS.callNext, label: 'Gọi số tiếp theo' },
  { keys: COUNTER_SHORTCUT_KEYS.recall, label: 'Gọi lại' },
  { keys: COUNTER_SHORTCUT_KEYS.serve, label: 'Bắt đầu phục vụ' },
  { keys: COUNTER_SHORTCUT_KEYS.complete, label: 'Hoàn thành' },
  { keys: COUNTER_SHORTCUT_KEYS.noShow, label: 'Vắng mặt' },
] as const;

export interface ActiveDeskSpotlight {
  status: 'CALLING' | 'SERVING';
  ticketCode: string;
  counterLabel: string | null;
  providerName: string | null;
}

/**
 * Resolves the Active Desk spotlight: the clerk's active CALLING ticket (or
 * the sole CALLING ticket), otherwise the first active SERVING ticket.
 */
export function resolveActiveDeskSpotlight(
  callingTickets: CounterBoardTicket[],
  servingTickets: CounterBoardTicket[],
  claim: CounterLocalClaim | null
): ActiveDeskSpotlight | null {
  const calling = resolveActiveCallingTicket(callingTickets, claim);
  if (calling) {
    return {
      status: 'CALLING',
      ticketCode: calling.ticketCode,
      counterLabel: calling.counterLabel,
      providerName: calling.providerName,
    };
  }
  const serving = servingTickets.find((ticket) => ticket.status === 'SERVING');
  if (!serving) {
    return null;
  }
  return {
    status: 'SERVING',
    ticketCode: serving.ticketCode,
    counterLabel: serving.counterLabel,
    providerName: serving.providerName,
  };
}

export interface ActiveDeskStripProps {
  services: CounterService[];
  selectedServiceId: string | null;
  onServiceChange: (serviceId: string | null) => void;
  callLabel: string;
  onCallLabelChange: (value: string) => void;
  onCallLabelBlur: () => void;
  callLabelError: string | null;
  callLabelInputRef: RefObject<HTMLInputElement | null>;
  recentCallLabels: string[];
  onSelectRecentCallLabel: (label: string) => void;
  shortcutsEnabled?: boolean;
  onToggleShortcuts?: () => void;
  spotlight: ActiveDeskSpotlight | null;
  countdownSeconds?: number;
  subscribeCountdown?: (onStoreChange: () => void) => () => void;
  getCountdownSeconds?: () => number;
  isRefreshing: boolean;
  onRefresh: () => void;
}

/**
 * Pinned Active Desk strip for the Counter Workstation: Service scope
 * selector, free-text Call Label input with recent quick picks, shortcut
 * popover trigger, active ticket spotlight, and the shared 10-second refresh
 * countdown with a manual refresh control.
 */
export const ActiveDeskStrip = memo(function ActiveDeskStrip({
  services,
  selectedServiceId,
  onServiceChange,
  callLabel,
  onCallLabelChange,
  onCallLabelBlur,
  callLabelError,
  callLabelInputRef,
  recentCallLabels,
  onSelectRecentCallLabel,
  shortcutsEnabled = true,
  onToggleShortcuts,
  spotlight,
  countdownSeconds,
  subscribeCountdown,
  getCountdownSeconds,
  isRefreshing,
  onRefresh,
}: ActiveDeskStripProps) {
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [shortcutHorizontalShift, setShortcutHorizontalShift] = useState(0);
  const shortcutPopoverId = useId();
  const stripRef = useRef<HTMLDivElement>(null);
  const shortcutContainerRef = useRef<HTMLDivElement>(null);
  const shortcutTriggerRef = useRef<HTMLButtonElement>(null);
  const shortcutPanelRef = useRef<HTMLElement>(null);

  useStickyHeightToken(stripRef, '--nt-counter-desk-strip-height');
  const trimmedCallLabel = callLabel.trim();
  const quickPickLabels = recentCallLabels.filter((label) => label !== trimmedCallLabel);

  useEffect(() => {
    if (!isShortcutsOpen) {
      return;
    }

    const container = shortcutContainerRef.current;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setIsShortcutsOpen(false);
        shortcutTriggerRef.current?.focus();
      }
    };

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        shortcutContainerRef.current &&
        !shortcutContainerRef.current.contains(target)
      ) {
        setIsShortcutsOpen(false);
      }
    };

    const handleFocusOut = (event: FocusEvent) => {
      const nextTarget = event.relatedTarget;
      if (!(nextTarget instanceof Node) || !shortcutContainerRef.current?.contains(nextTarget)) {
        setIsShortcutsOpen(false);
      }
    };

    const clampPanelToViewport = () => {
      const panel = shortcutPanelRef.current;
      if (!panel) {
        return;
      }
      const rect = panel.getBoundingClientRect();
      if (rect.width === 0) {
        return;
      }
      const margin = 16;
      const viewportWidth = window.innerWidth;
      let delta = 0;
      if (rect.left < margin) {
        delta = margin - rect.left;
      } else if (rect.right > viewportWidth - margin) {
        delta = viewportWidth - margin - rect.right;
      }
      if (delta !== 0) {
        setShortcutHorizontalShift((prev) => prev + delta);
      }
    };

    clampPanelToViewport();
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    container?.addEventListener('focusout', handleFocusOut);
    window.addEventListener('resize', clampPanelToViewport);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      container?.removeEventListener('focusout', handleFocusOut);
      window.removeEventListener('resize', clampPanelToViewport);
    };
  }, [isShortcutsOpen]);

  return (
    <div
      ref={stripRef}
      data-testid="active-desk-strip"
      className="relative z-30 flex min-h-16 h-auto shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-nt-rule bg-nt-surface px-4 py-2 md:sticky md:top-0"
    >
      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
        <Label htmlFor="counter-service-scope" className="whitespace-nowrap">
          Dịch vụ đang phụ trách
        </Label>
        <Select
          id="counter-service-scope"
          value={selectedServiceId ?? ''}
          onChange={(event) => {
            const value = event.target.value;
            onServiceChange(value === '' ? null : value);
          }}
          className="h-10 min-h-10 w-auto max-w-full px-2.5 py-0"
        >
          <option value="">Chọn dịch vụ</option>
          {services.map((service) => (
            <option key={service.id} value={service.id}>
              {service.serviceName}
            </option>
          ))}
        </Select>
      </div>

      <div className="flex min-w-0 max-w-full flex-col justify-center gap-1">
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
          <Label htmlFor="counter-call-label" className="whitespace-nowrap">
            Quầy phục vụ
          </Label>
          <Input
            id="counter-call-label"
            ref={callLabelInputRef}
            value={callLabel}
            onChange={(event) => onCallLabelChange(event.target.value)}
            onBlur={onCallLabelBlur}
            maxLength={MAX_CALL_LABEL_LENGTH}
            placeholder="Ví dụ: Quầy 02"
            aria-invalid={callLabelError ? 'true' : undefined}
            aria-describedby={callLabelError ? 'counter-call-label-error' : undefined}
            className="h-10 min-h-[40px] w-40 max-w-full py-1.5"
          />
        </div>
        {callLabelError && (
          <p
            id="counter-call-label-error"
            role="alert"
            className="text-xs font-medium leading-snug text-nt-crimson-ink"
          >
            {callLabelError}
          </p>
        )}
      </div>

      {quickPickLabels.length > 0 && (
        <div
          role="group"
          aria-label="Quầy phục vụ gần đây"
          className="flex min-w-0 flex-wrap items-center gap-1.5"
        >
          {quickPickLabels.map((label) => (
            <Button
              key={label}
              type="button"
              variant="outline"
              size="sm"
              title={label}
              onClick={() => onSelectRecentCallLabel(label)}
              className="max-w-[140px] truncate rounded-nt-instrument border-nt-rule-strong bg-nt-well px-2.5 text-xs font-medium text-nt-ink-muted hover:bg-nt-brand-wash hover:text-nt-brand"
            >
              {label}
            </Button>
          ))}
        </div>
      )}

      <div className="flex shrink-0 items-center gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="toggle-shortcuts-button"
          aria-pressed={shortcutsEnabled}
          onClick={onToggleShortcuts}
          className={cn(
            'h-10 min-h-[40px] gap-1.5 px-2.5 text-xs font-medium',
            shortcutsEnabled
              ? 'border-nt-brand bg-nt-brand-wash text-nt-brand hover:bg-nt-brand-wash/80'
              : 'border-nt-rule-strong bg-nt-well text-nt-ink-muted hover:bg-nt-well/80'
          )}
        >
          <span>Dùng phím tắt</span>
          <span
            aria-hidden="true"
            className={cn(
              'rounded-nt-instrument px-1.5 py-0.5 text-[11px] font-semibold',
              shortcutsEnabled
                ? 'bg-nt-brand text-nt-surface'
                : 'border border-nt-rule-strong bg-nt-surface text-nt-ink-muted'
            )}
          >
            {shortcutsEnabled ? 'Bật' : 'Tắt'}
          </span>
        </Button>

        <div ref={shortcutContainerRef} className="shrink-0 sm:relative">
          <Button
            ref={shortcutTriggerRef}
            type="button"
            variant="secondary"
            size="sm"
            aria-expanded={isShortcutsOpen}
            aria-controls={shortcutPopoverId}
            onClick={() => {
              setShortcutHorizontalShift(0);
              setIsShortcutsOpen((previous) => !previous);
            }}
            className="h-10 min-h-[40px] gap-1.5 px-2.5"
          >
            <Keyboard className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            <span>Phím tắt</span>
          </Button>

          {isShortcutsOpen && (
            <section
              ref={shortcutPanelRef}
              id={shortcutPopoverId}
              data-testid="shortcut-legend"
              aria-label="Phím tắt nhanh"
              style={
                shortcutHorizontalShift !== 0
                  ? { transform: `translateX(${shortcutHorizontalShift}px)` }
                  : undefined
              }
              className="absolute inset-x-4 top-full z-40 mt-1.5 w-auto max-w-[calc(100vw-2rem)] rounded-nt-pane border border-nt-rule-strong bg-nt-surface p-3 shadow-nt-popover sm:inset-x-auto sm:right-0 sm:w-64"
            >
              <p className="mb-2 text-xs font-semibold text-nt-ink">Phím tắt nhanh</p>
              {!shortcutsEnabled && (
                <p className="mb-2 text-xs text-nt-ink-muted">
                  Phím tắt đang tắt trên máy trạm này.
                </p>
              )}
              <ul className="space-y-1.5">
                {SHORTCUT_LEGEND.map((shortcut) => (
                  <li
                    key={shortcut.keys}
                    className="flex items-center justify-between gap-3 text-xs text-nt-ink-muted"
                  >
                    <span>{shortcut.label}</span>
                    <kbd className="rounded-nt-instrument border border-nt-rule bg-nt-well px-1.5 py-0.5 font-mono text-[11px] font-semibold text-nt-ink">
                      {shortcut.keys}
                    </kbd>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>

      {spotlight ? (
        <div
          data-testid="active-ticket-spotlight"
          data-spotlight-status={spotlight.status}
          className={cn(
            'flex min-h-10 min-w-0 max-w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded-nt-control border px-2.5 py-1',
            spotlight.status === 'CALLING'
              ? 'border-nt-amber-border bg-nt-amber-wash'
              : 'border-nt-moss-border bg-nt-moss-wash'
          )}
        >
          <span
            className={cn(
              'text-[11px] font-semibold whitespace-nowrap',
              spotlight.status === 'CALLING' ? 'text-nt-amber-ink' : 'text-nt-moss-ink'
            )}
          >
            {spotlight.status === 'CALLING' ? 'Đang gọi' : 'Đang phục vụ'}
          </span>
          <span className="font-tabular font-mono text-sm font-semibold text-nt-ink">
            {spotlight.ticketCode}
          </span>
          {spotlight.status === 'CALLING' && spotlight.counterLabel?.trim() ? (
            <span className="text-[11px] whitespace-nowrap text-nt-amber-ink">
              Quầy phục vụ: {spotlight.counterLabel.trim()}
            </span>
          ) : null}
          {spotlight.status === 'SERVING' && spotlight.providerName?.trim() ? (
            <span className="text-[11px] whitespace-nowrap text-nt-moss-ink">
              Điểm phục vụ: {spotlight.providerName.trim()}
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center gap-2">
        <RefreshCountdownLabel
          countdownSeconds={countdownSeconds}
          subscribeCountdown={subscribeCountdown}
          getCountdownSeconds={getCountdownSeconds}
        />
        <Button
          variant="secondary"
          size="sm"
          onClick={onRefresh}
          disabled={isRefreshing}
          aria-busy={isRefreshing ? 'true' : undefined}
          className="h-10 min-h-[40px]"
        >
          <RefreshCw
            className={cn('h-4 w-4', isRefreshing && 'animate-spin motion-reduce:animate-none')}
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <span>Làm mới</span>
        </Button>
      </div>
    </div>
  );
});
