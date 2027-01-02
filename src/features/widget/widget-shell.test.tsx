import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';

import type { AppointmentBookingScreenProps } from '@/features/booking/appointment-booking-screen';

import { widgetFetch } from './widget-bff-client';
import { clearWidgetClosureToken, getWidgetClosureToken } from './widget-session-closure';
import { WidgetShell, type WidgetShellProps } from './widget-shell';

const mockRouterPush = jest.fn();
let useRealBookingScreen = false;

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockRouterPush,
  }),
}));

jest.mock('@/features/booking/appointment-booking-screen', () => {
  const actual = jest.requireActual<typeof import('@/features/booking/appointment-booking-screen')>(
    '@/features/booking/appointment-booking-screen'
  );
  return {
    ...actual,
    AppointmentBookingScreen: (props: AppointmentBookingScreenProps) => {
      if (useRealBookingScreen) {
        return <actual.AppointmentBookingScreen {...props} />;
      }
      const { tenantSlug, initialServiceId, presentation, initialSelfSession, onBookingCompleted } =
        props;
      return (
        <div
          data-testid="widget-booking-screen"
          data-presentation={presentation}
          data-service-id={initialServiceId}
          data-initial-email={initialSelfSession?.verifiedEmail ?? ''}
        >
          <button
            type="button"
            onClick={() =>
              onBookingCompleted?.({
                appointment: {
                  appointmentCode: 'APT-20261220-0001',
                  tenantCode: tenantSlug,
                  tenantName: 'Phòng khám Alpha',
                  serviceId: initialServiceId ?? 'svc-1',
                  serviceCode: 'SVC-001',
                  serviceName: 'Khám tổng quát',
                  slotId: 'slot-1',
                  workDate: '2026-12-20',
                  slotStart: '09:00',
                  slotEnd: '09:30',
                  customerName: 'Nguyễn Văn Khách',
                  customerPhoneMasked: '090****567',
                  requestedProviderId: 'sp-1',
                  requestedProviderCode: 'STF-01',
                  requestedProviderName: 'Bác sĩ Lan',
                  status: 'CONFIRMED',
                  canModify: true,
                  createdAt: '2026-12-13T10:00:00.000Z',
                  bookedFor: 'self',
                },
                ledgerEntry: {
                  appointmentCode: 'APT-20261220-0001',
                  tenantCode: tenantSlug,
                  serviceName: 'Khám tổng quát',
                  workDate: '2026-12-20',
                  slotStart: '09:00',
                  slotEnd: '09:30',
                  createdAt: '2026-12-13T10:00:00.000Z',
                  bookedFor: 'self',
                },
                ledgerScope: 'scope-w',
              })
            }
          >
            Complete mock booking
          </button>
        </div>
      );
    },
  };
});

const HOST_ORIGIN = 'https://portal.business.vn';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function renderWidgetShell(
  overrides: Partial<WidgetShellProps> = {},
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
) {
  return {
    ...render(
      <QueryClientProvider client={queryClient}>
        <NuqsTestingAdapter hasMemory>
          <WidgetShell
            tenantSlug="pk-alpha"
            tenantName="Phòng khám Alpha"
            allowedOrigins={[HOST_ORIGIN, 'https://app.business.vn:8443']}
            configured={true}
            {...overrides}
          />
        </NuqsTestingAdapter>
      </QueryClientProvider>
    ),
    queryClient,
  };
}

describe('WidgetShell', () => {
  const originalReferrer = Object.getOwnPropertyDescriptor(document, 'referrer');

  function setDocumentReferrer(value: string) {
    Object.defineProperty(document, 'referrer', {
      configurable: true,
      get: () => value,
    });
  }

  beforeEach(() => {
    useRealBookingScreen = false;
    clearWidgetClosureToken('pk-alpha');
    mockRouterPush.mockReset();
    setDocumentReferrer(`${HOST_ORIGIN}/member/book`);
  });

  afterEach(() => {
    clearWidgetClosureToken('pk-alpha');
    if (originalReferrer) {
      Object.defineProperty(document, 'referrer', originalReferrer);
    }
    jest.restoreAllMocks();
  });

  it('emits NEXTTURN_WIDGET_READY to exact origin, completes cookie-mode SSO + session probe, clears closure, emits NEXTTURN_WIDGET_AUTH_RESULT, and renders widget Service discovery', async () => {
    const postMessageSpy = jest
      .spyOn(window.parent, 'postMessage')
      .mockImplementation(() => undefined);

    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation((input, init) => {
      const url = String(input);
      if (url === '/api/widget/pk-alpha/sso') {
        expect(init?.credentials).toBe('include');
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              session: {
                tenantCode: 'pk-alpha',
                userId: 'usr-123',
                externalMemberId: 'MEM-998877',
                fullName: 'Nguyen Van Khach',
                email: 'khach@example.com',
                phoneNumber: '0901234567',
                originDomain: HOST_ORIGIN,
                expiresAt: 1_796_472_000,
              },
              ephemeralToken: 'v1.ephemeral.token',
            },
          })
        );
      }

      if (url === `/api/widget/pk-alpha/session?originDomain=${encodeURIComponent(HOST_ORIGIN)}`) {
        expect(init?.credentials).toBe('include');
        expect(new Headers(init?.headers).get('X-NextTurn-Widget-Session')).toBeNull();
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              active: true,
              cookieActive: true,
              transport: 'cookie',
              session: {
                tenantCode: 'pk-alpha',
                userId: 'usr-123',
                externalMemberId: 'MEM-998877',
                fullName: 'Nguyen Van Khach',
                email: 'khach@example.com',
                phoneNumber: '0901234567',
                originDomain: HOST_ORIGIN,
                expiresAt: 1_796_472_000,
              },
            },
          })
        );
      }

      if (url.endsWith('/services')) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: [
              {
                id: 'svc-1',
                serviceCode: 'SVC-0001',
                serviceName: 'Khám tổng quát',
                standardDuration: 30,
                price: 200000,
                status: 'ACTIVE',
              },
            ],
          })
        );
      }

      if (url.endsWith('/calendar-settings')) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              minLeadTimeHours: 2,
              maxAdvanceBookingDays: 30,
              cancellationDeadlineHours: 12,
            },
          })
        );
      }

      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    const { container } = renderWidgetShell();

    expect(postMessageSpy).toHaveBeenCalledTimes(1);
    const [readyMsg, readyTargetOrigin] = postMessageSpy.mock.calls[0] ?? [];
    expect(readyTargetOrigin).toBe(HOST_ORIGIN);
    expect(readyMsg).toMatchObject({
      protocol: 'nextturn.widget.v1',
      type: 'NEXTTURN_WIDGET_READY',
      tenantSlug: 'pk-alpha',
      handshakeId: expect.any(String),
      ts: expect.any(Number),
    });

    const handshakeId = (readyMsg as { handshakeId: string }).handshakeId;

    // Service discovery is already browsable while the host SSO handshake is pending
    expect(
      screen.getByRole('heading', { level: 1, name: 'Chọn dịch vụ đặt hẹn' })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xác thực bằng email' })).toBeInTheDocument();

    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: HOST_ORIGIN,
          data: {
            protocol: 'nextturn.widget.v1',
            type: 'NEXTTURN_WIDGET_SSO_INIT',
            handshakeId,
            payload: {
              widgetApiKey: 'nt_pub_alpha',
              externalMemberId: 'MEM-998877',
              email: 'khach@example.com',
              phoneNumber: '0901234567',
              fullName: 'Nguyen Van Khach',
              timestamp: 1_796_470_000,
              originDomain: HOST_ORIGIN,
              nonce: 'nonce_1234567890abcdef',
              signature: 'a'.repeat(64),
            },
          },
        })
      );
    });

    await waitFor(() => {
      expect(screen.getByText('Khám tổng quát')).toBeInTheDocument();
    });

    expect(container.querySelector('[data-presentation="widget"]')).not.toBeNull();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument();

    expect(postMessageSpy).toHaveBeenCalledTimes(2);
    const [authMsg, authTargetOrigin] = postMessageSpy.mock.calls[1] ?? [];
    expect(authTargetOrigin).toBe(HOST_ORIGIN);
    expect(authMsg).toEqual({
      protocol: 'nextturn.widget.v1',
      type: 'NEXTTURN_WIDGET_AUTH_RESULT',
      handshakeId,
      ok: true,
      sessionMode: 'cookie',
      errorCode: null,
      retryable: false,
    });

    // Cookie mode clears ephemeralToken from JS memory immediately
    expect(getWidgetClosureToken('pk-alpha')).toBeNull();
    expect(fetchSpy).toHaveBeenCalledWith('/api/widget/pk-alpha/sso', expect.any(Object));
    expect(fetchSpy).toHaveBeenCalledWith(
      `/api/widget/pk-alpha/session?originDomain=${encodeURIComponent(HOST_ORIGIN)}`,
      expect.any(Object)
    );
  });

  it('accepts an explicitly registered http://localhost:3100 host origin under NODE_ENV production', async () => {
    const env = process.env as Record<string, string | undefined>;
    const originalNodeEnv = env.NODE_ENV;
    env.NODE_ENV = 'production';
    try {
      const localhostOrigin = 'http://localhost:3100';
      setDocumentReferrer(`${localhostOrigin}/embed`);
      const postMessageSpy = jest
        .spyOn(window.parent, 'postMessage')
        .mockImplementation(() => undefined);

      const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url === '/api/widget/pk-alpha/sso') {
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: { ephemeralToken: 'v1.localhost.token' },
            })
          );
        }
        if (url.startsWith('/api/widget/pk-alpha/session')) {
          return Promise.resolve(
            jsonResponse(
              { success: false, errorCode: 'WIDGET_SESSION_EXPIRED', message: 'No cookie' },
              401
            )
          );
        }
        if (url.endsWith('/services')) {
          return Promise.resolve(jsonResponse({ success: true, data: [] }));
        }
        if (url.endsWith('/calendar-settings')) {
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: {
                minLeadTimeHours: 1,
                maxAdvanceBookingDays: 14,
                cancellationDeadlineHours: 6,
              },
            })
          );
        }
        return Promise.reject(new Error(`Unexpected fetch: ${url}`));
      });

      renderWidgetShell({ allowedOrigins: [localhostOrigin] });

      expect(postMessageSpy).toHaveBeenCalledTimes(1);
      const [readyMsg, readyTargetOrigin] = postMessageSpy.mock.calls[0] ?? [];
      expect(readyTargetOrigin).toBe(localhostOrigin);
      const handshakeId = (readyMsg as { handshakeId: string }).handshakeId;

      await act(async () => {
        window.dispatchEvent(
          new MessageEvent('message', {
            origin: localhostOrigin,
            data: {
              protocol: 'nextturn.widget.v1',
              type: 'NEXTTURN_WIDGET_SSO_INIT',
              handshakeId,
              payload: { widgetApiKey: 'nt_pub_alpha' },
            },
          })
        );
      });

      await waitFor(() => {
        expect(postMessageSpy).toHaveBeenCalledTimes(2);
      });
      expect(postMessageSpy.mock.calls[1]?.[0]).toMatchObject({
        type: 'NEXTTURN_WIDGET_AUTH_RESULT',
        ok: true,
        sessionMode: 'memory',
      });
      expect(postMessageSpy.mock.calls[1]?.[1]).toBe(localhostOrigin);
      const ssoCall = fetchSpy.mock.calls.find(
        ([url]) => String(url) === '/api/widget/pk-alpha/sso'
      );
      expect(JSON.parse(String(ssoCall?.[1]?.body))).toMatchObject({
        hostOrigin: localhostOrigin,
      });
    } finally {
      env.NODE_ENV = originalNodeEnv;
    }
  });

  it('retains closure token in memory mode when GET /session probe returns 401', async () => {
    const postMessageSpy = jest
      .spyOn(window.parent, 'postMessage')
      .mockImplementation(() => undefined);

    jest.spyOn(global, 'fetch').mockImplementation((input) => {
      const url = String(input);
      if (url === '/api/widget/pk-alpha/sso') {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              session: {
                tenantCode: 'pk-alpha',
                userId: 'usr-123',
                externalMemberId: 'MEM-998877',
                fullName: 'Nguyen Van Khach',
                email: '',
                phoneNumber: '0901234567',
                originDomain: HOST_ORIGIN,
                expiresAt: 1_796_472_000,
              },
              ephemeralToken: 'v1.ephemeral.memory.only',
            },
          })
        );
      }
      if (url.startsWith('/api/widget/pk-alpha/session')) {
        expect(url).toBe(
          `/api/widget/pk-alpha/session?originDomain=${encodeURIComponent(HOST_ORIGIN)}`
        );
        return Promise.resolve(
          jsonResponse(
            { success: false, errorCode: 'WIDGET_SESSION_EXPIRED', message: 'Expired' },
            401
          )
        );
      }
      if (url.endsWith('/services')) {
        return Promise.resolve(jsonResponse({ success: true, data: [] }));
      }
      if (url.endsWith('/calendar-settings')) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { minLeadTimeHours: 1, maxAdvanceBookingDays: 14, cancellationDeadlineHours: 6 },
          })
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    renderWidgetShell();
    const handshakeId = (postMessageSpy.mock.calls[0]?.[0] as { handshakeId: string }).handshakeId;

    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: HOST_ORIGIN,
          data: {
            protocol: 'nextturn.widget.v1',
            type: 'NEXTTURN_WIDGET_SSO_INIT',
            handshakeId,
            payload: { widgetApiKey: 'nt_pub_alpha' },
          },
        })
      );
    });

    await waitFor(() => {
      expect(postMessageSpy).toHaveBeenCalledTimes(2);
    });

    expect(postMessageSpy.mock.calls[1]).toEqual([
      {
        protocol: 'nextturn.widget.v1',
        type: 'NEXTTURN_WIDGET_AUTH_RESULT',
        handshakeId,
        ok: true,
        sessionMode: 'memory',
        errorCode: null,
        retryable: false,
      },
      HOST_ORIGIN,
    ]);
    expect(getWidgetClosureToken('pk-alpha')).toBe('v1.ephemeral.memory.only');
  });

  it('blocks untrusted document.referrer without emitting NEXTTURN_WIDGET_READY or mounting discovery', () => {
    setDocumentReferrer('https://evil.example/embed');
    const postMessageSpy = jest
      .spyOn(window.parent, 'postMessage')
      .mockImplementation(() => undefined);

    renderWidgetShell();

    expect(postMessageSpy).not.toHaveBeenCalled();
    expect(
      screen.getByText(
        'Trang này chưa được cấp phép nhúng tiện ích đặt lịch. Vui lòng liên hệ cơ sở để kiểm tra tên miền tích hợp.'
      )
    ).toBeInTheDocument();
  });

  it('fails closed on 503 WIDGET_BACKEND_UNAVAILABLE from BFF SSO and emits failure AUTH_RESULT', async () => {
    const postMessageSpy = jest
      .spyOn(window.parent, 'postMessage')
      .mockImplementation(() => undefined);

    jest.spyOn(global, 'fetch').mockImplementation((input) => {
      const url = String(input);
      if (url === '/api/widget/pk-alpha/sso') {
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              errorCode: 'WIDGET_BACKEND_UNAVAILABLE',
              message: 'Không thể kết nối phiên tài khoản lúc này. Vui lòng thử lại sau.',
            },
            503
          )
        );
      }
      if (url.endsWith('/services')) {
        return Promise.resolve(jsonResponse({ success: true, data: [] }));
      }
      if (url.endsWith('/calendar-settings')) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { minLeadTimeHours: 1, maxAdvanceBookingDays: 14, cancellationDeadlineHours: 6 },
          })
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    renderWidgetShell();
    const handshakeId = (postMessageSpy.mock.calls[0]?.[0] as { handshakeId: string }).handshakeId;

    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: HOST_ORIGIN,
          data: {
            protocol: 'nextturn.widget.v1',
            type: 'NEXTTURN_WIDGET_SSO_INIT',
            handshakeId,
            payload: { widgetApiKey: 'nt_pub_alpha' },
          },
        })
      );
    });

    await waitFor(() => {
      expect(postMessageSpy).toHaveBeenCalledTimes(2);
    });

    expect(postMessageSpy.mock.calls[1]).toEqual([
      {
        protocol: 'nextturn.widget.v1',
        type: 'NEXTTURN_WIDGET_AUTH_RESULT',
        handshakeId,
        ok: false,
        sessionMode: null,
        errorCode: 'WIDGET_BACKEND_UNAVAILABLE',
        retryable: true,
      },
      HOST_ORIGIN,
    ]);
    expect(getWidgetClosureToken('pk-alpha')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Chọn dịch vụ đặt hẹn' })).not.toBeInTheDocument();
  });

  it('broadcasts NEXTTURN_WIDGET_READY to each normalized allowedOrigin (never *) when referrer is empty, blocks untrusted SSO_INIT origin, and retries with a new handshakeId', async () => {
    setDocumentReferrer('');
    const postMessageSpy = jest
      .spyOn(window.parent, 'postMessage')
      .mockImplementation(() => undefined);

    const { rerender } = renderWidgetShell({ configured: false });
    expect(postMessageSpy).not.toHaveBeenCalled();
    expect(
      screen.getByText(
        'Trang này chưa được cấp phép nhúng tiện ích đặt lịch. Vui lòng liên hệ cơ sở để kiểm tra tên miền tích hợp.'
      )
    ).toBeInTheDocument();

    let failSso = true;
    jest.spyOn(global, 'fetch').mockImplementation((input) => {
      const url = String(input);
      if (url === '/api/widget/pk-alpha/sso') {
        return failSso
          ? Promise.reject(new Error('Network down'))
          : Promise.resolve(
              jsonResponse({ success: true, data: { ephemeralToken: 'v1.retry.token' } })
            );
      }
      if (url.startsWith('/api/widget/pk-alpha/session')) {
        return Promise.resolve(
          jsonResponse({ success: false, errorCode: 'WIDGET_SESSION_EXPIRED' }, 401)
        );
      }
      if (url.endsWith('/services')) {
        return Promise.resolve(jsonResponse({ success: true, data: [] }));
      }
      if (url.endsWith('/calendar-settings')) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { minLeadTimeHours: 1, maxAdvanceBookingDays: 14, cancellationDeadlineHours: 6 },
          })
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    rerender(
      <QueryClientProvider client={queryClient}>
        <NuqsTestingAdapter hasMemory>
          <WidgetShell
            tenantSlug="pk-alpha"
            tenantName="Phòng khám Alpha"
            allowedOrigins={[HOST_ORIGIN, 'https://app.business.vn:8443']}
            configured={true}
          />
        </NuqsTestingAdapter>
      </QueryClientProvider>
    );

    expect(postMessageSpy).toHaveBeenCalledTimes(2);
    expect(postMessageSpy.mock.calls[0]?.[1]).toBe(HOST_ORIGIN);
    expect(postMessageSpy.mock.calls[1]?.[1]).toBe('https://app.business.vn:8443');

    const firstHandshakeId = (postMessageSpy.mock.calls[0]?.[0] as { handshakeId: string })
      .handshakeId;

    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: HOST_ORIGIN,
          data: {
            protocol: 'nextturn.widget.v1',
            type: 'NEXTTURN_WIDGET_SSO_INIT',
            handshakeId: firstHandshakeId,
            payload: { widgetApiKey: 'nt_pub_alpha' },
          },
        })
      );
    });

    const retryButton = await screen.findByRole('button', { name: 'Thử kết nối lại' });
    failSso = false;
    await act(async () => {
      retryButton.click();
    });

    expect(postMessageSpy.mock.calls.length).toBeGreaterThanOrEqual(5);
    const retriedReady = postMessageSpy.mock.calls[3]?.[0] as { handshakeId: string };
    expect(retriedReady.handshakeId).not.toBe(firstHandshakeId);

    // Untrusted event.origin on SSO_INIT transitions to blocked state
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'https://evil.example',
          data: {
            protocol: 'nextturn.widget.v1',
            type: 'NEXTTURN_WIDGET_SSO_INIT',
            handshakeId: retriedReady.handshakeId,
            payload: { widgetApiKey: 'nt_pub_alpha' },
          },
        })
      );
    });

    expect(
      await screen.findByText(
        'Trang này chưa được cấp phép nhúng tiện ích đặt lịch. Vui lòng liên hệ cơ sở để kiểm tra tên miền tích hợp.'
      )
    ).toBeInTheDocument();
  });

  it('ignores non-matching handshakeId/protocol, falls back to memory on session probe error, and blocks on WIDGET_ORIGIN_UNTRUSTED', async () => {
    const postMessageSpy = jest
      .spyOn(window.parent, 'postMessage')
      .mockImplementation(() => undefined);

    jest.spyOn(global, 'fetch').mockImplementation((input) => {
      const url = String(input);
      if (url === '/api/widget/pk-alpha/sso') {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { ephemeralToken: 'v1.probe.error.token' },
          })
        );
      }
      if (url.startsWith('/api/widget/pk-alpha/session')) {
        return Promise.reject(new Error('Probe network failure'));
      }
      if (url.endsWith('/services')) {
        return Promise.resolve(jsonResponse({ success: true, data: [] }));
      }
      if (url.endsWith('/calendar-settings')) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { minLeadTimeHours: 1, maxAdvanceBookingDays: 14, cancellationDeadlineHours: 6 },
          })
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    renderWidgetShell();
    const handshakeId = (postMessageSpy.mock.calls[0]?.[0] as { handshakeId: string }).handshakeId;

    // Ignored messages: wrong protocol, wrong handshakeId
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', { origin: HOST_ORIGIN, data: { foo: 'bar' } })
      );
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: HOST_ORIGIN,
          data: {
            protocol: 'nextturn.widget.v1',
            type: 'NEXTTURN_WIDGET_SSO_INIT',
            handshakeId: 'other-id',
            payload: {},
          },
        })
      );
    });
    expect(postMessageSpy).toHaveBeenCalledTimes(1);

    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: HOST_ORIGIN,
          data: {
            protocol: 'nextturn.widget.v1',
            type: 'NEXTTURN_WIDGET_SSO_INIT',
            handshakeId,
            payload: { widgetApiKey: 'nt_pub_alpha' },
          },
        })
      );
    });

    await waitFor(() => {
      expect(postMessageSpy).toHaveBeenCalledTimes(2);
    });
    expect(postMessageSpy.mock.calls[1]?.[0]).toMatchObject({
      ok: true,
      sessionMode: 'memory',
    });
    expect(getWidgetClosureToken('pk-alpha')).toBe('v1.probe.error.token');
  });

  it('transitions to blocked when POST /sso rejects with 403 WIDGET_ORIGIN_UNTRUSTED', async () => {
    const postMessageSpy = jest
      .spyOn(window.parent, 'postMessage')
      .mockImplementation(() => undefined);

    jest.spyOn(global, 'fetch').mockImplementation((input) => {
      const url = String(input);
      if (url === '/api/widget/pk-alpha/sso') {
        return Promise.resolve(
          jsonResponse(
            {
              success: false,
              errorCode: 'WIDGET_ORIGIN_UNTRUSTED',
              message: 'Blocked',
            },
            403
          )
        );
      }
      if (url.endsWith('/services')) {
        return Promise.resolve(jsonResponse({ success: true, data: [] }));
      }
      if (url.endsWith('/calendar-settings')) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { minLeadTimeHours: 1, maxAdvanceBookingDays: 14, cancellationDeadlineHours: 6 },
          })
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    renderWidgetShell();
    const handshakeId = (postMessageSpy.mock.calls[0]?.[0] as { handshakeId: string }).handshakeId;

    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: HOST_ORIGIN,
          data: {
            protocol: 'nextturn.widget.v1',
            type: 'NEXTTURN_WIDGET_SSO_INIT',
            handshakeId,
            payload: { widgetApiKey: 'nt_pub_alpha' },
          },
        })
      );
    });

    expect(
      await screen.findByText(
        'Trang này chưa được cấp phép nhúng tiện ích đặt lịch. Vui lòng liên hệ cơ sở để kiểm tra tên miền tích hợp.'
      )
    ).toBeInTheDocument();
    expect(postMessageSpy.mock.calls[1]?.[0]).toMatchObject({
      ok: false,
      errorCode: 'WIDGET_ORIGIN_UNTRUSTED',
      retryable: false,
    });
    expect(screen.queryByRole('button', { name: 'Xác thực bằng email' })).not.toBeInTheDocument();
  });

  it('retries NEXTTURN_WIDGET_READY once at 2500 ms with the same handshakeId and cancels timeout when SSO_INIT arrives', async () => {
    jest.useFakeTimers();
    try {
      const postMessageSpy = jest
        .spyOn(window.parent, 'postMessage')
        .mockImplementation(() => undefined);

      jest.spyOn(global, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url === '/api/widget/pk-alpha/sso') {
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: { ephemeralToken: 'v1.retry.token' },
            })
          );
        }
        if (url.startsWith('/api/widget/pk-alpha/session')) {
          return Promise.resolve(
            jsonResponse(
              { success: false, errorCode: 'WIDGET_SESSION_EXPIRED', message: 'No cookie' },
              401
            )
          );
        }
        if (url.endsWith('/services')) {
          return Promise.resolve(jsonResponse({ success: true, data: [] }));
        }
        if (url.endsWith('/calendar-settings')) {
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: {
                minLeadTimeHours: 2,
                maxAdvanceBookingDays: 30,
                cancellationDeadlineHours: 12,
              },
            })
          );
        }
        return Promise.reject(new Error(`Unexpected fetch: ${url}`));
      });

      renderWidgetShell();

      expect(postMessageSpy).toHaveBeenCalledTimes(1);
      const initialReady = postMessageSpy.mock.calls[0]?.[0] as {
        type: string;
        handshakeId: string;
      };
      expect(initialReady.type).toBe('NEXTTURN_WIDGET_READY');

      // Before 2500 ms, no retry has fired
      act(() => {
        jest.advanceTimersByTime(2499);
      });
      expect(postMessageSpy).toHaveBeenCalledTimes(1);

      // At 2500 ms, exactly one retry with the same handshakeId fires
      act(() => {
        jest.advanceTimersByTime(1);
      });
      expect(postMessageSpy).toHaveBeenCalledTimes(2);
      expect(postMessageSpy.mock.calls[1]).toEqual([
        expect.objectContaining({
          protocol: 'nextturn.widget.v1',
          type: 'NEXTTURN_WIDGET_READY',
          tenantSlug: 'pk-alpha',
          handshakeId: initialReady.handshakeId,
        }),
        HOST_ORIGIN,
      ]);

      // Host responds at 4000 ms (before 8000 ms timeout)
      await act(async () => {
        jest.advanceTimersByTime(1500);
        window.dispatchEvent(
          new MessageEvent('message', {
            origin: HOST_ORIGIN,
            data: {
              protocol: 'nextturn.widget.v1',
              type: 'NEXTTURN_WIDGET_SSO_INIT',
              handshakeId: initialReady.handshakeId,
              payload: { widgetApiKey: 'nt_pub_alpha' },
            },
          })
        );
      });

      await waitFor(() => {
        expect(postMessageSpy).toHaveBeenCalledTimes(3);
      });
      expect(postMessageSpy.mock.calls[2]?.[0]).toMatchObject({
        type: 'NEXTTURN_WIDGET_AUTH_RESULT',
        ok: true,
        sessionMode: 'memory',
      });

      // Advancing past 8000 ms must not trigger timeout once SSO_INIT arrived
      act(() => {
        jest.advanceTimersByTime(10_000);
      });
      expect(
        screen.queryByText('Không thể kết nối phiên tài khoản từ trang chủ.')
      ).not.toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  it('lets End-users browse Services and open inline Email OTP immediately in a plain iframe without waiting for the 8000 ms destructive timeout banner', () => {
    jest.useFakeTimers();
    try {
      const postMessageSpy = jest
        .spyOn(window.parent, 'postMessage')
        .mockImplementation(() => undefined);

      jest.spyOn(global, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.endsWith('/services')) {
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: [
                {
                  id: 'svc-1',
                  serviceCode: 'SVC-001',
                  serviceName: 'Khám tổng quát',
                  standardDuration: 30,
                  price: 200000,
                  status: 'ACTIVE',
                },
              ],
            })
          );
        }
        if (url.endsWith('/calendar-settings')) {
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: {
                minLeadTimeHours: 2,
                maxAdvanceBookingDays: 30,
                cancellationDeadlineHours: 12,
              },
            })
          );
        }
        return Promise.reject(new Error(`Unexpected fetch: ${url}`));
      });

      renderWidgetShell();
      const firstHandshakeId = (postMessageSpy.mock.calls[0]?.[0] as { handshakeId: string })
        .handshakeId;

      // Plain iframe End-users can browse Services and start Email OTP from the start
      expect(
        screen.getByRole('heading', { level: 1, name: 'Chọn dịch vụ đặt hẹn' })
      ).toBeInTheDocument();
      expect(screen.queryByText('Đang kết nối phiên đặt lịch...')).not.toBeInTheDocument();
      const otpTrigger = screen.getByRole('button', { name: 'Xác thực bằng email' });
      expect(otpTrigger).toBeInTheDocument();

      fireEvent.click(otpTrigger);
      expect(screen.getByRole('region', { name: 'Xác minh email để giữ chỗ' })).toBeInTheDocument();
      expect(screen.getByLabelText('Email nhận mã')).toBeInTheDocument();

      act(() => {
        jest.advanceTimersByTime(2500);
      });
      expect(postMessageSpy).toHaveBeenCalledTimes(2);

      act(() => {
        jest.advanceTimersByTime(5499);
      });
      expect(postMessageSpy).toHaveBeenCalledTimes(2);

      act(() => {
        jest.advanceTimersByTime(1);
      });

      expect(postMessageSpy).toHaveBeenCalledTimes(3);
      expect(postMessageSpy.mock.calls[2]).toEqual([
        {
          protocol: 'nextturn.widget.v1',
          type: 'NEXTTURN_WIDGET_AUTH_RESULT',
          handshakeId: firstHandshakeId,
          ok: false,
          sessionMode: null,
          errorCode: 'WIDGET_HANDSHAKE_TIMEOUT',
          retryable: true,
        },
        HOST_ORIGIN,
      ]);

      // No destructive timeout banner or trapped retry flow; discovery and OTP stay available
      expect(
        screen.queryByText('Không thể kết nối phiên tài khoản từ trang chủ.')
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: 'Không thể kết nối phiên tài khoản' })
      ).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Thử kết nối lại' })).not.toBeInTheDocument();
      expect(
        screen.getByRole('heading', { level: 1, name: 'Chọn dịch vụ đặt hẹn' })
      ).toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'Xác minh email để giữ chỗ' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Xác thực bằng email' })).toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  it('never enables Email OTP fallback on untrusted origins even after 8000 ms', () => {
    jest.useFakeTimers();
    try {
      setDocumentReferrer('https://evil.example/embed');
      renderWidgetShell();

      act(() => {
        jest.advanceTimersByTime(10_000);
      });

      expect(
        screen.getByText(
          'Trang này chưa được cấp phép nhúng tiện ích đặt lịch. Vui lòng liên hệ cơ sở để kiểm tra tên miền tích hợp.'
        )
      ).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Xác thực bằng email' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Thử kết nối lại' })).not.toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  it('handles NEXTTURN_WIDGET_LOGOUT by calling POST /logout with closure token, clearing token, and leaving discovery', async () => {
    const postMessageSpy = jest
      .spyOn(window.parent, 'postMessage')
      .mockImplementation(() => undefined);

    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation((input) => {
      const url = String(input);
      if (url === '/api/widget/pk-alpha/sso') {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { ephemeralToken: 'v1.logout.closure.token' },
          })
        );
      }
      if (url.startsWith('/api/widget/pk-alpha/session')) {
        expect(url).toBe(
          `/api/widget/pk-alpha/session?originDomain=${encodeURIComponent(HOST_ORIGIN)}`
        );
        return Promise.resolve(
          jsonResponse(
            { success: false, errorCode: 'WIDGET_SESSION_EXPIRED', message: 'No cookie' },
            401
          )
        );
      }
      if (url === '/api/widget/pk-alpha/logout') {
        return Promise.resolve(
          jsonResponse({ success: true, data: { loggedOut: true, tenantCode: 'pk-alpha' } })
        );
      }
      if (url.endsWith('/services')) {
        return Promise.resolve(jsonResponse({ success: true, data: [] }));
      }
      if (url.endsWith('/calendar-settings')) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { minLeadTimeHours: 2, maxAdvanceBookingDays: 30, cancellationDeadlineHours: 12 },
          })
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    renderWidgetShell();
    const handshakeId = (postMessageSpy.mock.calls[0]?.[0] as { handshakeId: string }).handshakeId;

    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: HOST_ORIGIN,
          data: {
            protocol: 'nextturn.widget.v1',
            type: 'NEXTTURN_WIDGET_SSO_INIT',
            handshakeId,
            payload: { widgetApiKey: 'nt_pub_alpha' },
          },
        })
      );
    });

    await waitFor(() => {
      expect(getWidgetClosureToken('pk-alpha')).toBe('v1.logout.closure.token');
    });

    // Untrusted logout message must be ignored
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'https://evil.example',
          data: {
            protocol: 'nextturn.widget.v1',
            type: 'NEXTTURN_WIDGET_LOGOUT',
          },
        })
      );
    });
    expect(getWidgetClosureToken('pk-alpha')).toBe('v1.logout.closure.token');

    // Trusted logout revokes session, clears closure token, and exits authenticated view
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: HOST_ORIGIN,
          data: {
            protocol: 'nextturn.widget.v1',
            type: 'NEXTTURN_WIDGET_LOGOUT',
          },
        })
      );
    });

    await waitFor(() => {
      expect(screen.getByText('Đã đăng xuất phiên đặt lịch')).toBeInTheDocument();
    });
    expect(getWidgetClosureToken('pk-alpha')).toBeNull();

    const logoutCall = fetchSpy.mock.calls.find(
      ([url]) => String(url) === '/api/widget/pk-alpha/logout'
    );
    expect(logoutCall).toBeDefined();
    expect(logoutCall?.[1]?.method).toBe('POST');
    expect(logoutCall?.[1]?.credentials).toBe('include');
    expect(new Headers(logoutCall?.[1]?.headers).get('X-NextTurn-Widget-Session')).toBe(
      'v1.logout.closure.token'
    );
  });

  it('triggers silent re-handshake via NEXTTURN_WIDGET_REAUTH_REQUIRED on 401 WIDGET_SESSION_EXPIRED and supports reload in memory mode', async () => {
    const postMessageSpy = jest
      .spyOn(window.parent, 'postMessage')
      .mockImplementation(() => undefined);

    let ssoCallCount = 0;
    let sessionCallCount = 0;

    jest.spyOn(global, 'fetch').mockImplementation((input) => {
      const url = String(input);
      if (url === '/api/widget/pk-alpha/sso') {
        ssoCallCount += 1;
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { ephemeralToken: `v1.memory.token.${ssoCallCount}` },
          })
        );
      }
      if (url.startsWith('/api/widget/pk-alpha/session')) {
        sessionCallCount += 1;
        return Promise.resolve(
          jsonResponse(
            { success: false, errorCode: 'WIDGET_SESSION_EXPIRED', message: 'Expired' },
            401
          )
        );
      }
      if (url.endsWith('/services')) {
        return Promise.resolve(jsonResponse({ success: true, data: [] }));
      }
      if (url.endsWith('/calendar-settings')) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { minLeadTimeHours: 2, maxAdvanceBookingDays: 30, cancellationDeadlineHours: 12 },
          })
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    const firstRender = renderWidgetShell();
    const firstHandshakeId = (postMessageSpy.mock.calls[0]?.[0] as { handshakeId: string })
      .handshakeId;

    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: HOST_ORIGIN,
          data: {
            protocol: 'nextturn.widget.v1',
            type: 'NEXTTURN_WIDGET_SSO_INIT',
            handshakeId: firstHandshakeId,
            payload: { widgetApiKey: 'nt_pub_alpha' },
          },
        })
      );
    });

    await waitFor(() => {
      expect(getWidgetClosureToken('pk-alpha')).toBe('v1.memory.token.1');
    });

    // Subsequent Widget BFF call observes 401 WIDGET_SESSION_EXPIRED
    await act(async () => {
      await widgetFetch('pk-alpha', '/api/widget/pk-alpha/session');
    });

    expect(getWidgetClosureToken('pk-alpha')).toBeNull();
    const reauthCall = postMessageSpy.mock.calls.find(
      ([msg]) => (msg as { type?: string }).type === 'NEXTTURN_WIDGET_REAUTH_REQUIRED'
    );
    expect(reauthCall).toBeDefined();
    expect(reauthCall?.[1]).toBe(HOST_ORIGIN);
    const reauthMsg = reauthCall?.[0] as {
      protocol: string;
      type: string;
      reason: string;
      handshakeId: string;
    };
    expect(reauthMsg).toEqual({
      protocol: 'nextturn.widget.v1',
      type: 'NEXTTURN_WIDGET_REAUTH_REQUIRED',
      reason: 'session_expired',
      handshakeId: expect.any(String),
    });

    // Host responds silently to REAUTH_REQUIRED with a fresh SSO_INIT
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: HOST_ORIGIN,
          data: {
            protocol: 'nextturn.widget.v1',
            type: 'NEXTTURN_WIDGET_SSO_INIT',
            handshakeId: reauthMsg.handshakeId,
            payload: { widgetApiKey: 'nt_pub_alpha' },
          },
        })
      );
    });

    await waitFor(() => {
      expect(getWidgetClosureToken('pk-alpha')).toBe('v1.memory.token.2');
    });

    // Simulate iframe reload while cookies remain blocked (closure wiped on unmount/remount)
    firstRender.unmount();
    clearWidgetClosureToken('pk-alpha');
    postMessageSpy.mockClear();

    renderWidgetShell();
    expect(postMessageSpy).toHaveBeenCalledTimes(1);
    const reloadReady = postMessageSpy.mock.calls[0]?.[0] as {
      type: string;
      handshakeId: string;
    };
    expect(reloadReady.type).toBe('NEXTTURN_WIDGET_READY');

    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: HOST_ORIGIN,
          data: {
            protocol: 'nextturn.widget.v1',
            type: 'NEXTTURN_WIDGET_SSO_INIT',
            handshakeId: reloadReady.handshakeId,
            payload: { widgetApiKey: 'nt_pub_alpha' },
          },
        })
      );
    });

    await waitFor(() => {
      expect(getWidgetClosureToken('pk-alpha')).toBe('v1.memory.token.3');
    });
    expect(sessionCallCount).toBeGreaterThanOrEqual(4);
  });

  it('keeps Service selection, booking, and confirmation inside WidgetShell, emits NEXTTURN_WIDGET_BOOKING_COMPLETED, and returns to discovery on footer actions', async () => {
    const postMessageSpy = jest
      .spyOn(window.parent, 'postMessage')
      .mockImplementation(() => undefined);

    jest.spyOn(global, 'fetch').mockImplementation((input) => {
      const url = String(input);
      if (url === '/api/widget/pk-alpha/sso') {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { ephemeralToken: 'v1.memory.token' },
          })
        );
      }
      if (url.startsWith('/api/widget/pk-alpha/session')) {
        expect(url).toBe(
          `/api/widget/pk-alpha/session?originDomain=${encodeURIComponent(HOST_ORIGIN)}`
        );
        return Promise.resolve(
          jsonResponse(
            { success: false, errorCode: 'WIDGET_SESSION_EXPIRED', message: 'Blocked' },
            401
          )
        );
      }
      if (url === '/api/public/pk-alpha/services') {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: [
              {
                id: 'svc-1',
                serviceCode: 'SVC-001',
                serviceName: 'Khám tổng quát',
                standardDuration: 30,
                price: 200000,
                status: 'ACTIVE',
              },
            ],
          })
        );
      }
      if (url === '/api/public/pk-alpha/calendar-settings') {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              minLeadTimeHours: 2,
              maxAdvanceBookingDays: 30,
              cancellationDeadlineHours: 12,
            },
          })
        );
      }
      if (url === '/api/public/pk-alpha/appointments/APT-20261220-0001') {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              appointment: {
                appointmentCode: 'APT-20261220-0001',
                status: 'CONFIRMED',
                tenantName: 'Phòng khám Alpha',
                serviceId: 'svc-1',
                serviceName: 'Khám tổng quát',
                workDate: '2026-12-20',
                slotStart: '09:00',
                slotEnd: '09:30',
                requestedProviderId: 'sp-1',
                requestedProviderName: 'Bác sĩ Lan',
                customerPhoneMasked: '090****567',
                hasCustomerEmail: true,
                canModify: true,
                checkInWindow: { opensAt: '08:45', closesAt: '09:10' },
              },
              qrReveal: { immediate: true },
            },
          })
        );
      }
      if (url.startsWith('/api/auth/customer/session')) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { status: 'unauthenticated', tenantCode: 'pk-alpha', session: null },
          })
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    renderWidgetShell();
    const handshakeId = (postMessageSpy.mock.calls[0]?.[0] as { handshakeId: string }).handshakeId;

    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: HOST_ORIGIN,
          data: {
            protocol: 'nextturn.widget.v1',
            type: 'NEXTTURN_WIDGET_SSO_INIT',
            handshakeId,
            payload: { widgetApiKey: 'nt_pub_alpha' },
          },
        })
      );
    });

    const selectServiceBtn = await screen.findByRole('button', {
      name: 'Đặt lịch hẹn cho Khám tổng quát',
    });
    fireEvent.click(selectServiceBtn);

    const bookingScreen = await screen.findByTestId('widget-booking-screen');
    expect(bookingScreen).toHaveAttribute('data-presentation', 'widget');
    expect(bookingScreen).toHaveAttribute('data-service-id', 'svc-1');

    fireEvent.click(screen.getByRole('button', { name: 'Complete mock booking' }));

    const completedCall = postMessageSpy.mock.calls.find(
      ([msg]) => (msg as { type?: string }).type === 'NEXTTURN_WIDGET_BOOKING_COMPLETED'
    );
    expect(completedCall).toBeDefined();
    expect(completedCall?.[1]).toBe(HOST_ORIGIN);
    expect(completedCall?.[0]).toEqual({
      protocol: 'nextturn.widget.v1',
      type: 'NEXTTURN_WIDGET_BOOKING_COMPLETED',
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261220-0001',
      serviceName: 'Khám tổng quát',
      workDate: '2026-12-20',
      slotStart: '09:00',
      slotEnd: '09:30',
      status: 'CONFIRMED',
    });
    expect(mockRouterPush).not.toHaveBeenCalled();

    // Confirmation renders in-place inside WidgetShell with post-booking actions
    expect(await screen.findByText('Đặt lịch thành công')).toBeInTheDocument();
    expect(screen.getAllByText('APT-20261220-0001').length).toBeGreaterThan(0);
    const bookAnotherBtn = screen.getByRole('button', { name: 'Đặt lịch hẹn khác' });
    const viewServicesBtn = screen.getByRole('button', { name: 'Xem danh sách dịch vụ' });
    expect(bookAnotherBtn).toBeInTheDocument();
    expect(viewServicesBtn).toBeInTheDocument();

    // Clicking Đặt lịch hẹn khác returns to ServiceDiscoveryScreen in-place
    fireEvent.click(bookAnotherBtn);
    expect(
      await screen.findByRole('button', { name: 'Đặt lịch hẹn cho Khám tổng quát' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Đặt lịch thành công')).not.toBeInTheDocument();

    // Complete another booking and test Xem danh sách dịch vụ
    fireEvent.click(screen.getByRole('button', { name: 'Đặt lịch hẹn cho Khám tổng quát' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Complete mock booking' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Xem danh sách dịch vụ' }));
    expect(
      await screen.findByRole('button', { name: 'Đặt lịch hẹn cho Khám tổng quát' })
    ).toBeInTheDocument();
  });

  it('browses Services and enters TRK-03 booking flow inside a plain iframe immediately after Email OTP verification, then emits NEXTTURN_WIDGET_RESIZE when ResizeObserver fires', async () => {
    const originalResizeObserver = global.ResizeObserver;
    let resizeCallback: ResizeObserverCallback | null = null;
    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        resizeCallback = cb;
      }
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    global.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

    try {
      const postMessageSpy = jest
        .spyOn(window.parent, 'postMessage')
        .mockImplementation(() => undefined);

      jest.spyOn(global, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url === '/api/auth/customer/otp/send') {
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: { email: 'otp@example.vn', expiresInSeconds: 300, resendCooldownSeconds: 60 },
            })
          );
        }
        if (url === '/api/auth/customer/otp/verify') {
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: {
                status: 'authenticated',
                session: {
                  tenantCode: 'pk-alpha',
                  ledgerScope: 'scope-otp-fallback',
                  verifiedEmail: 'otp@example.vn',
                  source: 'otp',
                  issuedAt: '2026-12-13T10:00:00.000Z',
                  expiresAt: '2027-01-15T10:00:00.000Z',
                },
              },
            })
          );
        }
        if (url === '/api/public/pk-alpha/services') {
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: [
                {
                  id: 'svc-1',
                  serviceCode: 'SVC-001',
                  serviceName: 'Khám tổng quát',
                  standardDuration: 30,
                  price: 200000,
                  status: 'ACTIVE',
                },
              ],
            })
          );
        }
        if (url === '/api/public/pk-alpha/calendar-settings') {
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: {
                minLeadTimeHours: 2,
                maxAdvanceBookingDays: 30,
                cancellationDeadlineHours: 12,
              },
            })
          );
        }
        return Promise.reject(new Error(`Unexpected fetch: ${url}`));
      });

      renderWidgetShell();

      // End-user browses Services before any timeout elapses
      expect(
        screen.getByRole('heading', { level: 1, name: 'Chọn dịch vụ đặt hẹn' })
      ).toBeInTheDocument();
      expect(
        await screen.findByRole('button', { name: 'Đặt lịch hẹn cho Khám tổng quát' })
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Xác thực bằng email' }));
      fireEvent.change(screen.getByLabelText('Email nhận mã'), {
        target: { value: 'otp@example.vn' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Gửi mã xác minh' }));

      const otpInput = await screen.findByLabelText('Mã xác minh (6 chữ số)');
      fireEvent.change(otpInput, { target: { value: '123456' } });
      fireEvent.click(screen.getByRole('button', { name: 'Xác nhận mã' }));

      const selectServiceBtn = await screen.findByRole('button', {
        name: 'Đặt lịch hẹn cho Khám tổng quát',
      });
      fireEvent.click(selectServiceBtn);

      const bookingScreen = await screen.findByTestId('widget-booking-screen');
      expect(bookingScreen).toHaveAttribute('data-initial-email', 'otp@example.vn');

      // [data-customer-portal-root] must be a sibling of the ResizeObserver-observed
      // container inside [data-tenant-theme="customer"] so modal mounts do not trigger resizes.
      const widgetRoot = bookingScreen.closest(
        '[data-presentation="widget"][data-tenant-theme="customer"]'
      );
      expect(widgetRoot).not.toBeNull();
      const portalRoot = widgetRoot?.querySelector('[data-customer-portal-root]');
      expect(portalRoot).not.toBeNull();
      expect(portalRoot?.parentElement).toBe(widgetRoot);
      expect(portalRoot?.contains(bookingScreen)).toBe(false);

      // Trigger ResizeObserver -> posts NEXTTURN_WIDGET_RESIZE to referrer-resolved origin
      act(() => {
        resizeCallback?.(
          [
            {
              contentRect: { height: 740 } as DOMRectReadOnly,
            } as ResizeObserverEntry,
          ],
          {} as ResizeObserver
        );
      });

      const resizeCall = postMessageSpy.mock.calls.find(
        ([msg]) => (msg as { type?: string }).type === 'NEXTTURN_WIDGET_RESIZE'
      );
      expect(resizeCall).toEqual([
        {
          protocol: 'nextturn.widget.v1',
          type: 'NEXTTURN_WIDGET_RESIZE',
          height: 740,
        },
        HOST_ORIGIN,
      ]);
    } finally {
      global.ResizeObserver = originalResizeObserver;
    }
  });

  it('emits NEXTTURN_WIDGET_RESIZE across connecting, timeout (before and after EmailOtpSheet), error, blocked, logged_out, and confirmation phases', async () => {
    const originalResizeObserver = global.ResizeObserver;
    let resizeCallback: ResizeObserverCallback | null = null;
    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        resizeCallback = cb;
      }
      observe() {}
      disconnect() {}
      unobserve() {}
    }
    global.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

    const triggerResize = (height: number) => {
      act(() => {
        resizeCallback?.(
          [{ contentRect: { height } as DOMRectReadOnly } as ResizeObserverEntry],
          {} as ResizeObserver
        );
      });
    };

    try {
      const postMessageSpy = jest
        .spyOn(window.parent, 'postMessage')
        .mockImplementation(() => undefined);

      const getResizeHeights = () =>
        postMessageSpy.mock.calls
          .filter(([msg]) => (msg as { type?: string }).type === 'NEXTTURN_WIDGET_RESIZE')
          .map(([msg]) => (msg as { height: number }).height);

      let ssoMode: 'error' | 'blocked' | 'ok' = 'error';

      jest.spyOn(global, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url === '/api/widget/pk-alpha/sso') {
          if (ssoMode === 'error') {
            return Promise.resolve(
              jsonResponse(
                {
                  success: false,
                  errorCode: 'WIDGET_BACKEND_UNAVAILABLE',
                  message: 'Temporary error',
                },
                503
              )
            );
          }
          if (ssoMode === 'blocked') {
            return Promise.resolve(
              jsonResponse(
                { success: false, errorCode: 'WIDGET_ORIGIN_UNTRUSTED', message: 'Blocked' },
                403
              )
            );
          }
          return Promise.resolve(
            jsonResponse({ success: true, data: { ephemeralToken: 'v1.resize.token' } })
          );
        }
        if (url.startsWith('/api/widget/pk-alpha/session')) {
          return Promise.resolve(
            jsonResponse({ success: false, errorCode: 'WIDGET_SESSION_EXPIRED' }, 401)
          );
        }
        if (url === '/api/widget/pk-alpha/logout') {
          return Promise.resolve(
            jsonResponse({ success: true, data: { loggedOut: true, tenantCode: 'pk-alpha' } })
          );
        }
        if (url === '/api/public/pk-alpha/services') {
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: [
                {
                  id: 'svc-1',
                  serviceCode: 'SVC-001',
                  serviceName: 'Khám tổng quát',
                  standardDuration: 30,
                  price: 200000,
                  status: 'ACTIVE',
                },
              ],
            })
          );
        }
        if (url === '/api/public/pk-alpha/calendar-settings') {
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: {
                minLeadTimeHours: 2,
                maxAdvanceBookingDays: 30,
                cancellationDeadlineHours: 12,
              },
            })
          );
        }
        if (url === '/api/public/pk-alpha/appointments/APT-20261220-0001') {
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: {
                appointment: {
                  appointmentCode: 'APT-20261220-0001',
                  status: 'CONFIRMED',
                  tenantName: 'Phòng khám Alpha',
                  serviceId: 'svc-1',
                  serviceName: 'Khám tổng quát',
                  workDate: '2026-12-20',
                  slotStart: '09:00',
                  slotEnd: '09:30',
                  requestedProviderId: 'sp-1',
                  requestedProviderName: 'Bác sĩ Lan',
                  customerPhoneMasked: '090****567',
                  hasCustomerEmail: true,
                  canModify: true,
                  checkInWindow: { opensAt: '08:45', closesAt: '09:10' },
                },
                qrReveal: { immediate: true },
              },
            })
          );
        }
        if (url.startsWith('/api/auth/customer/session')) {
          return Promise.resolve(
            jsonResponse({
              success: true,
              data: { status: 'unauthenticated', tenantCode: 'pk-alpha', session: null },
            })
          );
        }
        return Promise.reject(new Error(`Unexpected fetch: ${url}`));
      });

      renderWidgetShell();

      // 1. connecting phase now mounts Service discovery with inline Email OTP available
      expect(document.querySelector('main[data-presentation="widget"]')).not.toBeNull();
      triggerResize(180);
      expect(getResizeHeights()).toEqual([180]);

      // 2. error phase from host SSO failure
      const errorHandshakeId = (postMessageSpy.mock.calls[0]?.[0] as { handshakeId: string })
        .handshakeId;

      await act(async () => {
        window.dispatchEvent(
          new MessageEvent('message', {
            origin: HOST_ORIGIN,
            data: {
              protocol: 'nextturn.widget.v1',
              type: 'NEXTTURN_WIDGET_SSO_INIT',
              handshakeId: errorHandshakeId,
              payload: { widgetApiKey: 'nt_pub_alpha' },
            },
          })
        );
      });
      await screen.findByText('Temporary error');
      expect(document.querySelector('main[data-presentation="widget"]')).not.toBeNull();
      triggerResize(240);
      expect(getResizeHeights()).toEqual([180, 240]);

      // 3. confirmation + logged_out phases
      ssoMode = 'ok';
      fireEvent.click(screen.getByRole('button', { name: 'Thử kết nối lại' }));
      const okHandshakeId = (
        [...postMessageSpy.mock.calls]
          .reverse()
          .find(([msg]) => (msg as { type?: string }).type === 'NEXTTURN_WIDGET_READY')?.[0] as {
          handshakeId: string;
        }
      ).handshakeId;

      await act(async () => {
        window.dispatchEvent(
          new MessageEvent('message', {
            origin: HOST_ORIGIN,
            data: {
              protocol: 'nextturn.widget.v1',
              type: 'NEXTTURN_WIDGET_SSO_INIT',
              handshakeId: okHandshakeId,
              payload: { widgetApiKey: 'nt_pub_alpha' },
            },
          })
        );
      });

      fireEvent.click(
        await screen.findByRole('button', { name: 'Đặt lịch hẹn cho Khám tổng quát' })
      );
      fireEvent.click(await screen.findByRole('button', { name: 'Complete mock booking' }));
      await screen.findByText('Đặt lịch thành công');
      expect(document.querySelector('main[data-presentation="widget"]')).not.toBeNull();
      triggerResize(690);
      expect(getResizeHeights()).toEqual([180, 240, 690]);

      await act(async () => {
        window.dispatchEvent(
          new MessageEvent('message', {
            origin: HOST_ORIGIN,
            data: { protocol: 'nextturn.widget.v1', type: 'NEXTTURN_WIDGET_LOGOUT' },
          })
        );
      });
      await screen.findByText('Đã đăng xuất phiên đặt lịch');
      expect(document.querySelector('main[data-presentation="widget"]')).not.toBeNull();
      triggerResize(220);
      expect(getResizeHeights()).toEqual([180, 240, 690, 220]);

      // 4. blocked phase (trusted referrer, server rejects with WIDGET_ORIGIN_UNTRUSTED)
      ssoMode = 'blocked';
      fireEvent.click(screen.getByRole('button', { name: 'Thử kết nối lại' }));
      const blockedHandshakeId = (
        [...postMessageSpy.mock.calls]
          .reverse()
          .find(([msg]) => (msg as { type?: string }).type === 'NEXTTURN_WIDGET_READY')?.[0] as {
          handshakeId: string;
        }
      ).handshakeId;

      await act(async () => {
        window.dispatchEvent(
          new MessageEvent('message', {
            origin: HOST_ORIGIN,
            data: {
              protocol: 'nextturn.widget.v1',
              type: 'NEXTTURN_WIDGET_SSO_INIT',
              handshakeId: blockedHandshakeId,
              payload: { widgetApiKey: 'nt_pub_alpha' },
            },
          })
        );
      });
      await screen.findByText('Không thể nhúng tiện ích đặt lịch');
      expect(document.querySelector('main[data-presentation="widget"]')).not.toBeNull();
      triggerResize(210);
      expect(getResizeHeights()).toEqual([180, 240, 690, 220, 210]);
    } finally {
      global.ResizeObserver = originalResizeObserver;
    }
  });

  it('processes NEXTTURN_WIDGET_LOGOUT while viewing Appointment confirmation and resets confirmation state', async () => {
    const postMessageSpy = jest
      .spyOn(window.parent, 'postMessage')
      .mockImplementation(() => undefined);

    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation((input) => {
      const url = String(input);
      if (url === '/api/widget/pk-alpha/sso') {
        return Promise.resolve(
          jsonResponse({ success: true, data: { ephemeralToken: 'v1.confirm.logout.token' } })
        );
      }
      if (url.startsWith('/api/widget/pk-alpha/session')) {
        return Promise.resolve(
          jsonResponse({ success: false, errorCode: 'WIDGET_SESSION_EXPIRED' }, 401)
        );
      }
      if (url === '/api/widget/pk-alpha/logout') {
        return Promise.resolve(
          jsonResponse({ success: true, data: { loggedOut: true, tenantCode: 'pk-alpha' } })
        );
      }
      if (url === '/api/public/pk-alpha/services') {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: [
              {
                id: 'svc-1',
                serviceCode: 'SVC-001',
                serviceName: 'Khám tổng quát',
                standardDuration: 30,
                price: 200000,
                status: 'ACTIVE',
              },
            ],
          })
        );
      }
      if (url === '/api/public/pk-alpha/calendar-settings') {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { minLeadTimeHours: 2, maxAdvanceBookingDays: 30, cancellationDeadlineHours: 12 },
          })
        );
      }
      if (url === '/api/public/pk-alpha/appointments/APT-20261220-0001') {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              appointment: {
                appointmentCode: 'APT-20261220-0001',
                status: 'CONFIRMED',
                tenantName: 'Phòng khám Alpha',
                serviceId: 'svc-1',
                serviceName: 'Khám tổng quát',
                workDate: '2026-12-20',
                slotStart: '09:00',
                slotEnd: '09:30',
                requestedProviderId: 'sp-1',
                requestedProviderName: 'Bác sĩ Lan',
                customerPhoneMasked: '090****567',
                hasCustomerEmail: true,
                canModify: true,
                checkInWindow: { opensAt: '08:45', closesAt: '09:10' },
              },
              qrReveal: { immediate: true },
            },
          })
        );
      }
      if (url.startsWith('/api/auth/customer/session')) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { status: 'unauthenticated', tenantCode: 'pk-alpha', session: null },
          })
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    renderWidgetShell();
    const firstHandshakeId = (postMessageSpy.mock.calls[0]?.[0] as { handshakeId: string })
      .handshakeId;

    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: HOST_ORIGIN,
          data: {
            protocol: 'nextturn.widget.v1',
            type: 'NEXTTURN_WIDGET_SSO_INIT',
            handshakeId: firstHandshakeId,
            payload: { widgetApiKey: 'nt_pub_alpha' },
          },
        })
      );
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Đặt lịch hẹn cho Khám tổng quát' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Complete mock booking' }));
    expect(await screen.findByText('Đặt lịch thành công')).toBeInTheDocument();

    // Host logs out while Customer is viewing confirmation
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: HOST_ORIGIN,
          data: { protocol: 'nextturn.widget.v1', type: 'NEXTTURN_WIDGET_LOGOUT' },
        })
      );
    });

    expect(await screen.findByText('Đã đăng xuất phiên đặt lịch')).toBeInTheDocument();
    expect(getWidgetClosureToken('pk-alpha')).toBeNull();
    expect(fetchSpy).toHaveBeenCalledWith('/api/widget/pk-alpha/logout', expect.any(Object));

    // Reconnecting returns cleanly to Service discovery (previous confirmation cleared)
    fireEvent.click(screen.getByRole('button', { name: 'Thử kết nối lại' }));
    const retryHandshakeId = (
      [...postMessageSpy.mock.calls]
        .reverse()
        .find(([msg]) => (msg as { type?: string }).type === 'NEXTTURN_WIDGET_READY')?.[0] as {
        handshakeId: string;
      }
    ).handshakeId;

    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: HOST_ORIGIN,
          data: {
            protocol: 'nextturn.widget.v1',
            type: 'NEXTTURN_WIDGET_SSO_INIT',
            handshakeId: retryHandshakeId,
            payload: { widgetApiKey: 'nt_pub_alpha' },
          },
        })
      );
    });

    expect(
      await screen.findByRole('button', { name: 'Đặt lịch hẹn cho Khám tổng quát' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Đặt lịch thành công')).not.toBeInTheDocument();
  });

  it('renders only a single Step 1 Service-switch control (Đổi dịch vụ) when a Tenant has multiple Services without mocking AppointmentBookingScreen', async () => {
    useRealBookingScreen = true;

    const postMessageSpy = jest
      .spyOn(window.parent, 'postMessage')
      .mockImplementation(() => undefined);

    jest.spyOn(global, 'fetch').mockImplementation((input) => {
      const url = String(input);
      if (url === '/api/widget/pk-alpha/sso') {
        return Promise.resolve(
          jsonResponse({ success: true, data: { ephemeralToken: 'v1.step1.token' } })
        );
      }
      if (url.startsWith('/api/widget/pk-alpha/session')) {
        return Promise.resolve(
          jsonResponse({ success: false, errorCode: 'WIDGET_SESSION_EXPIRED' }, 401)
        );
      }
      if (url === '/api/public/pk-alpha/services') {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: [
              {
                id: 'svc-1',
                serviceCode: 'SVC-001',
                serviceName: 'Khám tổng quát',
                standardDuration: 30,
                price: 200000,
                status: 'ACTIVE',
              },
              {
                id: 'svc-2',
                serviceCode: 'SVC-002',
                serviceName: 'Tư vấn dinh dưỡng',
                standardDuration: 45,
                price: 300000,
                status: 'ACTIVE',
              },
            ],
          })
        );
      }
      if (url === '/api/public/pk-alpha/calendar-settings') {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { minLeadTimeHours: 2, maxAdvanceBookingDays: 30, cancellationDeadlineHours: 12 },
          })
        );
      }
      if (url.startsWith('/api/auth/customer/session')) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { status: 'unauthenticated', tenantCode: 'pk-alpha', session: null },
          })
        );
      }
      if (url.includes('/service-points')) {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: {
              serviceId: 'svc-1',
              windowDates: [],
              servicePoints: [],
            },
          })
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    renderWidgetShell();
    const handshakeId = (postMessageSpy.mock.calls[0]?.[0] as { handshakeId: string }).handshakeId;

    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: HOST_ORIGIN,
          data: {
            protocol: 'nextturn.widget.v1',
            type: 'NEXTTURN_WIDGET_SSO_INIT',
            handshakeId,
            payload: { widgetApiKey: 'nt_pub_alpha' },
          },
        })
      );
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Đặt lịch hẹn cho Khám tổng quát' }));

    const switchButtons = await screen.findAllByRole('button', { name: 'Đổi dịch vụ' });
    expect(switchButtons).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /Chọn dịch vụ khác/i })).not.toBeInTheDocument();
  });

  it('cancels in-flight queries and clears the shared QueryClient both immediately and after logoutWidgetSession settles', async () => {
    const postMessageSpy = jest
      .spyOn(window.parent, 'postMessage')
      .mockImplementation(() => undefined);

    let resolveLogout: ((response: Response) => void) | null = null;
    jest.spyOn(global, 'fetch').mockImplementation((input) => {
      const url = String(input);
      if (url === '/api/widget/pk-alpha/sso') {
        return Promise.resolve(
          jsonResponse({ success: true, data: { ephemeralToken: 'v1.cache.logout.token' } })
        );
      }
      if (url.startsWith('/api/widget/pk-alpha/session')) {
        return Promise.resolve(
          jsonResponse({ success: false, errorCode: 'WIDGET_SESSION_EXPIRED' }, 401)
        );
      }
      if (url === '/api/widget/pk-alpha/logout') {
        return new Promise<Response>((resolve) => {
          resolveLogout = resolve;
        });
      }
      if (url === '/api/public/pk-alpha/services') {
        return Promise.resolve(jsonResponse({ success: true, data: [] }));
      }
      if (url === '/api/public/pk-alpha/calendar-settings') {
        return Promise.resolve(
          jsonResponse({
            success: true,
            data: { minLeadTimeHours: 2, maxAdvanceBookingDays: 30, cancellationDeadlineHours: 12 },
          })
        );
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const cancelQueriesSpy = jest.spyOn(queryClient, 'cancelQueries');
    const clearSpy = jest.spyOn(queryClient, 'clear');

    renderWidgetShell({}, queryClient);
    const handshakeId = (postMessageSpy.mock.calls[0]?.[0] as { handshakeId: string }).handshakeId;

    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: HOST_ORIGIN,
          data: {
            protocol: 'nextturn.widget.v1',
            type: 'NEXTTURN_WIDGET_SSO_INIT',
            handshakeId,
            payload: { widgetApiKey: 'nt_pub_alpha' },
          },
        })
      );
    });

    await waitFor(() => {
      expect(postMessageSpy).toHaveBeenCalledTimes(2);
    });

    const confirmationKey = ['appointments', 'confirmation', 'pk-alpha', 'APT-20261220-0001'];
    const sessionKey = ['booking', 'pk-alpha', 'customer-session'];
    queryClient.setQueryData(confirmationKey, {
      confirmation: { appointment: { appointmentCode: 'APT-20261220-0001' } },
    });
    queryClient.setQueryData(sessionKey, { status: 'authenticated' });

    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: HOST_ORIGIN,
          data: { protocol: 'nextturn.widget.v1', type: 'NEXTTURN_WIDGET_LOGOUT' },
        })
      );
    });

    expect(cancelQueriesSpy).toHaveBeenCalledTimes(1);
    expect(clearSpy).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(confirmationKey)).toBeUndefined();
    expect(queryClient.getQueryData(sessionKey)).toBeUndefined();

    // Simulate a remounted query repopulating the cache before server revocation settles
    queryClient.setQueryData(sessionKey, { status: 'authenticated' });
    expect(queryClient.getQueryData(sessionKey)).toBeDefined();

    await act(async () => {
      resolveLogout?.(
        jsonResponse({ success: true, data: { loggedOut: true, tenantCode: 'pk-alpha' } })
      );
    });

    await waitFor(() => {
      expect(clearSpy).toHaveBeenCalledTimes(2);
    });
    expect(queryClient.getQueryData(sessionKey)).toBeUndefined();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });
});
