import { parseBackendTimestamp } from '@/lib/bff/timestamp';

import type { CounterBoardTicket, CounterService, CounterTicket } from './counter-snapshot.schema';

export const NO_SHOW_GATE_DURATION_MS = 180_000;
export const NO_SHOW_GATE_RECALL_COUNT = 3;
export const NO_SHOW_LOCKED_MESSAGE = 'Chưa đủ điều kiện vắng mặt';
export const OVERTIME_STATUS_LABEL = 'Quá thời lượng chuẩn';
export const AUTO_COMPLETE_IMMINENT_LABEL = 'Sắp tự động hoàn thành';
export const AUTO_COMPLETE_NOTE = 'tối đa 60 giây';
export const MULTI_SERVING_COMPLETE_MESSAGE = 'Chọn một thẻ đang phục vụ để hoàn thành';

export type ServingTimerTone = 'normal' | 'overtime' | 'auto_complete_imminent';
export type CallingRecommendedAction = 'recall' | 'no-show';

export interface NoShowGateEvaluation {
  unlocked: boolean;
  recallCount: number;
  requiredRecallCount: number;
  remainingRecalls: number;
  elapsedMs: number | null;
  elapsedLabel: string;
  remainingWaitMs: number | null;
  remainingWaitLabel: string | null;
  statusBadgeLabel: string;
  guidanceText: string;
  lockedMessage: string;
  recommendedAction: CallingRecommendedAction;
}

export interface ServingTimerEvaluation {
  elapsedMs: number | null;
  elapsedLabel: string;
  tone: ServingTimerTone;
  statusLabel: string | null;
  autoCompleteNote: string | null;
}

export interface EvaluateServingTimerInput {
  servedAt: string | null | undefined;
  serviceStandardDuration: number | null | undefined;
  serverNowMs: number;
  autoCompletionEnabled: boolean;
}

/**
 * Parses a backend timestamp using the TRK-01 UTC parser. Accepts all three
 * offset-naive wire shapes plus `Z` and returns epoch milliseconds.
 */
export function parseCounterTimestampMs(value: string | null | undefined): number | null {
  if (!value) {
    return null;
  }
  const parsed = parseBackendTimestamp(value.trim());
  return parsed ? parsed.getTime() : null;
}

function formatRemainingWaitMmSs(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1_000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Evaluates the server-clock no-show gate with full progress metadata,
 * dynamic Vietnamese copy, and the recommended next action (`recall` while
 * locked, `no-show` once 3 recalls or 3 server-clock minutes have elapsed).
 */
export function evaluateNoShowGate(
  ticket: Pick<CounterBoardTicket, 'recallCount' | 'calledAt'>,
  serverNowMs: number
): NoShowGateEvaluation {
  const recallCount = Math.max(0, ticket.recallCount ?? 0);
  const requiredRecallCount = NO_SHOW_GATE_RECALL_COUNT;
  const remainingRecalls = Math.max(0, requiredRecallCount - recallCount);
  const calledAtMs = parseCounterTimestampMs(ticket.calledAt);
  const hasValidServerNow = Number.isFinite(serverNowMs);
  const elapsedMs =
    calledAtMs !== null && hasValidServerNow ? Math.max(0, serverNowMs - calledAtMs) : null;
  const elapsedLabel = elapsedMs === null ? '--:--' : formatElapsedMmSs(elapsedMs);

  const unlocked =
    recallCount >= requiredRecallCount ||
    (elapsedMs !== null && elapsedMs >= NO_SHOW_GATE_DURATION_MS);

  const remainingWaitMs = unlocked
    ? 0
    : elapsedMs !== null
      ? Math.max(0, NO_SHOW_GATE_DURATION_MS - elapsedMs)
      : null;
  const remainingWaitLabel =
    remainingWaitMs === null ? null : formatRemainingWaitMmSs(remainingWaitMs);

  const statusBadgeLabel = unlocked
    ? `Mở khóa vắng mặt · ${recallCount}/${requiredRecallCount} · ${elapsedLabel}`
    : `Chờ mở vắng mặt · ${recallCount}/${requiredRecallCount} · ${elapsedLabel}`;

  const waitRequirement =
    remainingWaitLabel !== null ? `chờ ${remainingWaitLabel}` : 'chờ đủ 03:00';

  const guidanceText = unlocked
    ? 'Đã đủ điều kiện mở khóa Vắng mặt nếu khách chưa có mặt.'
    : `Gọi lại thêm ${remainingRecalls} lần hoặc ${waitRequirement} để mở khóa Vắng mặt`;

  const lockedMessage = unlocked
    ? ''
    : `${NO_SHOW_LOCKED_MESSAGE}. Gọi lại thêm ${remainingRecalls} lần hoặc ${waitRequirement} để mở khóa.`;

  return {
    unlocked,
    recallCount,
    requiredRecallCount,
    remainingRecalls,
    elapsedMs,
    elapsedLabel,
    remainingWaitMs,
    remainingWaitLabel,
    statusBadgeLabel,
    guidanceText,
    lockedMessage,
    recommendedAction: unlocked ? 'no-show' : 'recall',
  };
}

/**
 * Evaluates the server-clock no-show gate: unlocked after three recalls or
 * three server-clock minutes since `calledAt`. `recall` never resets `calledAt`.
 */
export function isNoShowUnlocked(
  ticket: Pick<CounterBoardTicket, 'recallCount' | 'calledAt'>,
  serverNowMs: number
): boolean {
  return evaluateNoShowGate(ticket, serverNowMs).unlocked;
}

/**
 * Formats a positive elapsed duration as zero-padded `mm:ss`.
 */
export function formatElapsedMmSs(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1_000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function resolveStandardDurationMs(duration: number | null | undefined): number | null {
  if (!duration || duration <= 0) {
    return null;
  }
  return duration * 60_000;
}

/**
 * Evaluates a SERVING ticket's live elapsed timer against the Service standard
 * duration: amber at 100%, crimson with the imminent auto-completion warning at
 * 150% while Tenant auto-completion is enabled.
 */
export function evaluateServingTimer(input: EvaluateServingTimerInput): ServingTimerEvaluation {
  const servedAtMs = parseCounterTimestampMs(input.servedAt);
  const elapsedMs = servedAtMs === null ? null : Math.max(0, input.serverNowMs - servedAtMs);
  const elapsedLabel = elapsedMs === null ? '--:--' : formatElapsedMmSs(elapsedMs);
  const standardMs = resolveStandardDurationMs(input.serviceStandardDuration);

  if (elapsedMs === null || standardMs === null) {
    return {
      elapsedMs,
      elapsedLabel,
      tone: 'normal',
      statusLabel: null,
      autoCompleteNote: null,
    };
  }

  if (input.autoCompletionEnabled && elapsedMs >= 1.5 * standardMs) {
    return {
      elapsedMs,
      elapsedLabel,
      tone: 'auto_complete_imminent',
      statusLabel: AUTO_COMPLETE_IMMINENT_LABEL,
      autoCompleteNote: AUTO_COMPLETE_NOTE,
    };
  }

  if (elapsedMs >= standardMs) {
    return {
      elapsedMs,
      elapsedLabel,
      tone: 'overtime',
      statusLabel: OVERTIME_STATUS_LABEL,
      autoCompleteNote: null,
    };
  }

  return {
    elapsedMs,
    elapsedLabel,
    tone: 'normal',
    statusLabel: null,
    autoCompleteNote: null,
  };
}

/**
 * Resolves `serviceStandardDuration` for a board ticket from its full ticket
 * record when available, otherwise from the cached Service catalog.
 */
export function resolveTicketStandardDuration(
  ticket: Pick<CounterBoardTicket, 'id' | 'serviceId'>,
  tickets: CounterTicket[] | ReadonlyMap<string, CounterTicket>,
  services: CounterService[] | ReadonlyMap<string, CounterService>
): number | null {
  const fullTicket = Array.isArray(tickets)
    ? tickets.find((candidate) => candidate.id === ticket.id)
    : tickets.get(ticket.id);
  const ticketDuration = fullTicket?.serviceStandardDuration ?? null;
  if (ticketDuration !== null && ticketDuration > 0) {
    return ticketDuration;
  }

  const service = !ticket.serviceId
    ? undefined
    : Array.isArray(services)
      ? services.find((candidate) => candidate.id === ticket.serviceId)
      : services.get(ticket.serviceId);
  const serviceDuration = service?.standardDuration ?? null;
  return serviceDuration !== null && serviceDuration > 0 ? serviceDuration : null;
}
