'use client';

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

export type LiveAnnouncerPoliteness = 'polite' | 'assertive';

export interface LiveAnnouncerContextValue {
  /** Announce a status message through the persistent root live region. */
  announce: (message: string, politeness?: LiveAnnouncerPoliteness) => void;
  /** Clear the currently rendered announcement text. */
  clear: (politeness?: LiveAnnouncerPoliteness) => void;
}

export interface LiveAnnouncerProviderProps {
  children: ReactNode;
  /** Minimum delay in milliseconds between queued polite announcements. */
  politeQueueDelayMs?: number;
}

const DEFAULT_POLITE_QUEUE_DELAY_MS = 250;
const ZERO_WIDTH_SPACE = '\u200B';

const NOOP_LIVE_ANNOUNCER: LiveAnnouncerContextValue = {
  announce: () => {},
  clear: () => {},
};

const LiveAnnouncerContext = createContext<LiveAnnouncerContextValue>(NOOP_LIVE_ANNOUNCER);

/**
 * Mounts persistent off-screen polite (`role="status"`) and assertive (`role="alert"`)
 * live regions once at the application root. Queues simultaneous polite messages so
 * earlier announcements are not cut off, and alternates an invisible zero-width suffix
 * on repeated identical messages so Safari + VoiceOver re-announces them reliably.
 */
export function LiveAnnouncerProvider({
  children,
  politeQueueDelayMs = DEFAULT_POLITE_QUEUE_DELAY_MS,
}: LiveAnnouncerProviderProps) {
  const [politeText, setPoliteText] = useState('');
  const [assertiveText, setAssertiveText] = useState('');

  const politeQueueRef = useRef<string[]>([]);
  const politeTimerRef = useRef<number | null>(null);
  const lastPoliteRawRef = useRef<string>('');
  const lastPoliteSuffixToggleRef = useRef<boolean>(false);
  const lastAssertiveRawRef = useRef<string>('');
  const lastAssertiveSuffixToggleRef = useRef<boolean>(false);

  const formatWithRepeatGuard = useCallback(
    (
      rawMessage: string,
      lastRawRef: { current: string },
      toggleRef: { current: boolean }
    ): string => {
      if (lastRawRef.current === rawMessage) {
        toggleRef.current = !toggleRef.current;
      } else {
        lastRawRef.current = rawMessage;
        toggleRef.current = false;
      }
      return toggleRef.current ? `${rawMessage}${ZERO_WIDTH_SPACE}` : rawMessage;
    },
    []
  );

  const schedulePoliteDrain = useCallback(
    function drain() {
      if (politeTimerRef.current !== null) {
        return;
      }
      politeTimerRef.current = window.setTimeout(() => {
        politeTimerRef.current = null;
        const nextMessage = politeQueueRef.current.shift();
        if (nextMessage !== undefined) {
          setPoliteText(
            formatWithRepeatGuard(nextMessage, lastPoliteRawRef, lastPoliteSuffixToggleRef)
          );
          if (politeQueueRef.current.length > 0) {
            drain();
          }
        }
      }, politeQueueDelayMs);
    },
    [formatWithRepeatGuard, politeQueueDelayMs]
  );

  useEffect(() => {
    return () => {
      if (politeTimerRef.current !== null) {
        window.clearTimeout(politeTimerRef.current);
        politeTimerRef.current = null;
      }
      politeQueueRef.current = [];
    };
  }, []);

  const announce = useCallback(
    (message: string, politeness: LiveAnnouncerPoliteness = 'polite') => {
      const normalized = message.trim();
      if (!normalized) {
        return;
      }

      if (politeness === 'assertive') {
        setAssertiveText(
          formatWithRepeatGuard(normalized, lastAssertiveRawRef, lastAssertiveSuffixToggleRef)
        );
        return;
      }

      if (politeTimerRef.current === null && politeQueueRef.current.length === 0) {
        setPoliteText(
          formatWithRepeatGuard(normalized, lastPoliteRawRef, lastPoliteSuffixToggleRef)
        );
        schedulePoliteDrain();
        return;
      }

      politeQueueRef.current.push(normalized);
      schedulePoliteDrain();
    },
    [formatWithRepeatGuard, schedulePoliteDrain]
  );

  const clear = useCallback((politeness?: LiveAnnouncerPoliteness) => {
    if (!politeness || politeness === 'polite') {
      if (politeTimerRef.current !== null) {
        window.clearTimeout(politeTimerRef.current);
        politeTimerRef.current = null;
      }
      politeQueueRef.current = [];
      lastPoliteRawRef.current = '';
      lastPoliteSuffixToggleRef.current = false;
      setPoliteText('');
    }
    if (!politeness || politeness === 'assertive') {
      lastAssertiveRawRef.current = '';
      lastAssertiveSuffixToggleRef.current = false;
      setAssertiveText('');
    }
  }, []);

  const contextValue = useMemo<LiveAnnouncerContextValue>(
    () => ({ announce, clear }),
    [announce, clear]
  );

  return (
    <LiveAnnouncerContext.Provider value={contextValue}>
      {children}
      <div
        data-live-announcer="polite"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {politeText}
      </div>
      <div
        data-live-announcer="assertive"
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        className="sr-only"
      >
        {assertiveText}
      </div>
    </LiveAnnouncerContext.Provider>
  );
}

/**
 * Returns the persistent root live-announcer handle. Falls back to a no-op
 * when rendered outside `LiveAnnouncerProvider` (e.g. in isolated unit tests).
 */
export function useLiveAnnouncer(): LiveAnnouncerContextValue {
  return useContext(LiveAnnouncerContext);
}
