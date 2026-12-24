/** @jest-environment node */

import { createTurnAlertNotifier } from './turn-alert-notifier';

describe('createTurnAlertNotifier during SSR', () => {
  it('reports unsupported without accessing window', async () => {
    const notifier = createTurnAlertNotifier();

    expect(notifier.getPermission()).toBe('unsupported');
    await expect(notifier.requestPermission()).resolves.toBe('unsupported');
    expect(notifier.notify({ ticketCode: 'A-042', event: 'approaching', counterLabel: null })).toBe(
      false
    );
  });
});
