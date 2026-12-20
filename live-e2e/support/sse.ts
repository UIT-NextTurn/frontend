export interface SseEvent {
  id: string | null;
  event: string | null;
  data: string;
  retry: number | null;
  comments: string[];
  receivedAtMs: number;
}

export interface ReadSseOptions {
  timeoutMs: number;
  shouldStop?: (events: readonly SseEvent[]) => boolean;
}

interface MutableFrame {
  id: string | null;
  event: string | null;
  dataLines: string[];
  retry: number | null;
  comments: string[];
  receivedAtMs: number;
}

function createFrame(receivedAtMs: number): MutableFrame {
  return {
    id: null,
    event: null,
    dataLines: [],
    retry: null,
    comments: [],
    receivedAtMs,
  };
}

function hasFrameContent(frame: MutableFrame): boolean {
  return (
    frame.id !== null ||
    frame.event !== null ||
    frame.dataLines.length > 0 ||
    frame.retry !== null ||
    frame.comments.length > 0
  );
}

function toSseEvent(frame: MutableFrame): SseEvent {
  return {
    id: frame.id,
    event: frame.event,
    data: frame.dataLines.join('\n'),
    retry: frame.retry,
    comments: frame.comments,
    receivedAtMs: frame.receivedAtMs,
  };
}

/** Parses a backend SSE cursor id of the shape `<bootId>.<sequence>`. */
export function parseSseEventId(id: string): { bootId: string; sequence: number } | null {
  const separator = id.lastIndexOf('.');
  if (separator <= 0 || separator === id.length - 1) {
    return null;
  }

  const bootId = id.slice(0, separator);
  const sequenceText = id.slice(separator + 1);
  if (!/^\d+$/.test(sequenceText)) {
    return null;
  }

  const sequence = Number(sequenceText);
  if (!Number.isSafeInteger(sequence)) {
    return null;
  }

  return { bootId, sequence };
}

/**
 * Reads a text/event-stream response into parsed frames until the timeout
 * elapses or `shouldStop` returns true. Comments such as `:heartbeat` are kept
 * on their frame so callers can ignore them or assert timing.
 */
export async function readSseEvents(
  response: Response,
  options: ReadSseOptions
): Promise<SseEvent[]> {
  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('SSE response has no readable body.');
  }

  const decoder = new TextDecoder();
  const events: SseEvent[] = [];
  const deadline = Date.now() + options.timeoutMs;
  let buffer = '';
  let frame = createFrame(Date.now());
  let stopped = false;

  const flushFrame = (): void => {
    if (!hasFrameContent(frame)) {
      frame = createFrame(Date.now());
      return;
    }
    events.push(toSseEvent(frame));
    frame = createFrame(Date.now());
  };

  const processLine = (rawLine: string): void => {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line === '') {
      flushFrame();
      return;
    }

    if (line.startsWith(':')) {
      frame.comments.push(line.slice(1).trim());
      return;
    }

    const separatorIndex = line.indexOf(':');
    const field = separatorIndex === -1 ? line : line.slice(0, separatorIndex);
    const rawValue = separatorIndex === -1 ? '' : line.slice(separatorIndex + 1);
    const value = rawValue.startsWith(' ') ? rawValue.slice(1) : rawValue;

    if (field === 'id') {
      frame.id = value;
    } else if (field === 'event') {
      frame.event = value;
    } else if (field === 'data') {
      frame.dataLines.push(value);
    } else if (field === 'retry') {
      const parsed = Number(value);
      if (Number.isInteger(parsed) && parsed >= 0) {
        frame.retry = parsed;
      }
    }
  };

  try {
    while (!stopped) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        break;
      }

      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeoutPromise = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), remaining);
      });
      const readPromise: Promise<ReadableStreamReadResult<Uint8Array> | null> = reader
        .read()
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === 'AbortError') {
            return null;
          }
          if (error instanceof Error && error.name === 'AbortError') {
            return null;
          }
          const detail = error instanceof Error ? error.message : String(error);
          throw new Error(
            `SSE stream read failed after ${events.length} event(s) (buffer=${buffer.length} chars): ${detail}`,
            { cause: error }
          );
        });

      let result: ReadableStreamReadResult<Uint8Array> | null;
      try {
        result = await Promise.race([readPromise, timeoutPromise]);
      } finally {
        if (timer !== undefined) {
          clearTimeout(timer);
        }
      }

      if (result === null) {
        break;
      }
      if (result.done) {
        buffer += decoder.decode();
        break;
      }

      buffer += decoder.decode(result.value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        processLine(line);
        if (options.shouldStop?.(events)) {
          stopped = true;
          break;
        }
      }
    }

    if (buffer.length > 0) {
      processLine(buffer);
    }
    flushFrame();
  } finally {
    await reader.cancel().catch(() => undefined);
  }

  return events;
}
