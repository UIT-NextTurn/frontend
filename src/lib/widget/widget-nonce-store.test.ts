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

  it('evicts the least-recently-used nonce once the 20,000-entry bound is exceeded', () => {
    const t0 = 1_700_000_000_000;

    for (let i = 0; i < 20_000; i += 1) {
      expect(consumeWidgetNonce('pk-alpha', `nonce-${i}`, t0)).toBe(true);
    }

    // Inserting entry 20,001 evicts the oldest entry (nonce-0) while keeping newer ones.
    expect(consumeWidgetNonce('pk-alpha', 'nonce-20000', t0)).toBe(true);
    expect(consumeWidgetNonce('pk-alpha', 'nonce-19999', t0 + 1_000)).toBe(false);
    expect(consumeWidgetNonce('pk-alpha', 'nonce-0', t0 + 1_000)).toBe(true);
  });
});
