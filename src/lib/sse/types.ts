/** Internal connection states shared by every SSE surface. */
export type SseConnectionState = 'live' | 'reconnecting' | 'lost' | 'terminal';

/** The only two labels the connection badge may render. */
export type SseStatusLabel = 'syncing' | 'disconnected';

export interface SseConnectionSnapshot {
  state: SseConnectionState;
  label: SseStatusLabel;
}

/** The initial snapshot before the first `onopen`: connecting with a synced badge. */
export const INITIAL_SSE_CONNECTION_SNAPSHOT: SseConnectionSnapshot = {
  state: 'reconnecting',
  label: 'syncing',
};

/** The settled lost snapshot shared by every manual-recovery surface. */
export const LOST_SSE_CONNECTION_SNAPSHOT: SseConnectionSnapshot = {
  state: 'lost',
  label: 'disconnected',
};
