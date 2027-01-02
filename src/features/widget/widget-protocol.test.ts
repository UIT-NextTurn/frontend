import {
  buildWidgetBookingCompletedMessage,
  parseWidgetLogoutMessage,
  postWidgetHostMessage,
  resolveReadyTargetOrigins,
  WIDGET_PROTOCOL_VERSION,
} from './widget-protocol';

describe('widget-protocol', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('parses valid NEXTTURN_WIDGET_LOGOUT messages and rejects invalid payloads', () => {
    expect(
      parseWidgetLogoutMessage({
        protocol: WIDGET_PROTOCOL_VERSION,
        type: 'NEXTTURN_WIDGET_LOGOUT',
      })
    ).toEqual({
      protocol: WIDGET_PROTOCOL_VERSION,
      type: 'NEXTTURN_WIDGET_LOGOUT',
    });

    expect(
      parseWidgetLogoutMessage({
        protocol: 'other.v1',
        type: 'NEXTTURN_WIDGET_LOGOUT',
      })
    ).toBeNull();
    expect(
      parseWidgetLogoutMessage({ protocol: WIDGET_PROTOCOL_VERSION, type: 'OTHER' })
    ).toBeNull();
  });

  it('posts NEXTTURN_WIDGET_REAUTH_REQUIRED strictly to a normalized allowed origin', () => {
    const postMessageSpy = jest
      .spyOn(window.parent, 'postMessage')
      .mockImplementation(() => undefined);

    postWidgetHostMessage(
      'https://portal.business.vn/',
      {
        protocol: WIDGET_PROTOCOL_VERSION,
        type: 'NEXTTURN_WIDGET_REAUTH_REQUIRED',
        reason: 'session_expired',
        handshakeId: 'hs-reauth-1',
      },
      ['https://portal.business.vn']
    );

    expect(postMessageSpy).toHaveBeenCalledWith(
      {
        protocol: WIDGET_PROTOCOL_VERSION,
        type: 'NEXTTURN_WIDGET_REAUTH_REQUIRED',
        reason: 'session_expired',
        handshakeId: 'hs-reauth-1',
      },
      'https://portal.business.vn'
    );

    postWidgetHostMessage(
      '*',
      {
        protocol: WIDGET_PROTOCOL_VERSION,
        type: 'NEXTTURN_WIDGET_REAUTH_REQUIRED',
        reason: 'cookie_missing',
        handshakeId: 'hs-reauth-2',
      },
      ['https://portal.business.vn']
    );
    expect(postMessageSpy).toHaveBeenCalledTimes(1);
  });

  it('builds NEXTTURN_WIDGET_BOOKING_COMPLETED with strictly public summary fields and posts NEXTTURN_WIDGET_RESIZE', () => {
    const postMessageSpy = jest
      .spyOn(window.parent, 'postMessage')
      .mockImplementation(() => undefined);

    const completedMsg = buildWidgetBookingCompletedMessage('pk-alpha', {
      appointmentCode: 'APT-20261220-0001',
      tenantCode: 'pk-alpha',
      tenantName: 'Phòng khám Alpha',
      serviceId: 'svc-1',
      serviceCode: 'SVC-001',
      serviceName: 'Khám tổng quát',
      slotId: 'slot-1',
      workDate: '2026-12-20',
      slotStart: '09:00',
      slotEnd: '09:30',
      customerName: 'Nguyễn Văn Khách',
      customerPhoneMasked: '090****567',
      requestedProviderId: 'sp-1',
      requestedProviderCode: 'STF-1',
      requestedProviderName: 'Bác sĩ Lan',
      status: 'CONFIRMED',
      canModify: true,
      createdAt: '2026-12-13T10:00:00.000Z',
      bookedFor: 'self',
    });

    expect(completedMsg).toEqual({
      protocol: WIDGET_PROTOCOL_VERSION,
      type: 'NEXTTURN_WIDGET_BOOKING_COMPLETED',
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261220-0001',
      serviceName: 'Khám tổng quát',
      workDate: '2026-12-20',
      slotStart: '09:00',
      slotEnd: '09:30',
      status: 'CONFIRMED',
    });
    expect(Object.keys(completedMsg).sort()).toEqual([
      'appointmentCode',
      'protocol',
      'serviceName',
      'slotEnd',
      'slotStart',
      'status',
      'tenantSlug',
      'type',
      'workDate',
    ]);

    postWidgetHostMessage(
      'https://portal.business.vn',
      {
        protocol: WIDGET_PROTOCOL_VERSION,
        type: 'NEXTTURN_WIDGET_RESIZE',
        height: 720,
      },
      ['https://portal.business.vn']
    );
    expect(postMessageSpy).toHaveBeenCalledWith(
      {
        protocol: WIDGET_PROTOCOL_VERSION,
        type: 'NEXTTURN_WIDGET_RESIZE',
        height: 720,
      },
      'https://portal.business.vn'
    );
  });

  it('allows explicitly registered http://localhost:3100 origins in production while rejecting unregistered ones', () => {
    const env = process.env as Record<string, string | undefined>;
    const originalNodeEnv = env.NODE_ENV;
    env.NODE_ENV = 'production';
    try {
      const allowedOrigins = ['http://localhost:3100', 'https://portal.business.vn'];
      expect(
        resolveReadyTargetOrigins(
          'http://localhost:3100/embed',
          'http://127.0.0.1:3000',
          allowedOrigins
        )
      ).toEqual({ ok: true, targetOrigins: ['http://localhost:3100'] });
      expect(
        resolveReadyTargetOrigins('http://localhost:3100/embed', 'http://127.0.0.1:3000', [
          'https://portal.business.vn',
        ])
      ).toEqual({ ok: false, reason: 'untrusted_referrer' });
      expect(
        resolveReadyTargetOrigins(
          'http://localhost:9999/embed',
          'http://127.0.0.1:3000',
          allowedOrigins
        )
      ).toEqual({ ok: false, reason: 'untrusted_referrer' });

      const postMessageSpy = jest
        .spyOn(window.parent, 'postMessage')
        .mockImplementation(() => undefined);
      const message = {
        protocol: WIDGET_PROTOCOL_VERSION,
        type: 'NEXTTURN_WIDGET_REAUTH_REQUIRED' as const,
        reason: 'session_expired' as const,
        handshakeId: 'hs-localhost-1',
      };

      postWidgetHostMessage('http://localhost:3100/', message, allowedOrigins);
      expect(postMessageSpy).toHaveBeenCalledWith(message, 'http://localhost:3100');

      postWidgetHostMessage('http://localhost:3100', message, ['https://portal.business.vn']);
      expect(postMessageSpy).toHaveBeenCalledTimes(1);
    } finally {
      env.NODE_ENV = originalNodeEnv;
    }
  });
});
