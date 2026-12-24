import { parseBackendTimestamp } from '@/lib/bff/timestamp';

import type { CounterReceptionPoint, CounterReceptionQr } from './counter-intake.schema';

export const DEFAULT_QR_ROTATION_SECONDS = 60;
export const QR_REFRESH_LEAD_SECONDS = 2;
export const QR_RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 15_000] as const;

export const QR_STAND_DYNAMIC_ERROR_MESSAGE = 'Không thể làm mới mã QR. Nền tảng đang tự thử lại.';
export const QR_STAND_STATIC_ERROR_MESSAGE = 'Không thể tải mã QR. Vui lòng thử lại.';
export const QR_STAND_LOAD_ERROR_MESSAGE =
  'Không thể tải danh sách Điểm tiếp đón. Vui lòng thử lại.';
export const QR_STAND_INACTIVE_TITLE = 'Điểm tiếp đón đang tạm ngưng';
export const QR_STAND_INACTIVE_BODY =
  'Chọn một Điểm tiếp đón đang hoạt động khác hoặc mở lại Điểm tiếp đón này để hiển thị mã QR.';
export const QR_STAND_NO_SELECTION_MESSAGE =
  'Chọn Điểm tiếp đón đang hoạt động để hiển thị mã QR cho khách hàng quét.';
export const QR_STAND_EMPTY_MESSAGE =
  'Chưa có Điểm tiếp đón đang hoạt động. Vui lòng liên hệ Quản trị viên cơ sở.';

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(Math.max(value, minimum), maximum);
}

/**
 * Resolves the rotation window in seconds, defaulting to 60 seconds when the
 * backend omits or invalidates `rotationSeconds`.
 */
export function resolveQrRotationSeconds(
  qr: Pick<CounterReceptionQr, 'rotationSeconds'> | null | undefined
): number {
  const rotationSeconds = qr?.rotationSeconds;
  if (
    typeof rotationSeconds === 'number' &&
    Number.isFinite(rotationSeconds) &&
    rotationSeconds > 0
  ) {
    return Math.floor(rotationSeconds);
  }
  return DEFAULT_QR_ROTATION_SECONDS;
}

/**
 * Resolves the remaining dynamic QR lifetime from `remainingSeconds`, falling
 * back to `expiresAt` parsed as a TRK-01 UTC timestamp and finally to the full
 * rotation window.
 */
export function resolveQrRemainingSeconds(
  qr: Pick<CounterReceptionQr, 'remainingSeconds' | 'expiresAt' | 'rotationSeconds'>,
  nowMs: number
): number {
  const totalSeconds = resolveQrRotationSeconds(qr);

  if (typeof qr.remainingSeconds === 'number' && Number.isFinite(qr.remainingSeconds)) {
    return clamp(Math.floor(qr.remainingSeconds), 0, totalSeconds);
  }

  const trimmedExpiresAt = qr.expiresAt?.trim() ?? '';
  if (trimmedExpiresAt) {
    const expiresAt = parseBackendTimestamp(trimmedExpiresAt);
    if (expiresAt) {
      const secondsUntilExpiry = Math.ceil((expiresAt.getTime() - nowMs) / 1_000);
      return clamp(secondsUntilExpiry, 0, totalSeconds);
    }
  }

  return totalSeconds;
}

/**
 * Schedules the proactive refresh right before expiry so Customers never scan a
 * stale dynamic QR bucket.
 */
export function resolveQrRefreshDelayMs(remainingSeconds: number): number {
  const leadSeconds = Math.max(0, remainingSeconds - QR_REFRESH_LEAD_SECONDS);
  return Math.max(1_000, Math.round(leadSeconds * 1_000));
}

/**
 * Resolves the retry delay after a failed QR fetch using capped exponential
 * backoff starting at one second.
 */
export function resolveQrRetryDelayMs(failureCount: number): number {
  const index = Math.min(Math.max(0, Math.floor(failureCount) - 1), QR_RETRY_DELAYS_MS.length - 1);
  return QR_RETRY_DELAYS_MS[index];
}

/**
 * Computes the countdown ring fill ratio in the inclusive range 0..1.
 */
export function resolveQrCountdownProgress(remainingSeconds: number, totalSeconds: number): number {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return 0;
  }
  if (!Number.isFinite(remainingSeconds)) {
    return 0;
  }
  return clamp(remainingSeconds, 0, totalSeconds) / totalSeconds;
}

export interface CounterQrPointSelection {
  point: CounterReceptionPoint | null;
  source: 'url' | 'remembered' | 'none';
}

/**
 * Resolves the active QR stand Reception Point from the URL `pointId`, falling
 * back to the remembered device selection. INACTIVE points are still resolved
 * so the stand can render its inactive placeholder without calling `/qr`.
 */
export function resolveCounterQrPointSelection(input: {
  urlPointId: string | null | undefined;
  rememberedPointId: string | null | undefined;
  points: CounterReceptionPoint[];
}): CounterQrPointSelection {
  const urlPointId = input.urlPointId?.trim() ?? '';
  if (urlPointId) {
    const fromUrl = input.points.find((point) => point.id === urlPointId);
    if (fromUrl) {
      return { point: fromUrl, source: 'url' };
    }
  }

  const rememberedPointId = input.rememberedPointId?.trim() ?? '';
  if (rememberedPointId) {
    const remembered = input.points.find((point) => point.id === rememberedPointId);
    if (remembered) {
      return { point: remembered, source: 'remembered' };
    }
  }

  return { point: null, source: 'none' };
}

/**
 * Resolves the effective QR display mode from the fetched QR payload, falling
 * back to the selected Reception Point before the payload arrives.
 */
export function resolveCounterQrMode(
  point: CounterReceptionPoint | null,
  qr: CounterReceptionQr | null
): 'DYNAMIC' | 'STATIC' | null {
  return qr?.qrMode ?? point?.qrMode ?? null;
}
