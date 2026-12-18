'use client';

/** Minimum interval between Lobby Display chimes to prevent audio storms (ISS-010 §L5). */
export const LOBBY_CHIME_COALESCE_MS = 1_500;

export type LobbyChimeKind = 'called' | 'recalled';

export interface LobbyChimeEventInput {
  eventName: string;
  isReset: boolean;
  lastEventId: string;
}

interface WebAudioOscillatorLike {
  type: OscillatorType;
  frequency: { setValueAtTime(value: number, startTime: number): void };
  connect(destination: unknown): void;
  start(when?: number): void;
  stop(when?: number): void;
}

interface WebAudioGainLike {
  gain: {
    setValueAtTime(value: number, startTime: number): void;
    exponentialRampToValueAtTime(value: number, endTime: number): void;
  };
  connect(destination: unknown): void;
}

export interface WebAudioContextLike {
  readonly state: string;
  readonly currentTime: number;
  readonly destination: unknown;
  resume(): Promise<void>;
  createOscillator(): WebAudioOscillatorLike;
  createGain(): WebAudioGainLike;
  close?(): Promise<void>;
}

export type AudioContextFactory = () => WebAudioContextLike | null;

export interface LobbyChimeControllerOptions {
  createAudioContext?: AudioContextFactory;
  now?: () => number;
  coalesceMs?: number;
}

function defaultCreateAudioContext(): WebAudioContextLike | null {
  if (typeof window === 'undefined') {
    return null;
  }

  const audioWindow = window as Window & {
    webkitAudioContext?: new () => WebAudioContextLike;
  };
  const Ctor = window.AudioContext ?? audioWindow.webkitAudioContext;
  if (!Ctor) {
    return null;
  }

  try {
    return new Ctor() as unknown as WebAudioContextLike;
  } catch {
    return null;
  }
}

function playToneSequence(
  context: WebAudioContextLike,
  notes: ReadonlyArray<{ frequency: number; startOffset: number; duration: number }>
): void {
  const baseTime = context.currentTime;
  for (const note of notes) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(note.frequency, baseTime + note.startOffset);
    gain.gain.setValueAtTime(0.18, baseTime + note.startOffset);
    gain.gain.exponentialRampToValueAtTime(0.001, baseTime + note.startOffset + note.duration);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(baseTime + note.startOffset);
    oscillator.stop(baseTime + note.startOffset + note.duration);
  }
}

const CALLED_TONES = [
  { frequency: 587.33, startOffset: 0, duration: 0.18 },
  { frequency: 880, startOffset: 0.16, duration: 0.28 },
] as const;

const RECALLED_TONES = [
  { frequency: 659.25, startOffset: 0, duration: 0.14 },
  { frequency: 587.33, startOffset: 0.13, duration: 0.14 },
  { frequency: 880, startOffset: 0.26, duration: 0.3 },
] as const;

/**
 * Manages Lobby Display Web Audio chimes: explicit user-gesture unlock,
 * `lastEventId` deduplication ledger, reset clearing without chiming,
 * 1.5-second coalescing, and distinct tones for new calls vs. recalls.
 */
export class LobbyChimeController {
  private readonly createAudioContext: AudioContextFactory;
  private readonly now: () => number;
  private readonly coalesceMs: number;

  private context: WebAudioContextLike | null = null;
  private unlocked = false;
  private lastChimeAtMs = Number.NEGATIVE_INFINITY;
  private readonly seenEventIds = new Set<string>();

  constructor(options: LobbyChimeControllerOptions = {}) {
    this.createAudioContext = options.createAudioContext ?? defaultCreateAudioContext;
    this.now = options.now ?? (() => Date.now());
    this.coalesceMs = options.coalesceMs ?? LOBBY_CHIME_COALESCE_MS;
  }

  isUnlocked(): boolean {
    return this.unlocked;
  }

  async unlock(): Promise<boolean> {
    if (!this.context) {
      this.context = this.createAudioContext();
    }
    if (!this.context) {
      this.unlocked = false;
      return false;
    }

    try {
      if (this.context.state === 'suspended') {
        await this.context.resume();
      }
      this.unlocked = this.context.state === 'running';
      return this.unlocked;
    } catch {
      this.unlocked = false;
      return false;
    }
  }

  mute(): void {
    this.unlocked = false;
  }

  clearLedger(): void {
    this.seenEventIds.clear();
  }

  /**
   * Evaluates one SSE event and plays the appropriate chime if eligible.
   * Returns the played chime kind, or `null` when suppressed (muted, reset,
   * duplicate event id, non-call event, or coalesced within 1.5 seconds).
   */
  handleStreamEvent(event: LobbyChimeEventInput): LobbyChimeKind | null {
    if (event.isReset) {
      this.clearLedger();
      return null;
    }

    const kind: LobbyChimeKind | null =
      event.eventName === 'TICKET_CALLED'
        ? 'called'
        : event.eventName === 'TICKET_RECALLED'
          ? 'recalled'
          : null;

    if (!kind) {
      return null;
    }

    const eventKey = event.lastEventId.trim();
    if (eventKey) {
      if (this.seenEventIds.has(eventKey)) {
        return null;
      }
      this.seenEventIds.add(eventKey);
      if (this.seenEventIds.size > 500) {
        const oldest = this.seenEventIds.values().next().value;
        if (oldest !== undefined) {
          this.seenEventIds.delete(oldest);
        }
      }
    }

    if (!this.unlocked || !this.context) {
      return null;
    }

    const currentMs = this.now();
    if (currentMs - this.lastChimeAtMs < this.coalesceMs) {
      return null;
    }

    this.lastChimeAtMs = currentMs;
    try {
      playToneSequence(this.context, kind === 'called' ? CALLED_TONES : RECALLED_TONES);
      return kind;
    } catch {
      return null;
    }
  }

  destroy(): void {
    this.unlocked = false;
    this.seenEventIds.clear();
    const ctx = this.context;
    this.context = null;
    void ctx?.close?.();
  }
}
