import {
  clearWidgetClosureToken,
  getWidgetBookingContactToken,
  getWidgetClosureToken,
  getWidgetLookupAttestation,
  setWidgetBookingContactToken,
  setWidgetClosureToken,
  setWidgetLookupAttestation,
} from './widget-session-closure';
import {
  buildWidgetBffHeaders,
  logoutWidgetSession,
  probeWidgetSessionCookie,
  subscribeWidgetSessionExpired,
  widgetFetch,
} from './widget-bff-client';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('widget-bff-client', () => {
  beforeEach(() => {
    clearWidgetClosureToken('pk-alpha');
  });

  afterEach(() => {
    clearWidgetClosureToken('pk-alpha');
    jest.restoreAllMocks();
  });

  it('attaches X-NextTurn-Widget-Session only when a closure token exists', () => {
    const cookieHeaders = buildWidgetBffHeaders('pk-alpha', { Accept: 'application/json' });
    expect(cookieHeaders.get('X-NextTurn-Widget-Session')).toBeNull();
    expect(cookieHeaders.get('Accept')).toBe('application/json');

    setWidgetClosureToken('pk-alpha', 'v1.memory.token');
    const memoryHeaders = buildWidgetBffHeaders('pk-alpha', { Accept: 'application/json' });
    expect(memoryHeaders.get('X-NextTurn-Widget-Session')).toBe('v1.memory.token');
    expect(memoryHeaders.get('Accept')).toBe('application/json');
  });

  it('sends X-NextTurn-Widget-Session on widgetFetch in memory mode and emits session_expired on 401 WIDGET_SESSION_EXPIRED', async () => {
    setWidgetClosureToken('pk-alpha', 'v1.memory.token');
    const expiredListener = jest.fn();
    const unsubscribe = subscribeWidgetSessionExpired('pk-alpha', expiredListener);

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse(
        {
          success: false,
          errorCode: 'WIDGET_SESSION_EXPIRED',
          message: 'Expired',
        },
        401
      )
    );

    const response = await widgetFetch('pk-alpha', '/api/widget/pk-alpha/session');
    expect(response.status).toBe(401);

    const [, init] = fetchSpy.mock.calls[0] ?? [];
    expect(init?.credentials).toBe('include');
    expect(new Headers(init?.headers).get('X-NextTurn-Widget-Session')).toBe('v1.memory.token');
    expect(getWidgetClosureToken('pk-alpha')).toBeNull();
    expect(expiredListener).toHaveBeenCalledWith('session_expired');

    unsubscribe();
  });

  it('emits cookie_missing on 401 WIDGET_SESSION_EXPIRED when no closure token is present', async () => {
    const expiredListener = jest.fn();
    const unsubscribe = subscribeWidgetSessionExpired('pk-alpha', expiredListener);

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse(
        {
          success: false,
          errorCode: 'WIDGET_SESSION_EXPIRED',
          message: 'Expired',
        },
        401
      )
    );

    await widgetFetch('pk-alpha', '/api/widget/pk-alpha/session');
    expect(expiredListener).toHaveBeenCalledWith('cookie_missing');

    unsubscribe();
  });

  it('sends X-NextTurn-Widget-Session to POST /logout and clears the closure token immediately', async () => {
    setWidgetClosureToken('pk-alpha', 'v1.logout.token');

    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse({ success: true, data: { loggedOut: true, tenantCode: 'pk-alpha' } })
      );

    await logoutWidgetSession('pk-alpha');

    expect(getWidgetClosureToken('pk-alpha')).toBeNull();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe('/api/widget/pk-alpha/logout');
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('include');
    expect(new Headers(init?.headers).get('X-NextTurn-Widget-Session')).toBe('v1.logout.token');
  });

  it('stores and clears lookup attestation tokens strictly in module-private closure and supports buildWidgetBffHeaders with appointmentCode', () => {
    setWidgetClosureToken('pk-alpha', 'v1.memory.token');
    setWidgetLookupAttestation('pk-alpha', 'APT-20261220-0001', 'v1.attest.token');
    setWidgetBookingContactToken('pk-alpha', 'v1.booking.contact');

    expect(getWidgetLookupAttestation('pk-alpha', 'APT-20261220-0001')).toBe('v1.attest.token');
    expect(getWidgetBookingContactToken('pk-alpha')).toBe('v1.booking.contact');

    const headers = buildWidgetBffHeaders(
      'pk-alpha',
      { Accept: 'application/json' },
      'APT-20261220-0001'
    );
    expect(headers.get('X-NextTurn-Widget-Session')).toBe('v1.memory.token');
    expect(headers.get('X-NextTurn-Lookup-Attestation')).toBe('v1.attest.token');
    expect(headers.get('X-NextTurn-Booking-Contact')).toBe('v1.booking.contact');

    clearWidgetClosureToken('pk-alpha');
    expect(getWidgetLookupAttestation('pk-alpha', 'APT-20261220-0001')).toBeNull();
    expect(getWidgetBookingContactToken('pk-alpha')).toBeNull();
  });

  it('probes GET /api/widget/[tenantSlug]/session?originDomain=... without token header and clears closure token only on 200 cookieActive', async () => {
    setWidgetClosureToken('pk-alpha', 'v1.probe.token');

    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse({ success: false, errorCode: 'WIDGET_SESSION_EXPIRED' }, 401)
      )
      .mockResolvedValueOnce(
        jsonResponse({ success: true, data: { active: true, cookieActive: true } }, 200)
      );

    const blockedMode = await probeWidgetSessionCookie('pk-alpha', 'https://portal.business.vn');
    expect(blockedMode).toBe('memory');
    expect(getWidgetClosureToken('pk-alpha')).toBe('v1.probe.token');

    const cookieMode = await probeWidgetSessionCookie('pk-alpha', 'https://portal.business.vn');
    expect(cookieMode).toBe('cookie');
    expect(getWidgetClosureToken('pk-alpha')).toBeNull();

    for (const [url, init] of fetchSpy.mock.calls) {
      expect(url).toBe(
        '/api/widget/pk-alpha/session?originDomain=https%3A%2F%2Fportal.business.vn'
      );
      expect(init?.credentials).toBe('include');
      expect(new Headers(init?.headers).get('X-NextTurn-Widget-Session')).toBeNull();
    }
  });
});
