import type { CounterReceptionPoint } from './counter-intake.schema';
import {
  DEFAULT_QR_ROTATION_SECONDS,
  QR_REFRESH_LEAD_SECONDS,
  QR_RETRY_DELAYS_MS,
  resolveCounterQrMode,
  resolveCounterQrPointSelection,
  resolveQrCountdownProgress,
  resolveQrRefreshDelayMs,
  resolveQrRemainingSeconds,
  resolveQrRetryDelayMs,
  resolveQrRotationSeconds,
} from './counter-qr-stand';

function makePoint(overrides: Partial<CounterReceptionPoint> = {}): CounterReceptionPoint {
  return {
    id: 'rp-1',
    pointCode: 'LOBBY-01',
    pointName: 'Sảnh chính',
    locationLabel: 'Tầng 1',
    serviceId: null,
    serviceCode: null,
    serviceName: null,
    qrMode: 'DYNAMIC',
    rotationSeconds: 60,
    status: 'ACTIVE',
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

describe('counter-qr-stand helpers', () => {
  it('resolves the rotation duration with a 60-second default', () => {
    expect(resolveQrRotationSeconds({ rotationSeconds: 30 })).toBe(30);
    expect(resolveQrRotationSeconds({ rotationSeconds: 60 })).toBe(60);
    expect(resolveQrRotationSeconds({ rotationSeconds: null })).toBe(DEFAULT_QR_ROTATION_SECONDS);
    expect(resolveQrRotationSeconds({ rotationSeconds: 0 })).toBe(DEFAULT_QR_ROTATION_SECONDS);
    expect(resolveQrRotationSeconds({ rotationSeconds: -15 })).toBe(DEFAULT_QR_ROTATION_SECONDS);
    expect(resolveQrRotationSeconds(null)).toBe(DEFAULT_QR_ROTATION_SECONDS);
  });

  it('prefers remainingSeconds and clamps it to the rotation window', () => {
    const nowMs = Date.UTC(2026, 11, 20, 9, 0, 0);
    expect(
      resolveQrRemainingSeconds(
        {
          remainingSeconds: 42,
          expiresAt: '2026-12-20T09:05:00',
          rotationSeconds: 60,
        },
        nowMs
      )
    ).toBe(42);
    expect(
      resolveQrRemainingSeconds(
        {
          remainingSeconds: 120,
          expiresAt: null,
          rotationSeconds: 60,
        },
        nowMs
      )
    ).toBe(60);
    expect(
      resolveQrRemainingSeconds(
        {
          remainingSeconds: -5,
          expiresAt: null,
          rotationSeconds: 60,
        },
        nowMs
      )
    ).toBe(0);
  });

  it('falls back to expiresAt parsed as UTC wall-clock and then to the rotation window', () => {
    const nowMs = Date.UTC(2026, 11, 20, 9, 0, 0);
    expect(
      resolveQrRemainingSeconds(
        {
          remainingSeconds: null,
          expiresAt: '2026-12-20T09:00:30',
          rotationSeconds: 60,
        },
        nowMs
      )
    ).toBe(30);
    expect(
      resolveQrRemainingSeconds(
        {
          remainingSeconds: null,
          expiresAt: '2026-12-20 09:00:45.500',
          rotationSeconds: 90,
        },
        nowMs
      )
    ).toBe(46);
    expect(
      resolveQrRemainingSeconds(
        {
          remainingSeconds: null,
          expiresAt: '2026-12-20T09:05:00Z',
          rotationSeconds: 60,
        },
        nowMs
      )
    ).toBe(60);
    expect(
      resolveQrRemainingSeconds(
        {
          remainingSeconds: null,
          expiresAt: '2026-12-20T08:59:00',
          rotationSeconds: 60,
        },
        nowMs
      )
    ).toBe(0);
    expect(
      resolveQrRemainingSeconds(
        {
          remainingSeconds: null,
          expiresAt: 'not-a-timestamp',
          rotationSeconds: 45,
        },
        nowMs
      )
    ).toBe(45);
    expect(
      resolveQrRemainingSeconds(
        {
          remainingSeconds: null,
          expiresAt: null,
          rotationSeconds: null,
        },
        nowMs
      )
    ).toBe(DEFAULT_QR_ROTATION_SECONDS);
  });

  it('schedules proactive refresh before expiry with a one-second floor', () => {
    expect(QR_REFRESH_LEAD_SECONDS).toBe(2);
    expect(resolveQrRefreshDelayMs(60)).toBe(58_000);
    expect(resolveQrRefreshDelayMs(10)).toBe(8_000);
    expect(resolveQrRefreshDelayMs(2)).toBe(1_000);
    expect(resolveQrRefreshDelayMs(0)).toBe(1_000);
    expect(resolveQrRefreshDelayMs(-10)).toBe(1_000);
  });

  it('resolves capped exponential retry backoff delays', () => {
    expect(QR_RETRY_DELAYS_MS).toEqual([1_000, 2_000, 4_000, 8_000, 15_000]);
    expect(resolveQrRetryDelayMs(0)).toBe(1_000);
    expect(resolveQrRetryDelayMs(1)).toBe(1_000);
    expect(resolveQrRetryDelayMs(2)).toBe(2_000);
    expect(resolveQrRetryDelayMs(3)).toBe(4_000);
    expect(resolveQrRetryDelayMs(4)).toBe(8_000);
    expect(resolveQrRetryDelayMs(5)).toBe(15_000);
    expect(resolveQrRetryDelayMs(99)).toBe(15_000);
  });

  it('computes a clamped countdown ring progress', () => {
    expect(resolveQrCountdownProgress(30, 60)).toBe(0.5);
    expect(resolveQrCountdownProgress(0, 60)).toBe(0);
    expect(resolveQrCountdownProgress(90, 60)).toBe(1);
    expect(resolveQrCountdownProgress(-5, 60)).toBe(0);
    expect(resolveQrCountdownProgress(10, 0)).toBe(0);
    expect(resolveQrCountdownProgress(10, Number.NaN)).toBe(0);
    expect(resolveQrCountdownProgress(Number.NaN, 60)).toBe(0);
  });

  it('resolves the URL selection first, then the remembered device selection', () => {
    const active = makePoint({ id: 'rp-active' });
    const inactive = makePoint({ id: 'rp-inactive', status: 'INACTIVE' });
    const points = [active, inactive];

    expect(
      resolveCounterQrPointSelection({
        urlPointId: ' rp-active ',
        rememberedPointId: 'rp-inactive',
        points,
      })
    ).toEqual({ point: active, source: 'url' });

    expect(
      resolveCounterQrPointSelection({
        urlPointId: ' rp-inactive ',
        rememberedPointId: 'rp-active',
        points,
      })
    ).toEqual({ point: inactive, source: 'url' });

    expect(
      resolveCounterQrPointSelection({
        urlPointId: 'rp-missing',
        rememberedPointId: 'rp-active',
        points,
      })
    ).toEqual({ point: active, source: 'remembered' });

    expect(
      resolveCounterQrPointSelection({
        urlPointId: '  ',
        rememberedPointId: ' rp-inactive ',
        points,
      })
    ).toEqual({ point: inactive, source: 'remembered' });

    expect(
      resolveCounterQrPointSelection({
        urlPointId: null,
        rememberedPointId: 'rp-missing',
        points,
      })
    ).toEqual({ point: null, source: 'none' });

    expect(
      resolveCounterQrPointSelection({
        urlPointId: undefined,
        rememberedPointId: null,
        points: [],
      })
    ).toEqual({ point: null, source: 'none' });
  });

  it('uses the QR payload mode when present and falls back to the Reception Point mode', () => {
    const point = makePoint({ qrMode: 'DYNAMIC' });
    expect(resolveCounterQrMode(null, null)).toBeNull();
    expect(resolveCounterQrMode(point, null)).toBe('DYNAMIC');
    expect(
      resolveCounterQrMode(point, {
        receptionPointId: 'rp-1',
        pointCode: 'LOBBY-01',
        pointName: 'Sảnh chính',
        locationLabel: 'Tầng 1',
        tenantCode: 'pk-alpha',
        serviceId: null,
        serviceCode: null,
        serviceName: null,
        qrMode: 'STATIC',
        qrToken: 'token-1',
        checkInUrl: 'https://app.nextturn.vn/pk-alpha/check-in?token=token-1',
        rotationSeconds: null,
        issuedAt: null,
        expiresAt: null,
        remainingSeconds: null,
      })
    ).toBe('STATIC');
  });
});
