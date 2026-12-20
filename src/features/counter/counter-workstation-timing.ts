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

/**
 * Evaluates the server-clock no-show gate: unlocked after three recalls or
 * three server-clock minutes since `calledAt`. `recall` never resets `calledAt`.
 */
export function isNoShowUnlocked(
  ticket: Pick<CounterBoardTicket, 'recallCount' | 'calledAt'>,
  serverNowMs: number
): boolean {
  if ((ticket.recallCount ?? 0) >= NO_SHOW_GATE_RECALL_COUNT) {
    return true;
  }
  const calledAtMs = parseCounterTimestampMs(ticket.calledAt);
  if (calledAtMs === null) {
    return false;
  }
  return serverNowMs - calledAtMs >= NO_SHOW_GATE_DURATION_MS;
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
  tickets: CounterTicket[],
  services: CounterService[]
): number | null {
  const fullTicket = tickets.find((candidate) => candidate.id === ticket.id);
  const ticketDuration = fullTicket?.serviceStandardDuration ?? null;
  if (ticketDuration !== null && ticketDuration > 0) {
    return ticketDuration;
  }

  const service = services.find((candidate) => candidate.id === ticket.serviceId);
  const serviceDuration = service?.standardDuration ?? null;
  return serviceDuration !== null && serviceDuration > 0 ? serviceDuration : null;
}
