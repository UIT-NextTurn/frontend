import { createTurnAlertNotifier } from './turn-alert-notifier';

interface RecordedNotification {
  title: string;
  options: NotificationOptions | undefined;
}

const originalNotificationDescriptor = Object.getOwnPropertyDescriptor(window, 'Notification');

function restoreNotification(): void {
  if (originalNotificationDescriptor) {
    Object.defineProperty(window, 'Notification', originalNotificationDescriptor);
    return;
  }

  Object.defineProperty(window, 'Notification', {
    value: undefined,
    configurable: true,
    writable: true,
  });
}

function installMockNotification(initialPermission: NotificationPermission) {
  const instances: RecordedNotification[] = [];

  class MockNotification {
    static permission: NotificationPermission = initialPermission;
    static requestPermission = jest.fn(async () => MockNotification.permission);

    constructor(title: string, options?: NotificationOptions) {
      instances.push({ title, options });
    }
  }

  Object.defineProperty(window, 'Notification', {
    value: MockNotification,
    configurable: true,
    writable: true,
  });

  return { MockNotification, instances };
}

afterEach(() => {
  restoreNotification();
});

describe('createTurnAlertNotifier', () => {
  it('reports unsupported when the browser Notification API is missing without throwing', async () => {
    Object.defineProperty(window, 'Notification', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    const notifier = createTurnAlertNotifier();

    expect(notifier.getPermission()).toBe('unsupported');
    await expect(notifier.requestPermission()).resolves.toBe('unsupported');
    expect(notifier.notify({ ticketCode: 'A-042', event: 'approaching', counterLabel: null })).toBe(
      false
    );
  });

  it.each(['default', 'granted', 'denied'] as const)(
    'reports the %s permission state from the browser API',
    (permission) => {
      installMockNotification(permission);
      expect(createTurnAlertNotifier().getPermission()).toBe(permission);
    }
  );

  it('requests permission only when asked and returns the resolved browser state', async () => {
    const { MockNotification } = installMockNotification('default');
    MockNotification.requestPermission.mockResolvedValueOnce('granted');
    const notifier = createTurnAlertNotifier();

    expect(MockNotification.requestPermission).not.toHaveBeenCalled();
    await expect(notifier.requestPermission()).resolves.toBe('granted');
    expect(MockNotification.requestPermission).toHaveBeenCalledTimes(1);
  });

  it('falls back to the current permission when requestPermission rejects', async () => {
    const { MockNotification } = installMockNotification('default');
    MockNotification.requestPermission.mockRejectedValueOnce(new Error('request failed'));

    await expect(createTurnAlertNotifier().requestPermission()).resolves.toBe('default');
  });

  it.each(['default', 'denied'] as const)(
    'does not construct a notification when permission is %s',
    (permission) => {
      const { instances } = installMockNotification(permission);
      const notifier = createTurnAlertNotifier();

      expect(
        notifier.notify({ ticketCode: 'A-042', event: 'approaching', counterLabel: null })
      ).toBe(false);
      expect(instances).toHaveLength(0);
    }
  );

  it('fires once per ticket code and transition event, deduplicating SSE reconnects', () => {
    const { instances } = installMockNotification('granted');
    const notifier = createTurnAlertNotifier();

    expect(notifier.notify({ ticketCode: 'A-042', event: 'approaching', counterLabel: null })).toBe(
      true
    );
    expect(notifier.notify({ ticketCode: 'A-042', event: 'approaching', counterLabel: null })).toBe(
      false
    );

    expect(
      notifier.notify({ ticketCode: 'A-042', event: 'calling', counterLabel: 'Phòng 201' })
    ).toBe(true);
    expect(
      notifier.notify({ ticketCode: 'A-042', event: 'calling', counterLabel: 'Phòng 201' })
    ).toBe(false);

    expect(notifier.notify({ ticketCode: 'A-043', event: 'approaching', counterLabel: null })).toBe(
      true
    );

    expect(instances).toHaveLength(3);
    expect(instances[0]?.title).toBe('Sắp đến lượt của bạn');
    expect(instances[0]?.options?.body).toContain('A-042');
    expect(instances[1]?.title).toBe('Đến lượt bạn');
    expect(instances[1]?.options?.body).toContain('Phòng 201');
  });

  it('uses Vietnamese copy that never implies backend PUSH or SMS delivery', () => {
    const { instances } = installMockNotification('granted');
    const notifier = createTurnAlertNotifier();

    notifier.notify({ ticketCode: 'A-042', event: 'approaching', counterLabel: null });
    notifier.notify({ ticketCode: 'A-042', event: 'calling', counterLabel: null });

    const copy = instances
      .map((instance) => `${instance.title} ${instance.options?.body ?? ''}`)
      .join(' ');
    expect(instances[1]?.options?.body).toContain('quầy phục vụ');
    expect(copy).not.toMatch(/push|sms/i);
  });
});
