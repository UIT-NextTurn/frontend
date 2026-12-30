'use client';

import { BellRing, Check, Copy, Pause, Play, Star, Ticket } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { Button } from '@/components/ui/button';
import { useLiveAnnouncer } from '@/components/ui/live-announcer';
import { SemanticStatusBadge } from '@/components/ui/semantic-status-badge';
import { SseConnectionStatus } from '@/components/ui/sse-connection-status';
import {
  CustomerMainSurface,
  useCustomerWebShell,
} from '@/features/customer/customer-web-shell-context';
import {
  createTurnAlertNotifier,
  type TurnAlertPermissionState,
  type TurnAlertPreference,
} from '@/features/tickets/turn-alert-notifier';
import { usePublicTicketStream } from '@/features/tickets/use-public-ticket-stream';
import type { ProjectedPublicTicket } from '@/lib/bff/public-projections';
import { formatLocalWorkDate, recordTicketLedgerEntry } from '@/lib/ledger/ticket-ledger';
import { readTicketAccessToken } from '@/lib/tickets/ticket-access-token';
import type { SseEventSourceFactory } from '@/lib/sse/lifecycle';
import {
  isTerminalTicketStatus,
  type PublicTicketSnapshotFetcher,
  type PublicTicketStatus,
} from '@/lib/sse/public-ticket';
import { cn } from '@/lib/utils';

export const CALLING_PULSE_DURATION_MS = 5_000;

export interface PerforatedTicketViewProps {
  tenantSlug: string;
  tenantName: string;
  initialTicket: ProjectedPublicTicket;
  eventSourceFactory?: SseEventSourceFactory;
  gracePeriodMs?: number;
  fetchSnapshot?: PublicTicketSnapshotFetcher;
}

function getStatusBannerCopy(status: PublicTicketStatus, counterLabel: string | null): string {
  switch (status) {
    case 'WAITING':
      return 'Phiếu của bạn đang trong hàng chờ. Vui lòng theo dõi màn hình sảnh hoặc trang này.';
    case 'CALLING':
      return counterLabel
        ? `Đến lượt bạn. Vui lòng di chuyển tới ${counterLabel}.`
        : 'Đến lượt bạn. Vui lòng di chuyển tới quầy phục vụ.';
    case 'SERVING':
      return counterLabel
        ? `Bạn đang được phục vụ tại ${counterLabel}.`
        : 'Bạn đang được phục vụ tại quầy.';
    case 'COMPLETED':
      return 'Lượt phục vụ của bạn đã hoàn thành. Cảm ơn bạn đã sử dụng dịch vụ.';
    case 'NO_SHOW':
      return 'Phiếu đã chuyển trạng thái vắng mặt. Vui lòng liên hệ nhân viên quầy nếu cần hỗ trợ.';
  }
}

function getTurnAlertFeedback(permission: TurnAlertPermissionState, enabled: boolean): string {
  switch (permission) {
    case 'denied':
      return 'Trình duyệt đang chặn thông báo đến lượt. Bạn vẫn sẽ thấy cảnh báo trên trang này.';
    case 'granted':
      return enabled
        ? 'Thông báo đến lượt đang bật trên trình duyệt này.'
        : 'Trình duyệt đã cho phép thông báo đến lượt.';
    case 'default':
      return 'Bật để nhận thông báo trên trình duyệt khi sắp đến lượt hoặc đến lượt.';
    case 'unsupported':
      return '';
  }
}

function getServerTurnAlertPermission(): TurnAlertPermissionState {
  return 'unsupported';
}

function getServerTurnAlertPreference(): TurnAlertPreference {
  return 'unset';
}

/**
 * Perforated digital Queue Ticket tracker (`/<tenantSlug>/tickets/[code]`).
 * Separates identity/state (upper zone) from live wait metrics and SSE
 * connection status (lower zone) with a dashed `--nt-ticket-perforation` tear
 * line and semicircular side cutouts. Never renders `customerName`,
 * `customerPhone`, or `providerName`, and never persists `feedbackToken`.
 */
export function PerforatedTicketView({
  tenantSlug,
  tenantName,
  initialTicket,
  eventSourceFactory,
  gracePeriodMs,
  fetchSnapshot,
}: PerforatedTicketViewProps) {
  const initialTerminal = isTerminalTicketStatus(initialTicket.status);
  const [ticketAccessToken] = useState<string | null>(
    () =>
      initialTicket.ticketAccessToken ?? readTicketAccessToken(tenantSlug, initialTicket.ticketCode)
  );

  const {
    ticket: liveTicket,
    state: connectionState,
    label: connectionLabel,
    refresh,
  } = usePublicTicketStream({
    tenantCode: tenantSlug,
    ticketCode: initialTicket.ticketCode,
    ticketAccessToken,
    enabled: !initialTerminal,
    eventSourceFactory,
    gracePeriodMs,
    fetchSnapshot,
  });

  const status: PublicTicketStatus = liveTicket?.status ?? initialTicket.status;
  const counterLabel = liveTicket?.counterLabel ?? initialTicket.counterLabel;
  const peopleAheadCount = liveTicket?.peopleAheadCount ?? initialTicket.peopleAheadCount;
  const estimatedWaitMinutes =
    liveTicket?.estimatedWaitMinutes ?? initialTicket.estimatedWaitMinutes;
  const currentServingNumber =
    liveTicket?.currentServingNumber ?? initialTicket.currentServingNumber;
  const approachingTurnAlert =
    liveTicket?.approachingTurnAlert ?? initialTicket.approachingTurnAlert;
  const feedbackToken = liveTicket?.feedbackToken ?? initialTicket.feedbackToken;

  const { announce } = useLiveAnnouncer();
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const [pulseStoppedForCall, setPulseStoppedForCall] = useState(false);
  const [isPulsePaused, setIsPulsePaused] = useState(false);
  const previousStatusRef = useRef<PublicTicketStatus>(status);
  const previousApproachingRef = useRef<boolean>(approachingTurnAlert);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);
  const [turnAlertNotifier] = useState(createTurnAlertNotifier);
  const turnAlertPermission = useSyncExternalStore(
    turnAlertNotifier.subscribe,
    turnAlertNotifier.getPermission,
    getServerTurnAlertPermission
  );
  const turnAlertPreference = useSyncExternalStore(
    turnAlertNotifier.subscribe,
    turnAlertNotifier.getPreference,
    getServerTurnAlertPreference
  );
  const turnAlertsEnabled = turnAlertPermission === 'granted' && turnAlertPreference !== 'disabled';

  useEffect(() => {
    if (!turnAlertsEnabled || turnAlertPermission !== 'granted') {
      return;
    }

    if (status === 'WAITING' && approachingTurnAlert) {
      turnAlertNotifier.notify({
        ticketCode: initialTicket.ticketCode,
        event: 'approaching',
        counterLabel,
      });
      return;
    }

    if (status === 'CALLING') {
      turnAlertNotifier.notify({
        ticketCode: initialTicket.ticketCode,
        event: 'calling',
        counterLabel,
      });
    }
  }, [
    approachingTurnAlert,
    counterLabel,
    initialTicket.ticketCode,
    status,
    turnAlertNotifier,
    turnAlertPermission,
    turnAlertsEnabled,
  ]);

  const handleToggleTurnAlerts = useCallback(async () => {
    if (turnAlertPermission === 'denied' || turnAlertPermission === 'unsupported') {
      return;
    }

    if (turnAlertsEnabled) {
      turnAlertNotifier.setPreference('disabled');
      return;
    }

    if (turnAlertPermission === 'granted') {
      turnAlertNotifier.setPreference('enabled');
      return;
    }

    const nextPermission = await turnAlertNotifier.requestPermission();
    if (nextPermission === 'granted') {
      turnAlertNotifier.setPreference('enabled');
    }
  }, [turnAlertNotifier, turnAlertPermission, turnAlertsEnabled]);

  // Record this ticket in the same-day device ledger (`nt.tickets.v1`) without feedbackToken or PII.
  useEffect(() => {
    recordTicketLedgerEntry({
      ticketCode: initialTicket.ticketCode,
      tenantCode: tenantSlug,
      workDate: initialTicket.workDate ?? formatLocalWorkDate(),
      serviceName: initialTicket.serviceName ?? 'Dịch vụ tại quầy',
      customerType: initialTicket.customerType,
    });
  }, [
    initialTicket.ticketCode,
    initialTicket.workDate,
    initialTicket.serviceName,
    initialTicket.customerType,
    tenantSlug,
  ]);

  // Auto-stop CALLING pulse after 5 seconds (WCAG 2.2 SC 2.2.2 Technique G11).
  useEffect(() => {
    if (status !== 'CALLING') {
      return;
    }

    const stopHandle = window.setTimeout(() => {
      setPulseStoppedForCall(true);
    }, CALLING_PULSE_DURATION_MS);

    return () => {
      window.clearTimeout(stopHandle);
      setPulseStoppedForCall(false);
    };
  }, [status]);

  // Announce live ticket status transitions and approaching turn alerts via persistent LiveAnnouncer.
  useEffect(() => {
    if (previousStatusRef.current !== status) {
      previousStatusRef.current = status;
      announce(
        getStatusBannerCopy(status, counterLabel),
        status === 'CALLING' ? 'assertive' : 'polite'
      );
    }
  }, [announce, counterLabel, status]);

  useEffect(() => {
    const wasApproaching = previousApproachingRef.current;
    previousApproachingRef.current = approachingTurnAlert;
    if (!wasApproaching && approachingTurnAlert && status === 'WAITING') {
      announce('Sắp đến lượt của bạn. Vui lòng có mặt gần khu vực quầy phục vụ.', 'polite');
    }
  }, [announce, approachingTurnAlert, status]);

  const handleCopyLink = useCallback(async () => {
    if (typeof window === 'undefined') {
      return;
    }
    try {
      await navigator.clipboard?.writeText(window.location.href);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
      setCopied(true);
      announce('Đã sao chép liên kết phiếu thứ tự.', 'polite');
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopied(false);
      }, 2_000);
    } catch {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
      setCopied(false);
    }
  }, [announce]);

  const handleTogglePulse = useCallback(() => {
    const nextPaused = !isPulsePaused;
    setIsPulsePaused(nextPaused);
    if (!nextPaused) {
      setPulseStoppedForCall(false);
    }
    announce(
      nextPaused ? 'Đã dừng hiệu ứng nhấp nháy.' : 'Đã bật lại hiệu ứng nhấp nháy.',
      'polite'
    );
  }, [announce, isPulsePaused]);

  const isCalling = status === 'CALLING';
  const isPulsing = isCalling && !pulseStoppedForCall && !isPulsePaused;
  const { isInsideShell } = useCustomerWebShell();
  const isCompleted = status === 'COMPLETED';
  const isActiveTicket = status === 'WAITING' || status === 'CALLING' || status === 'SERVING';
  const showTurnAlertControl = isActiveTicket && turnAlertPermission !== 'unsupported';
  const showFeedbackCta = isCompleted && Boolean(feedbackToken && feedbackToken.trim().length > 0);

  return (
    <CustomerMainSurface className="min-h-screen bg-nt-customer-canvas px-4 py-6 text-nt-ink sm:py-10">
      <div className="mx-auto w-full max-w-md space-y-4">
        <article
          data-perforated-ticket="true"
          className={cn(
            'relative overflow-hidden rounded-nt-ticket border bg-nt-customer-card',
            isCalling ? 'border-nt-amber-border shadow-nt-calling' : 'border-nt-rule'
          )}
        >
          {/* Upper Zone: Identity, Ticket Code, Live State */}
          <div className="space-y-4 p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                {isInsideShell ? null : (
                  <p className="truncate text-sm font-semibold text-nt-ink-muted">{tenantName}</p>
                )}
                <p className="text-xs font-medium text-nt-ink-subtle">Phiếu thứ tự điện tử</p>
              </div>
              {initialTicket.customerType ? (
                <SemanticStatusBadge status={initialTicket.customerType} />
              ) : null}
            </div>

            <div className="py-2 text-center">
              <h1
                data-ticket-hero-code="true"
                className="font-tabular text-[56px] font-bold leading-[1.05] tracking-tight text-nt-ink sm:text-[64px]"
              >
                {initialTicket.ticketCode}
              </h1>
              {initialTicket.serviceName ? (
                <p className="mt-2 text-base font-semibold text-nt-ink-muted">
                  {initialTicket.serviceName}
                </p>
              ) : null}
            </div>

            {/* Live Status Banner */}
            <div
              role="status"
              aria-live="off"
              data-ticket-status-banner={status}
              data-pulse-active={isPulsing ? 'true' : 'false'}
              className={cn(
                'relative rounded-nt-pane border p-4',
                status === 'CALLING' && 'border-nt-amber-border bg-nt-amber-wash text-nt-amber-ink',
                isPulsing &&
                  'after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:ring-2 after:ring-nt-amber-border after:shadow-nt-calling after:animate-nt-calling-pulse motion-reduce:after:animate-none',
                status === 'SERVING' &&
                  'border-nt-status-positive-border bg-nt-status-positive-wash text-nt-status-positive-ink',
                status === 'WAITING' && 'border-nt-rule bg-nt-well text-nt-ink',
                status === 'COMPLETED' && 'border-nt-moss-border bg-nt-moss-wash text-nt-moss-ink',
                status === 'NO_SHOW' &&
                  'border-nt-crimson-border bg-nt-crimson-wash text-nt-crimson-ink'
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <SemanticStatusBadge status={status} />
                {counterLabel ? (
                  <span className="text-sm font-bold">Quầy phục vụ: {counterLabel}</span>
                ) : null}
              </div>
              <p className="mt-2 text-sm leading-relaxed">
                {getStatusBannerCopy(status, counterLabel)}
              </p>
              {isCalling ? (
                <div className="mt-2.5 flex justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-pressed={isPulsePaused}
                    onClick={handleTogglePulse}
                    className="h-8 gap-1.5 border-nt-amber-ink bg-nt-customer-card px-2.5 text-xs text-nt-amber-ink hover:bg-nt-well"
                  >
                    {isPulsePaused ? (
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{isPulsePaused ? 'Bật nhấp nháy' : 'Dừng nhấp nháy'}</span>
                  </Button>
                </div>
              ) : null}
            </div>
          </div>

          {/* Perforated Tear Line with Semicircular Side Cutouts */}
          <div className="relative flex items-center" aria-hidden="true">
            <span className="-ml-3 h-6 w-6 shrink-0 rounded-full border border-nt-rule bg-nt-customer-canvas" />
            <div className="w-full border-t-2 border-dashed border-nt-ticket-perforation" />
            <span className="-mr-3 h-6 w-6 shrink-0 rounded-full border border-nt-rule bg-nt-customer-canvas" />
          </div>

          {/* Lower Zone: Live Queue Metrics, Approaching Alert, Connection Status */}
          <div className="space-y-4 p-6">
            {approachingTurnAlert && status === 'WAITING' ? (
              <div
                role="status"
                aria-live="off"
                data-approaching-alert="true"
                className="flex items-start gap-2.5 rounded-nt-control border border-nt-amber-border bg-nt-amber-wash p-3 text-sm font-medium text-nt-amber-ink"
              >
                <BellRing className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Sắp đến lượt của bạn. Vui lòng có mặt gần khu vực quầy phục vụ.</span>
              </div>
            ) : null}

            {showTurnAlertControl ? (
              <div
                data-turn-alert-control="true"
                className="space-y-2 rounded-nt-pane border border-nt-rule bg-nt-paper p-3"
              >
                <Button
                  type="button"
                  variant="outline"
                  aria-pressed={turnAlertsEnabled}
                  disabled={turnAlertPermission === 'denied'}
                  onClick={() => void handleToggleTurnAlerts()}
                  className={cn(
                    'min-h-11 min-w-11 w-full',
                    turnAlertsEnabled
                      ? 'border-nt-brand-border bg-nt-brand-wash text-nt-brand-ink hover:bg-nt-brand-wash'
                      : 'border-nt-rule-strong bg-nt-surface text-nt-ink hover:bg-nt-well'
                  )}
                >
                  <BellRing className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Thông báo đến lượt</span>
                </Button>
                <p
                  data-turn-alert-status={turnAlertPermission}
                  className={cn(
                    'text-xs leading-relaxed',
                    turnAlertPermission === 'denied' ? 'text-nt-amber-ink' : 'text-nt-ink-muted'
                  )}
                >
                  {getTurnAlertFeedback(turnAlertPermission, turnAlertsEnabled)}
                </p>
              </div>
            ) : null}

            <dl className="grid grid-cols-1 gap-2 rounded-nt-pane border border-nt-rule bg-nt-paper p-3 text-center sm:grid-cols-3">
              <div>
                <dt className="text-xs font-medium text-nt-ink-subtle">Số người chờ phía trước</dt>
                <dd
                  data-metric="peopleAheadCount"
                  className="font-tabular mt-1 text-lg font-bold text-nt-ink"
                >
                  {peopleAheadCount !== null ? peopleAheadCount : '—'}
                </dd>
              </div>
              <div className="border-y border-nt-rule py-2 sm:border-x sm:border-y-0 sm:px-1 sm:py-0">
                <dt className="text-xs font-medium text-nt-ink-subtle">Dự kiến chờ</dt>
                <dd
                  data-metric="estimatedWaitMinutes"
                  className="font-tabular mt-1 text-lg font-bold text-nt-ink"
                >
                  {estimatedWaitMinutes !== null ? `${estimatedWaitMinutes} phút` : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-nt-ink-subtle">Số đang phục vụ tại quầy</dt>
                <dd
                  data-metric="currentServingNumber"
                  className="font-tabular mt-1 text-lg font-bold text-nt-brand-ink"
                >
                  {currentServingNumber ?? '—'}
                </dd>
              </div>
            </dl>

            {showFeedbackCta && feedbackToken ? (
              <Link
                href={`/${encodeURIComponent(tenantSlug)}/feedback/${encodeURIComponent(feedbackToken)}`}
                rel="noreferrer"
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-nt-control bg-nt-tenant-brand px-4 text-sm font-semibold text-nt-tenant-brand-contrast transition-opacity hover:opacity-90"
              >
                <Star className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Đánh giá trải nghiệm</span>
              </Link>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-nt-rule pt-4">
              {initialTerminal ? (
                <span className="text-xs font-medium text-nt-ink-subtle">
                  Phiếu đã kết thúc lượt phục vụ
                </span>
              ) : (
                <SseConnectionStatus
                  state={connectionState}
                  label={connectionLabel}
                  onRefresh={refresh}
                />
              )}

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleCopyLink()}
                className="border-nt-rule-strong bg-nt-surface px-3 text-xs text-nt-ink hover:bg-nt-well"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-nt-brand-ink" aria-hidden="true" />
                    <span>Đã sao chép</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Sao chép liên kết</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        </article>

        {isInsideShell ? null : (
          <div className="flex items-center justify-between gap-3 px-1">
            <Link
              href={`/${encodeURIComponent(tenantSlug)}/tickets/recover`}
              className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-nt-brand-ink hover:underline"
            >
              <Ticket className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Phiếu của bạn</span>
            </Link>

            <Link
              href={`/${encodeURIComponent(tenantSlug)}`}
              className="inline-flex min-h-11 items-center text-sm font-medium text-nt-ink-muted hover:text-nt-ink"
            >
              Về trang cơ sở
            </Link>
          </div>
        )}
      </div>
    </CustomerMainSurface>
  );
}
