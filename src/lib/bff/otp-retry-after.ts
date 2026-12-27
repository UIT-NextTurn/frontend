import { CUSTOMER_OTP_DEFAULT_COOLDOWN_SECONDS } from '@/features/customer-auth/customer-otp.schema';
import { backendErrorEnvelopeSchema, parseRetryAfterSeconds } from '@/lib/bff/envelope';

export const CUSTOMER_OTP_DAILY_LIMIT_LOCKOUT_SECONDS = 86_400;

export interface ResolveCustomerOtpRetryAfterInput {
  upstreamStatus: number;
  payload: unknown;
  retryAfterHeader?: string | null;
}

export function parsePositiveSecondsValue(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.ceil(value);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) {
      const parsed = Number(trimmed);
      return parsed > 0 ? parsed : null;
    }
  }
  return null;
}

export function extractStructuredRetrySeconds(payload: unknown): number | null {
  if (!payload || typeof payload !== 'object') {
    return null;
  }
  const record = payload as Record<string, unknown>;
  const directCandidate =
    parsePositiveSecondsValue(record.retryAfterSeconds) ??
    parsePositiveSecondsValue(record.cooldownSeconds);
  if (directCandidate !== null) {
    return directCandidate;
  }

  if (record.data && typeof record.data === 'object') {
    const dataRecord = record.data as Record<string, unknown>;
    return (
      parsePositiveSecondsValue(dataRecord.retryAfterSeconds) ??
      parsePositiveSecondsValue(dataRecord.cooldownSeconds)
    );
  }

  return null;
}

export function extractRetrySecondsFromCooldownMessage(payload: unknown): string | null {
  const structuredSeconds = extractStructuredRetrySeconds(payload);
  if (structuredSeconds !== null) {
    return String(structuredSeconds);
  }

  const envelope = backendErrorEnvelopeSchema.safeParse(payload);
  if (!envelope.success || !envelope.data.message) {
    return null;
  }

  const match = envelope.data.message.match(
    /(\d+)\s*(?:seconds?|secs?|giây)(?![a-zA-Z0-9_\u00C0-\u024F])/i
  );
  if (!match?.[1]) {
    return null;
  }

  const parsed = Number(match[1]);
  return parsed > 0 ? String(parsed) : null;
}

/**
 * Resolves the effective Retry-After header value for Customer OTP send error responses.
 * Always evaluates AUTH_018 lockout and AUTH_017 cooldown durations even when the backend
 * attaches a default positive Retry-After header (such as Retry-After: 5) on HTTP 429.
 */
export function resolveCustomerOtpRetryAfterHeader({
  upstreamStatus,
  payload,
  retryAfterHeader,
}: ResolveCustomerOtpRetryAfterInput): string | null {
  const envelope = backendErrorEnvelopeSchema.safeParse(payload);
  const errorCode = envelope.success ? envelope.data.errorCode : undefined;
  const parsedHeaderSeconds = parseRetryAfterSeconds(retryAfterHeader);
  const positiveHeaderSeconds =
    parsedHeaderSeconds !== undefined && parsedHeaderSeconds > 0 ? parsedHeaderSeconds : null;

  if (errorCode === 'AUTH_018') {
    return String(Math.max(positiveHeaderSeconds ?? 0, CUSTOMER_OTP_DAILY_LIMIT_LOCKOUT_SECONDS));
  }

  if (errorCode === 'AUTH_017') {
    const parsedPayloadSeconds = parsePositiveSecondsValue(
      extractRetrySecondsFromCooldownMessage(payload)
    );
    if (positiveHeaderSeconds !== null || parsedPayloadSeconds !== null) {
      return String(Math.max(positiveHeaderSeconds ?? 0, parsedPayloadSeconds ?? 0));
    }
    return String(CUSTOMER_OTP_DEFAULT_COOLDOWN_SECONDS);
  }

  if (upstreamStatus === 429) {
    if (positiveHeaderSeconds !== null) {
      return String(positiveHeaderSeconds);
    }
    return (
      extractRetrySecondsFromCooldownMessage(payload) ??
      String(CUSTOMER_OTP_DEFAULT_COOLDOWN_SECONDS)
    );
  }

  return retryAfterHeader ?? null;
}
