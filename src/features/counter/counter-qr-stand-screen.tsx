'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MapPin, Maximize2, QrCode, RefreshCw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { parseAsString, useQueryState } from 'nuqs';
import { QRCodeSVG } from 'qrcode.react';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { FormPaneSkeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

import { fetchCounterReceptionPoints, fetchCounterReceptionQr } from './counter-intake-api';
import type { CounterReceptionPoint, CounterReceptionQr } from './counter-intake.schema';
import { selectActiveReceptionPoints } from './counter-intake-view';
import { CounterQrGuardedExit } from './counter-qr-guarded-exit';
import { readCounterErrorInfo } from './counter-queue-view';
import {
  DEFAULT_QR_ROTATION_SECONDS,
  QR_STAND_DYNAMIC_ERROR_MESSAGE,
  QR_STAND_EMPTY_MESSAGE,
  QR_STAND_INACTIVE_BODY,
  QR_STAND_INACTIVE_TITLE,
  QR_STAND_LOAD_ERROR_MESSAGE,
  QR_STAND_NO_SELECTION_MESSAGE,
  QR_STAND_STATIC_ERROR_MESSAGE,
  resolveCounterQrMode,
  resolveCounterQrPointSelection,
  resolveQrCountdownProgress,
  resolveQrRefreshDelayMs,
  resolveQrRemainingSeconds,
  resolveQrRetryDelayMs,
  resolveQrRotationSeconds,
} from './counter-qr-stand';
import { COUNTER_STORAGE_CHANGE_EVENT } from './counter-queue-storage';
import {
  readRememberedReceptionPointId,
  writeRememberedReceptionPointId,
} from './counter-reception-storage';
import { CounterSessionExpiredCard } from './counter-session-expired-card';

const COUNTDOWN_RADIUS = 34;
const COUNTDOWN_CIRCUMFERENCE = 2 * Math.PI * COUNTDOWN_RADIUS;
const EMPTY_POINTS: CounterReceptionPoint[] = [];

const RECEPTION_QR_QUERY_KEY_PREFIX = ['counter', 'qr-stand', 'qr'] as const;

export const counterQrStandQueryKeys = {
  receptionPoints: (tenantCode: string) =>
    ['counter', 'qr-stand', tenantCode, 'reception-points'] as const,
  receptionQrPrefix: RECEPTION_QR_QUERY_KEY_PREFIX,
  receptionQr: (pointId: string) => [...RECEPTION_QR_QUERY_KEY_PREFIX, pointId] as const,
};

interface CounterReceptionQrEntry {
  qr: CounterReceptionQr;
  deadlineMs: number;
  initialRemainingSeconds: number;
  totalRotationSeconds: number;
}

function subscribeReceptionStorage(onStoreChange: () => void): () => void {
  window.addEventListener('storage', onStoreChange);
  window.addEventListener(COUNTER_STORAGE_CHANGE_EVENT, onStoreChange);
  return () => {
    window.removeEventListener('storage', onStoreChange);
    window.removeEventListener(COUNTER_STORAGE_CHANGE_EVENT, onStoreChange);
  };
}

function getServerRememberedPointId(): string | null {
  return null;
}

function requestFullscreenSafely(): void {
  if (typeof document === 'undefined' || document.fullscreenElement) {
    return;
  }
  try {
    const result = document.documentElement?.requestFullscreen?.();
    if (result && typeof result.catch === 'function') {
      void result.catch(() => {});
    }
  } catch {
    // Fullscreen API is a progressive enhancement; kiosk layout works without it.
  }
}

interface CounterReceptionQrState {
  qr: CounterReceptionQr | null;
  hasError: boolean;
  remainingSeconds: number | null;
  totalRotationSeconds: number;
  retryNow: () => void;
}

function useCounterReceptionQr(
  point: CounterReceptionPoint,
  onReceptionPointPaused: () => void,
  onSessionExpired: () => void
): CounterReceptionQrState {
  const queryClient = useQueryClient();
  const pointId = point.id;

  const [countdownTick, setCountdownTick] = useState<{
    deadlineMs: number;
    seconds: number;
  } | null>(null);

  const retryTimerRef = useRef<number | null>(null);
  const consecutiveFailuresRef = useRef(0);

  useEffect(() => {
    return () => {
      void queryClient.cancelQueries({
        queryKey: counterQrStandQueryKeys.receptionQr(pointId),
      });
    };
  }, [pointId, queryClient]);

  const qrQuery = useQuery<CounterReceptionQrEntry, Error>({
    queryKey: counterQrStandQueryKeys.receptionQr(pointId),
    queryFn: async ({ signal }) => {
      try {
        const payload = await fetchCounterReceptionQr(pointId, signal);
        consecutiveFailuresRef.current = 0;
        const nowMs = Date.now();
        const remaining = resolveQrRemainingSeconds(payload, nowMs);
        return {
          qr: payload,
          deadlineMs: nowMs + remaining * 1_000,
          initialRemainingSeconds: remaining,
          totalRotationSeconds: resolveQrRotationSeconds(payload),
        };
      } catch (error) {
        const errorInfo = readCounterErrorInfo(error);
        if (errorInfo?.status === 401 || errorInfo?.errorCode === 'CHECKIN_003') {
          consecutiveFailuresRef.current = 0;
        } else {
          consecutiveFailuresRef.current += 1;
        }
        throw error;
      }
    },
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const handledErrorCountRef = useRef(qrQuery.errorUpdateCount);

  const qrEntry = qrQuery.data ?? null;
  const qr = qrEntry?.qr ?? null;
  const deadlineMs = qrEntry?.deadlineMs ?? null;
  const totalRotationSeconds = qrEntry?.totalRotationSeconds ?? DEFAULT_QR_ROTATION_SECONDS;
  const effectiveMode = resolveCounterQrMode(point, qr);

  const errorInfo = qrQuery.error ? readCounterErrorInfo(qrQuery.error) : null;
  const isSessionExpired = errorInfo?.status === 401;
  const isPaused = errorInfo?.errorCode === 'CHECKIN_003';
  const hasError = Boolean(qrQuery.error) && !isSessionExpired && !isPaused;
  const refetchQr = qrQuery.refetch;

  const retryNow = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    consecutiveFailuresRef.current = 0;
    void refetchQr();
  }, [refetchQr]);

  useEffect(() => {
    if (
      qrQuery.isFetching ||
      qrQuery.errorUpdateCount === 0 ||
      qrQuery.errorUpdateCount === handledErrorCountRef.current
    ) {
      return;
    }
    handledErrorCountRef.current = qrQuery.errorUpdateCount;
    if (isSessionExpired) {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      queryClient.removeQueries({
        queryKey: counterQrStandQueryKeys.receptionQr(pointId),
        exact: true,
      });
      onSessionExpired();
      return;
    }
    if (isPaused) {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      queryClient.removeQueries({
        queryKey: counterQrStandQueryKeys.receptionQr(pointId),
        exact: true,
      });
      onReceptionPointPaused();
    }
  }, [
    isPaused,
    isSessionExpired,
    onReceptionPointPaused,
    onSessionExpired,
    pointId,
    qrQuery.errorUpdateCount,
    qrQuery.isFetching,
    queryClient,
  ]);

  useEffect(() => {
    if (
      isPaused ||
      isSessionExpired ||
      !qrEntry ||
      effectiveMode !== 'DYNAMIC' ||
      deadlineMs === null
    ) {
      return;
    }
    const remainingAtSchedule = Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1_000));
    const delayMs = resolveQrRefreshDelayMs(remainingAtSchedule);
    const timerId = window.setTimeout(() => {
      void refetchQr();
    }, delayMs);
    return () => {
      window.clearTimeout(timerId);
    };
  }, [effectiveMode, qrEntry, deadlineMs, isPaused, isSessionExpired, refetchQr]);

  useEffect(() => {
    if (
      isPaused ||
      isSessionExpired ||
      !hasError ||
      effectiveMode !== 'DYNAMIC' ||
      qrQuery.errorUpdateCount === 0
    ) {
      return;
    }
    const delayMs = resolveQrRetryDelayMs(Math.max(1, consecutiveFailuresRef.current));
    const timerId = window.setTimeout(() => {
      retryTimerRef.current = null;
      void refetchQr();
    }, delayMs);
    retryTimerRef.current = timerId;
    return () => {
      window.clearTimeout(timerId);
      retryTimerRef.current = null;
    };
  }, [effectiveMode, hasError, isPaused, isSessionExpired, qrQuery.errorUpdateCount, refetchQr]);

  useEffect(() => {
    if (
      isPaused ||
      isSessionExpired ||
      !qrEntry ||
      effectiveMode !== 'DYNAMIC' ||
      deadlineMs === null
    ) {
      return;
    }
    const updateRemaining = () => {
      const secondsLeft = Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1_000));
      setCountdownTick({
        deadlineMs,
        seconds: Math.min(totalRotationSeconds, secondsLeft),
      });
    };
    const timerId = window.setInterval(updateRemaining, 1_000);
    return () => {
      window.clearInterval(timerId);
    };
  }, [effectiveMode, deadlineMs, qrEntry, totalRotationSeconds, isPaused, isSessionExpired]);

  const remainingSeconds =
    isPaused || isSessionExpired || !qrEntry
      ? null
      : countdownTick?.deadlineMs === qrEntry.deadlineMs
        ? countdownTick.seconds
        : qrEntry.initialRemainingSeconds;

  return { qr, hasError, remainingSeconds, totalRotationSeconds, retryNow };
}

export interface CounterQrDisplayCardProps {
  point: CounterReceptionPoint;
  tenantName?: string;
  onReceptionPointPaused: () => void;
  onSessionExpired: () => void;
}

export function CounterQrDisplayCard({
  point,
  tenantName,
  onReceptionPointPaused,
  onSessionExpired,
}: CounterQrDisplayCardProps) {
  const { qr, hasError, remainingSeconds, totalRotationSeconds, retryNow } = useCounterReceptionQr(
    point,
    onReceptionPointPaused,
    onSessionExpired
  );
  const effectiveMode = resolveCounterQrMode(point, qr);

  const displayPointName = qr?.pointName ?? point.pointName;
  const displayLocationLabel = qr?.locationLabel ?? point.locationLabel;
  const displayServiceName = qr?.serviceName ?? point.serviceName;
  const countdownProgress =
    remainingSeconds === null
      ? 0
      : resolveQrCountdownProgress(remainingSeconds, totalRotationSeconds);
  const countdownDashOffset = COUNTDOWN_CIRCUMFERENCE * (1 - countdownProgress);
  const isQrExpired = qr !== null && effectiveMode === 'DYNAMIC' && remainingSeconds === 0;

  return (
    <div
      data-testid="qr-stand-display"
      className="flex w-full max-w-2xl flex-col items-center gap-5 rounded-nt-pane border border-nt-rule bg-nt-surface px-6 py-8 text-center shadow-xs"
    >
      {tenantName ? (
        <p className="text-sm font-semibold tracking-[0.18em] text-nt-ink-muted uppercase">
          {tenantName}
        </p>
      ) : null}
      <div className="space-y-1">
        <p className="text-3xl font-bold tracking-tight text-nt-ink sm:text-4xl">
          {displayPointName}
        </p>
        {displayLocationLabel ? (
          <p className="inline-flex items-center gap-1.5 text-lg font-medium text-nt-ink-muted">
            <MapPin className="h-4 w-4 text-nt-brand" aria-hidden="true" />
            {displayLocationLabel}
          </p>
        ) : null}
        {displayServiceName ? (
          <p className="text-sm text-nt-ink-muted">
            Dịch vụ: <span className="font-semibold text-nt-ink">{displayServiceName}</span>
          </p>
        ) : null}
      </div>

      {hasError ? (
        <Alert variant="destructive" data-testid="qr-error-notice" className="w-full">
          <AlertDescription className="space-y-3">
            <p>
              {effectiveMode === 'DYNAMIC'
                ? QR_STAND_DYNAMIC_ERROR_MESSAGE
                : QR_STAND_STATIC_ERROR_MESSAGE}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={retryNow}
              className="border-nt-crimson-ink bg-nt-surface text-xs text-nt-ink hover:bg-nt-well"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Thử lại ngay</span>
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {qr ? (
        <div className="flex flex-col items-center gap-4">
          <div
            data-testid="qr-code-frame"
            data-expired={isQrExpired ? 'true' : 'false'}
            className={cn(
              'relative inline-flex max-w-full rounded-nt-pane border bg-white p-4 shadow-xs transition-opacity motion-reduce:transition-none [&_svg]:h-auto [&_svg]:max-w-full',
              isQrExpired ? 'border-nt-crimson-border opacity-45' : 'border-nt-rule'
            )}
          >
            <QRCodeSVG
              value={qr.checkInUrl}
              size={320}
              level="H"
              includeMargin
              fgColor="var(--nt-ink)"
              bgColor="var(--nt-surface)"
              role="img"
              aria-label={`Mã QR check-in ${displayPointName}`}
            />
          </div>

          {isQrExpired ? (
            <p
              role="status"
              data-testid="qr-expired-notice"
              className="rounded-nt-control border border-nt-crimson-border bg-nt-crimson-wash px-3 py-1.5 text-sm font-semibold text-nt-crimson-ink"
            >
              Mã QR đã hết hạn. Vui lòng chờ mã mới.
            </p>
          ) : null}

          {effectiveMode === 'DYNAMIC' && remainingSeconds !== null ? (
            <div
              data-testid="qr-countdown"
              role="timer"
              aria-label={`Mã QR tự động làm mới sau ${remainingSeconds} giây`}
              className="flex flex-col items-center gap-2"
            >
              <div className="relative h-24 w-24">
                <svg viewBox="0 0 96 96" className="h-24 w-24 -rotate-90" aria-hidden="true">
                  <circle
                    cx="48"
                    cy="48"
                    r={COUNTDOWN_RADIUS}
                    fill="none"
                    stroke="var(--nt-rule)"
                    strokeWidth="6"
                  />
                  <circle
                    cx="48"
                    cy="48"
                    r={COUNTDOWN_RADIUS}
                    fill="none"
                    stroke="var(--nt-brand)"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray={COUNTDOWN_CIRCUMFERENCE}
                    strokeDashoffset={countdownDashOffset}
                    className="transition-[stroke-dashoffset] duration-1000 ease-linear motion-reduce:transition-none"
                  />
                </svg>
                <span className="font-tabular absolute inset-0 flex items-center justify-center text-2xl font-bold text-nt-ink">
                  {remainingSeconds}
                </span>
              </div>
              <p className="text-sm font-semibold text-nt-ink-muted">
                Làm mới sau {remainingSeconds} giây
              </p>
            </div>
          ) : null}
        </div>
      ) : hasError ? null : (
        <FormPaneSkeleton
          fields={2}
          showActions={false}
          surface="bare"
          data-testid="qr-loading"
          label="Đang tải mã QR..."
          className="w-full max-w-sm py-8"
        />
      )}
    </div>
  );
}

export type CounterQrPresentationMode = 'setup' | 'kiosk';

export interface CounterQrStandScreenProps {
  tenantSlug?: string;
  tenantCode: string;
  userId: string;
  tenantName?: string;
  presentationMode?: CounterQrPresentationMode;
}

/**
 * Reception Point QR stand screen:
 * - In `setup` mode (`/<tenantSlug>/counter/qr`), staff select an active
 *   Reception Point synced to `?pointId=`, preview the QR card, and launch the
 *   customer-facing stand route.
 * - In `kiosk` mode (`/<tenantSlug>/counter/qr/stand`), renders only the
 *   customer QR display card (and its error/inactive states) with no staff
 *   header or navigation, plus a 3-second guarded staff exit control.
 */
export function CounterQrStandScreen({
  tenantSlug,
  tenantCode,
  userId,
  tenantName,
  presentationMode = 'setup',
}: CounterQrStandScreenProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const isKioskMode = presentationMode === 'kiosk';
  const effectiveTenantSlug = tenantSlug?.trim() || tenantCode;

  const [urlPointId, setUrlPointId] = useQueryState(
    'pointId',
    parseAsString.withOptions({ history: 'replace', shallow: true })
  );

  const [manualSessionExpired, setManualSessionExpired] = useState(false);
  const [clearedPointsErrorAt, setClearedPointsErrorAt] = useState(0);

  const getRememberedSnapshot = useCallback(
    () => readRememberedReceptionPointId(tenantCode, userId),
    [tenantCode, userId]
  );
  const rememberedPointId = useSyncExternalStore(
    subscribeReceptionStorage,
    getRememberedSnapshot,
    getServerRememberedPointId
  );

  const pointsQuery = useQuery<CounterReceptionPoint[], Error>({
    queryKey: counterQrStandQueryKeys.receptionPoints(tenantCode),
    queryFn: ({ signal }) => fetchCounterReceptionPoints(signal),
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const points = pointsQuery.data ?? EMPTY_POINTS;
  const isLoadingPoints = pointsQuery.isFetching;
  const pointsErrorActive =
    pointsQuery.error !== null && pointsQuery.errorUpdatedAt > clearedPointsErrorAt;
  const points401 = pointsErrorActive && readCounterErrorInfo(pointsQuery.error)?.status === 401;
  const sessionExpired = manualSessionExpired || points401;
  const pointsError = pointsErrorActive && !points401;
  const refetchPoints = pointsQuery.refetch;

  const activePoints = useMemo(() => selectActiveReceptionPoints(points), [points]);
  const selection = useMemo(
    () =>
      resolveCounterQrPointSelection({
        urlPointId,
        rememberedPointId,
        points,
      }),
    [urlPointId, rememberedPointId, points]
  );
  const selectedPoint = selection.point;

  useEffect(() => {
    if (isLoadingPoints || pointsError) {
      return;
    }
    const currentUrlId = urlPointId?.trim() ?? '';
    if (selectedPoint) {
      if (selectedPoint.id !== currentUrlId) {
        void setUrlPointId(selectedPoint.id);
      }
      if (selectedPoint.status === 'ACTIVE' && rememberedPointId !== selectedPoint.id) {
        writeRememberedReceptionPointId(tenantCode, userId, selectedPoint.id);
      }
      return;
    }
    if (currentUrlId && !points.some((point) => point.id === currentUrlId)) {
      void setUrlPointId(null);
    }
  }, [
    isLoadingPoints,
    pointsError,
    points,
    rememberedPointId,
    selectedPoint,
    setUrlPointId,
    tenantCode,
    urlPointId,
    userId,
  ]);

  const handleSelectPoint = (value: string) => {
    const nextId = value.trim() || null;
    writeRememberedReceptionPointId(tenantCode, userId, nextId);
    void setUrlPointId(nextId);
  };

  const handleReloadPoints = useCallback(() => {
    setManualSessionExpired(false);
    setClearedPointsErrorAt(Math.max(Date.now(), pointsQuery.errorUpdatedAt));
    queryClient.removeQueries({ queryKey: counterQrStandQueryKeys.receptionQrPrefix });
    void refetchPoints();
  }, [pointsQuery.errorUpdatedAt, queryClient, refetchPoints]);

  const handleSessionExpired = useCallback(() => {
    setManualSessionExpired(true);
  }, []);

  const canLaunchStand =
    !isLoadingPoints &&
    !pointsError &&
    !sessionExpired &&
    selectedPoint !== null &&
    selectedPoint.status === 'ACTIVE';

  const handleLaunchStand = useCallback(() => {
    if (!selectedPoint || selectedPoint.status !== 'ACTIVE') {
      return;
    }
    requestFullscreenSafely();
    const standHref = `/${encodeURIComponent(effectiveTenantSlug)}/counter/qr/stand?pointId=${encodeURIComponent(selectedPoint.id)}`;
    router.push(standHref);
  }, [effectiveTenantSlug, router, selectedPoint]);

  const handleGuardedExit = useCallback(() => {
    const exitPointId =
      selectedPoint?.id ?? urlPointId?.trim() ?? rememberedPointId?.trim() ?? null;
    const baseHref = `/${encodeURIComponent(effectiveTenantSlug)}/counter/qr`;
    const returnHref = exitPointId
      ? `${baseHref}?pointId=${encodeURIComponent(exitPointId)}`
      : baseHref;
    router.push(returnHref);
  }, [effectiveTenantSlug, rememberedPointId, router, selectedPoint, urlPointId]);

  const trimmedTenantName = tenantName?.trim() ?? '';
  const displayTenantName = isKioskMode ? trimmedTenantName : trimmedTenantName || tenantCode;

  const Container = isKioskMode ? 'main' : 'div';

  return (
    <Container
      data-mode="operational"
      data-presentation={presentationMode}
      data-testid={isKioskMode ? 'counter-qr-kiosk-stand' : 'counter-qr-stand'}
      className={cn(
        'flex w-full flex-col overflow-x-hidden bg-nt-paper text-nt-ink',
        isKioskMode ? 'relative min-h-screen' : 'min-h-0 flex-1'
      )}
    >
      <h1 className="sr-only">Màn hình QR Điểm tiếp đón</h1>

      {!isKioskMode ? (
        <header className="border-b border-nt-rule bg-nt-surface px-4 py-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-nt-ink">Màn hình QR</h2>
              <p className="text-xs text-nt-ink-muted">
                Chọn Điểm tiếp đón đang hoạt động để hiển thị mã QR cho khách hàng quét.
              </p>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <div className="space-y-1">
                <label
                  htmlFor="qr-stand-reception-point"
                  className="block text-xs font-semibold text-nt-ink"
                >
                  Điểm tiếp đón
                </label>
                <Select
                  id="qr-stand-reception-point"
                  aria-label="Điểm tiếp đón"
                  value={selectedPoint?.id ?? ''}
                  onChange={(event) => handleSelectPoint(event.target.value)}
                  disabled={isLoadingPoints || sessionExpired || activePoints.length === 0}
                  className="min-h-10 w-auto min-w-[220px] px-3 py-2"
                >
                  <option value="">Chọn Điểm tiếp đón</option>
                  {selectedPoint?.status === 'INACTIVE' ? (
                    <option value={selectedPoint.id}>{selectedPoint.pointName} (Tạm ngưng)</option>
                  ) : null}
                  {activePoints.map((point) => (
                    <option key={point.id} value={point.id}>
                      {point.pointName}
                      {point.locationLabel ? ` — ${point.locationLabel}` : ''}
                    </option>
                  ))}
                </Select>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleReloadPoints}
                disabled={isLoadingPoints}
                className="border-nt-rule-strong bg-nt-surface text-xs text-nt-ink hover:bg-nt-well"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tải lại Điểm tiếp đón</span>
              </Button>
              <Button
                type="button"
                size="sm"
                data-testid="qr-launch-stand-button"
                onClick={handleLaunchStand}
                disabled={!canLaunchStand}
                className="px-4 text-xs"
              >
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Mở màn hình hiển thị</span>
              </Button>
            </div>
          </div>
        </header>
      ) : null}

      <section
        className={cn(
          'flex flex-1 items-center justify-center p-4 sm:p-6',
          isKioskMode ? 'pb-20 sm:pb-6' : ''
        )}
      >
        {sessionExpired ? (
          <CounterSessionExpiredCard
            tenantCode={tenantCode}
            description="Không thể tự động làm mới phiên đăng nhập cho màn hình QR. Vui lòng đăng nhập lại để tiếp tục hiển thị mã QR."
            onRetry={handleReloadPoints}
          />
        ) : isLoadingPoints ? (
          <FormPaneSkeleton
            fields={2}
            showActions={false}
            data-testid="qr-points-loading"
            label="Đang tải danh sách Điểm tiếp đón..."
            className="w-full max-w-xl"
          />
        ) : pointsError ? (
          <Alert variant="destructive" data-testid="qr-points-error" className="max-w-xl">
            <AlertDescription>{QR_STAND_LOAD_ERROR_MESSAGE}</AlertDescription>
          </Alert>
        ) : selectedPoint?.status === 'INACTIVE' ? (
          <div
            role="status"
            data-testid="qr-inactive-placeholder"
            className="flex w-full max-w-xl flex-col items-center gap-3 rounded-nt-pane border border-nt-crimson-border bg-nt-crimson-wash px-6 py-10 text-center text-nt-crimson-ink"
          >
            <QrCode className="h-10 w-10" strokeWidth={1.5} aria-hidden="true" />
            <p className="text-xl font-bold">{QR_STAND_INACTIVE_TITLE}</p>
            <p className="text-sm leading-relaxed">{QR_STAND_INACTIVE_BODY}</p>
            <p className="text-xs font-semibold">
              {selectedPoint.pointName}
              {selectedPoint.locationLabel ? ` — ${selectedPoint.locationLabel}` : ''}
            </p>
          </div>
        ) : selectedPoint ? (
          <CounterQrDisplayCard
            key={selectedPoint.id}
            point={selectedPoint}
            tenantName={displayTenantName}
            onReceptionPointPaused={handleReloadPoints}
            onSessionExpired={handleSessionExpired}
          />
        ) : activePoints.length === 0 ? (
          <Alert variant="warning" role="status" data-testid="qr-empty-points" className="max-w-xl">
            <AlertDescription>{QR_STAND_EMPTY_MESSAGE}</AlertDescription>
          </Alert>
        ) : (
          <Alert variant="info" role="status" data-testid="qr-point-required" className="max-w-xl">
            <AlertDescription>{QR_STAND_NO_SELECTION_MESSAGE}</AlertDescription>
          </Alert>
        )}
      </section>

      {isKioskMode ? <CounterQrGuardedExit onExit={handleGuardedExit} /> : null}
    </Container>
  );
}
