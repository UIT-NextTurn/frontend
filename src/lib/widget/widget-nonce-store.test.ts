import {
  consumeWidgetNonce,
  resetWidgetNonceStore,
  WIDGET_NONCE_TTL_SECONDS,
} from './widget-nonce-store';

describe('widget-nonce-store', () => {
  beforeEach(() => {
    resetWidgetNonceStore();
  });

  afterEach(() => {
    resetWidgetNonceStore();
  });

  it('consumes a (tenantCode, nonce) pair atomically once and rejects replays within 360s TTL', () => {
    const t0 = 1_700_000_000_000;

    expect(consumeWidgetNonce('pk-alpha', 'nonce-1234567890abcdef', t0)).toBe(true);
    expect(consumeWidgetNonce('pk-alpha', 'nonce-1234567890abcdef', t0 + 1_000)).toBe(false);
    expect(
      consumeWidgetNonce(
        'pk-alpha',
        'nonce-1234567890abcdef',
        t0 + WIDGET_NONCE_TTL_SECONDS * 1000 - 1
      )
    ).toBe(false);
  });

  it('partitions nonces by tenantCode and allows reuse after the 360s TTL expires', () => {
    const t0 = 1_700_000_000_000;

    expect(consumeWidgetNonce('pk-alpha', 'nonce-shared-12345678', t0)).toBe(true);
    expect(consumeWidgetNonce('pk-beta', 'nonce-shared-12345678', t0)).toBe(true);

    expect(
      consumeWidgetNonce('pk-alpha', 'nonce-shared-12345678', t0 + WIDGET_NONCE_TTL_SECONDS * 1000)
    ).toBe(true);
  });
});
