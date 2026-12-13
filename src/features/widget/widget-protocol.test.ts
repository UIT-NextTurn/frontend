import {
  parseWidgetLogoutMessage,
  postWidgetHostMessage,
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

    postWidgetHostMessage('https://portal.business.vn/', {
      protocol: WIDGET_PROTOCOL_VERSION,
      type: 'NEXTTURN_WIDGET_REAUTH_REQUIRED',
      reason: 'session_expired',
      handshakeId: 'hs-reauth-1',
    });

    expect(postMessageSpy).toHaveBeenCalledWith(
      {
        protocol: WIDGET_PROTOCOL_VERSION,
        type: 'NEXTTURN_WIDGET_REAUTH_REQUIRED',
        reason: 'session_expired',
        handshakeId: 'hs-reauth-1',
      },
      'https://portal.business.vn'
    );

    postWidgetHostMessage('*', {
      protocol: WIDGET_PROTOCOL_VERSION,
      type: 'NEXTTURN_WIDGET_REAUTH_REQUIRED',
      reason: 'cookie_missing',
      handshakeId: 'hs-reauth-2',
    });
    expect(postMessageSpy).toHaveBeenCalledTimes(1);
  });
});
