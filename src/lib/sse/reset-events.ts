/**
 * The seven reset signals that replace a channel cache wholesale. Snapshot
 * frames are named `INITIAL_DISPLAY` or `INITIAL_SNAPSHOT` and carry the
 * concrete reason, while the remaining names may also arrive as the event name.
 */
export const SSE_RESET_EVENT_TYPES = [
  'INITIAL_DISPLAY',
  'INITIAL_SNAPSHOT',
  'COLD_START',
  'REPLAY_GAP',
  'SERVER_RESTART',
  'CHANNEL_EVICTED',
  'WORK_DATE_ROLLOVER',
] as const;

export type SseResetEventType = (typeof SSE_RESET_EVENT_TYPES)[number];

const RESET_EVENT_TYPE_SET: ReadonlySet<string> = new Set(SSE_RESET_EVENT_TYPES);

/** Narrows an arbitrary value to one of the seven reset event types. */
export function isSseResetEventType(value: unknown): value is SseResetEventType {
  return typeof value === 'string' && RESET_EVENT_TYPE_SET.has(value);
}

/**
 * Resolves whether a frame is a wholesale reset. The payload `reason` is the
 * most specific signal, followed by `eventType`, then the SSE event name.
 */
export function resolveSseResetReason(
  eventName: string,
  payload: unknown
): SseResetEventType | null {
  if (typeof payload === 'object' && payload !== null) {
    const record = payload as Record<string, unknown>;
    if (isSseResetEventType(record.reason)) {
      return record.reason;
    }
    if (isSseResetEventType(record.eventType)) {
      return record.eventType;
    }
  }

  if (isSseResetEventType(eventName)) {
    return eventName;
  }

  return null;
}
