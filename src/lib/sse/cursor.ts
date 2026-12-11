/** A parsed backend SSE cursor in the canonical `<bootId>.<sequence>` form. */
export interface SseCursor {
  bootId: string;
  sequence: number;
}

const CURSOR_PATTERN = /^([^.]+)\.(\d+)$/;

/**
 * Parses a backend event id. Unparseable ids return `null` so callers can
 * accept the event rather than guessing at its position.
 */
export function parseSseCursor(raw: string | null | undefined): SseCursor | null {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return null;
  }

  const match = CURSOR_PATTERN.exec(trimmed);
  if (!match) {
    return null;
  }

  const sequence = Number(match[2]);
  if (!Number.isSafeInteger(sequence) || sequence < 0) {
    return null;
  }

  return { bootId: match[1], sequence };
}

/**
 * Reports whether an incoming event is an exact or stale repeat. Sequences are
 * only comparable inside one backend boot; a changed boot id starts a new epoch.
 */
export function shouldDropSseEvent(
  current: SseCursor | null,
  incomingRaw: string | null | undefined
): boolean {
  const incoming = parseSseCursor(incomingRaw);
  if (!current || !incoming) {
    return false;
  }

  return incoming.bootId === current.bootId && incoming.sequence <= current.sequence;
}

/** Reports whether an incoming event belongs to a new backend boot epoch. */
export function didBootIdChange(
  current: SseCursor | null,
  incomingRaw: string | null | undefined
): boolean {
  const incoming = parseSseCursor(incomingRaw);
  if (!current || !incoming) {
    return false;
  }

  return incoming.bootId !== current.bootId;
}
