'use client';

import { RefreshCw, Tv } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useLiveAnnouncer } from '@/components/ui/live-announcer';
import { TimerDisplay, type TimerMilestone } from '@/components/ui/timer-display';
import { cn } from '@/lib/utils';

export const LOBBY_RETRY_BACKOFF_SECONDS = [5, 10, 20, 30] as const;
export const LOBBY_RELOAD_COOLDOWN_MS = 60_000;
export const LOBBY_FALLBACK_POLL_SECONDS = 60;
const RELOAD_TIMESTAMP_STORAGE_KEY = 'nextturn:lobby-display:last-reload-ms';

export interface LobbyAutoRecoveryViewProps {
  onRetry: () => void;
  onReload?: () => void;
  backoffSeconds?: readonly number[];
  reloadCooldownMs?: number;
  fallbackPollSeconds?: number;
  eyebrow?: string;
  title?: string;
  description?: string;
  alertTitle?: string;
  alertMessage?: string;
  retryDisabled?: boolean;
}

function readLastReloadTimestamp(): number | null {
  try {
    const raw = window.sessionStorage.getItem(RELOAD_TIMESTAMP_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeLastReloadTimestamp(timestampMs: number): void {
  try {
    window.sessionStorage.setItem(RELOAD_TIMESTAMP_STORAGE_KEY, String(timestampMs));
  } catch {
    // Ignore storage quota / privacy mode errors on unattended TVs.
  }
}

function defaultReload(): void {
  window.location.reload();
}

/**
 * Unattended Lobby TV recovery screen styled strictly with `--nt-lobby-*`
 * tokens. Runs a bounded countdown calling `onRetry()` (`reset()`) across
 * increasing backoff intervals before falling back to a cooldown-guarded page
 * reload so an unreachable server never causes tight reload loops.
 */
export function LobbyAutoRecoveryView({
  onRetry,
  onReload = defaultReload,
  backoffSeconds = LOBBY_RETRY_BACKOFF_SECONDS,
  reloadCooldownMs = LOBBY_RELOAD_COOLDOWN_MS,
  fallbackPollSeconds = LOBBY_FALLBACK_POLL_SECONDS,
  eyebrow = 'Màn hình sảnh chờ',
  title = 'Màn hình sảnh chờ tạm gián đoạn',
  description = 'Nền tảng đang tự động kết nối lại bảng gọi số. Quý khách vui lòng chờ trong giây lát.',
  alertTitle = 'Đang tự động khôi phục kết nối',
  alertMessage = 'Nền tảng sẽ tự động thử kết nối lại hoặc tải lại màn hình khi máy chủ sẵn sàng.',
  retryDisabled = false,
}: LobbyAutoRecoveryViewProps) {
  const { announce } = useLiveAnnouncer();
  const initialDelay = backoffSeconds[0] ?? 5;
  const [attempt, setAttempt] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(initialDelay);
  const [cycleDuration, setCycleDuration] = useState(initialDelay);
  const [recoveryTick, setRecoveryTick] = useState(0);
  const [reloadDeferred, setReloadDeferred] = useState(false);

  const attemptRef = useRef(attempt);
  const onRetryRef = useRef(onRetry);
  const onReloadRef = useRef(onReload);

  useEffect(() => {
    attemptRef.current = attempt;
  }, [attempt]);

  useEffect(() => {
    onRetryRef.current = onRetry;
    onReloadRef.current = onReload;
  }, [onRetry, onReload]);

  const executeScheduledRecovery = useCallback(() => {
    const currentAttempt = attemptRef.current;

    if (currentAttempt < backoffSeconds.length) {
      const nextAttempt = currentAttempt + 1;
      const nextDelay =
        nextAttempt < backoffSeconds.length ? backoffSeconds[nextAttempt] : fallbackPollSeconds;

      attemptRef.current = nextAttempt;
      setAttempt(nextAttempt);
      setSecondsLeft(nextDelay);
      setCycleDuration(nextDelay);
      setRecoveryTick((tick) => tick + 1);
      if (nextAttempt < backoffSeconds.length) {
        announce(
          `Tự động thử lại kết nối lần ${nextAttempt + 1}/${backoffSeconds.length} sau ${nextDelay} giây.`,
          'polite'
        );
      } else {
        announce(`Đang chuẩn bị tải lại toàn bộ màn hình sau ${nextDelay} giây.`, 'polite');
      }
      onRetryRef.current();
      return;
    }

    const nowMs = Date.now();
    const lastReloadMs = readLastReloadTimestamp();
    const withinCooldown = lastReloadMs !== null && nowMs - lastReloadMs < reloadCooldownMs;

    if (!withinCooldown) {
      writeLastReloadTimestamp(nowMs);
      setReloadDeferred(false);
      setSecondsLeft(fallbackPollSeconds);
      setCycleDuration(fallbackPollSeconds);
      setRecoveryTick((tick) => tick + 1);
      announce('Đang tải lại toàn bộ màn hình sảnh chờ.', 'polite');
      onReloadRef.current();
      return;
    }

    // Server is still unreachable within the cooldown window; keep polling
    // at a bounded interval via in-place reset instead of tight-reloading.
    setReloadDeferred(true);
    setSecondsLeft(fallbackPollSeconds);
    setCycleDuration(fallbackPollSeconds);
    setRecoveryTick((tick) => tick + 1);
    announce(
      `Máy chủ tạm thời chưa phản hồi. Nền tảng sẽ tự kiểm tra lại sau ${fallbackPollSeconds} giây.`,
      'polite'
    );
    onRetryRef.current();
  }, [announce, backoffSeconds, fallbackPollSeconds, reloadCooldownMs]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (secondsLeft <= 1) {
        executeScheduledRecovery();
        return;
      }
      setSecondsLeft(secondsLeft - 1);
    }, 1000);

    return () => {
      window.clearTimeout(timer);
    };
  }, [secondsLeft, recoveryTick, executeScheduledRecovery]);

  const handleManualRetry = () => {
    const nextDelay = backoffSeconds[Math.min(attempt, backoffSeconds.length - 1)] ?? 5;
    setSecondsLeft(nextDelay);
    setCycleDuration(nextDelay);
    setRecoveryTick((tick) => tick + 1);
    announce('Đang thử kết nối lại màn hình sảnh chờ.', 'polite');
    onRetry();
  };

  const maxResetAttempts = backoffSeconds.length;
  const isPendingReload = attempt >= maxResetAttempts && !reloadDeferred;

  const timerMilestones = useMemo<readonly TimerMilestone[]>(() => {
    const thresholds = [30, 10, 5].filter((threshold) => threshold < cycleDuration);
    const actionLabel = reloadDeferred
      ? 'tự kiểm tra lại'
      : isPendingReload
        ? 'tải lại màn hình'
        : 'tự động thử lại';

    return thresholds.map((threshold) => ({
      id: `lobby-recovery-${threshold}s`,
      atSeconds: threshold,
      message: `Còn ${threshold} giây trước khi ${actionLabel}.`,
      politeness: 'polite',
    }));
  }, [cycleDuration, isPendingReload, reloadDeferred]);

  return (
    <main
      data-recovery-mode="lobby"
      className="flex min-h-screen flex-col items-center justify-center bg-nt-lobby-bg px-6 py-12 text-nt-lobby-ink"
    >
      <Card className="w-full max-w-xl border-nt-lobby-divider bg-nt-lobby-panel text-nt-lobby-ink">
        <CardHeader className="space-y-3">
          <span className="inline-flex w-fit items-center gap-2 rounded-nt-control bg-nt-lobby-call-beacon px-3 py-1 text-xs font-semibold text-nt-ink">
            <Tv className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{eyebrow}</span>
          </span>
          <CardTitle as="h1" className="text-2xl text-nt-lobby-ink sm:text-3xl">
            {title}
          </CardTitle>
          <CardDescription className="text-base text-nt-lobby-muted">{description}</CardDescription>
        </CardHeader>

        <CardContent className="space-y-6">
          <Alert
            role="alert"
            className="border-nt-lobby-call-beacon bg-nt-lobby-bg text-nt-lobby-ink [&>svg]:text-nt-lobby-call-beacon"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <AlertTitle as="h2">{alertTitle}</AlertTitle>
            <AlertDescription className="text-nt-lobby-muted">{alertMessage}</AlertDescription>
          </Alert>

          <div
            data-testid="lobby-recovery-countdown"
            className="rounded-nt-control border border-nt-lobby-divider bg-nt-lobby-bg px-4 py-3 text-sm text-nt-lobby-muted"
          >
            {reloadDeferred ? (
              <span>
                Máy chủ tạm thời chưa phản hồi. Nền tảng sẽ tự kiểm tra lại sau{' '}
                <TimerDisplay
                  seconds={secondsLeft}
                  formattedValue={`${secondsLeft} giây`}
                  direction="down"
                  milestones={timerMilestones}
                  resetKey={`${attempt}-${recoveryTick}-deferred`}
                  label="Thời gian chờ kiểm tra lại kết nối"
                  className="font-semibold text-nt-lobby-ink"
                />
                .
              </span>
            ) : isPendingReload ? (
              <span>
                Đang chuẩn bị tải lại toàn bộ màn hình sau{' '}
                <TimerDisplay
                  seconds={secondsLeft}
                  formattedValue={`${secondsLeft} giây`}
                  direction="down"
                  milestones={timerMilestones}
                  resetKey={`${attempt}-${recoveryTick}-reload`}
                  label="Thời gian chờ tải lại màn hình"
                  className="font-semibold text-nt-lobby-ink"
                />
                .
              </span>
            ) : (
              <span>
                Tự động thử lại sau{' '}
                <TimerDisplay
                  seconds={secondsLeft}
                  formattedValue={`${secondsLeft} giây`}
                  direction="down"
                  milestones={timerMilestones}
                  resetKey={`${attempt}-${recoveryTick}-retry`}
                  label="Thời gian chờ tự động thử lại"
                  className="font-semibold text-nt-lobby-ink"
                />{' '}
                <span className="font-tabular">
                  (lần {attempt + 1}/{maxResetAttempts})
                </span>
                .
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              focusTone="inverse"
              disabled={retryDisabled}
              className="bg-nt-lobby-call-beacon text-nt-ink hover:bg-nt-lobby-call-beacon hover:opacity-90"
              onClick={handleManualRetry}
            >
              <RefreshCw
                className={cn(
                  'h-4 w-4 shrink-0',
                  retryDisabled && 'animate-spin motion-reduce:animate-none'
                )}
                aria-hidden="true"
              />
              <span>{retryDisabled ? 'Đang kết nối...' : 'Thử lại ngay'}</span>
            </Button>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
