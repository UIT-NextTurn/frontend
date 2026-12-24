export type TurnAlertEvent = 'approaching' | 'calling';

export type TurnAlertPermissionState = 'unsupported' | 'default' | 'granted' | 'denied';

export type TurnAlertPreference = 'enabled' | 'disabled' | 'unset';

export const TURN_ALERT_PREFERENCE_STORAGE_KEY = 'nt.turn-alerts.v1';

export interface TurnAlertPayload {
  ticketCode: string;
  event: TurnAlertEvent;
  counterLabel?: string | null;
}

export interface TurnAlertNotifier {
  getPermission(): TurnAlertPermissionState;
  getPreference(): TurnAlertPreference;
  setPreference(preference: 'enabled' | 'disabled'): void;
  requestPermission(): Promise<TurnAlertPermissionState>;
  notify(payload: TurnAlertPayload): boolean;
  subscribe(listener: () => void): () => void;
}

function readBrowserNotification(): typeof Notification | null {
  if (typeof window === 'undefined') {
    return null;
  }

  const notificationApi: unknown = window.Notification;
  if (typeof notificationApi !== 'function') {
    return null;
  }

  return window.Notification;
}

function toPermissionState(value: unknown): TurnAlertPermissionState {
  if (value === 'granted' || value === 'denied' || value === 'default') {
    return value;
  }

  return 'default';
}

function readPermission(): TurnAlertPermissionState {
  const notificationApi = readBrowserNotification();
  if (!notificationApi) {
    return 'unsupported';
  }

  try {
    return toPermissionState(notificationApi.permission);
  } catch {
    return 'unsupported';
  }
}

function readPreference(): TurnAlertPreference {
  if (typeof window === 'undefined') {
    return 'unset';
  }

  try {
    const raw = window.localStorage.getItem(TURN_ALERT_PREFERENCE_STORAGE_KEY);
    if (raw === 'enabled' || raw === 'disabled') {
      return raw;
    }
    return 'unset';
  } catch {
    return 'unset';
  }
}

function writePreference(preference: 'enabled' | 'disabled'): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    window.localStorage.setItem(TURN_ALERT_PREFERENCE_STORAGE_KEY, preference);
  } catch {
    // Storage may be unavailable in private browsing; ignore and keep in-memory state.
  }
}

function buildAlertTitle(event: TurnAlertEvent): string {
  return event === 'approaching' ? 'Sắp đến lượt của bạn' : 'Đến lượt bạn';
}

function buildAlertBody({ ticketCode, event, counterLabel }: TurnAlertPayload): string {
  if (event === 'approaching') {
    return `Phiếu ${ticketCode} sắp đến lượt. Vui lòng có mặt gần khu vực quầy phục vụ.`;
  }

  const destination = counterLabel?.trim() ?? '';
  return destination.length > 0
    ? `Phiếu ${ticketCode} được gọi tới ${destination}.`
    : `Phiếu ${ticketCode} đang được gọi tới quầy phục vụ.`;
}

/**
 * Creates a browser `Notification` adapter for the active Queue Ticket view.
 * Only notifies after an explicit permission grant, and deduplicates each
 * ticket code and transition event so SSE reconnects never fire twice.
 */
export function createTurnAlertNotifier(): TurnAlertNotifier {
  const notifiedKeys = new Set<string>();
  const listeners = new Set<() => void>();
  let fallbackPreference: TurnAlertPreference | null = null;

  function notifyListeners(): void {
    for (const listener of [...listeners]) {
      listener();
    }
  }

  return {
    getPermission() {
      return readPermission();
    },

    getPreference() {
      const stored = readPreference();
      if (stored !== 'unset') {
        return stored;
      }
      return fallbackPreference ?? 'unset';
    },

    setPreference(preference) {
      fallbackPreference = preference;
      writePreference(preference);
      notifyListeners();
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    async requestPermission() {
      const notificationApi = readBrowserNotification();
      if (!notificationApi) {
        return 'unsupported';
      }

      try {
        const result: unknown = await notificationApi.requestPermission();
        notifyListeners();
        if (result === 'granted' || result === 'denied' || result === 'default') {
          return result;
        }

        return readPermission();
      } catch {
        notifyListeners();
        return readPermission();
      }
    },

    notify(payload) {
      const permission = readPermission();
      if (permission !== 'granted') {
        return false;
      }

      const key = `${payload.ticketCode}\u0000${payload.event}`;
      if (notifiedKeys.has(key)) {
        return false;
      }

      const notificationApi = readBrowserNotification();
      if (!notificationApi) {
        return false;
      }

      try {
        new notificationApi(buildAlertTitle(payload.event), {
          body: buildAlertBody(payload),
          tag: key,
        });
      } catch {
        return false;
      }

      notifiedKeys.add(key);
      return true;
    },
  };
}
