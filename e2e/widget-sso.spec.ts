import { type BrowserContext, expect, type Page, test } from '@playwright/test';

import {
  E2E_WIDGET_HOST_ORIGIN,
  type E2eServerHandle,
  signE2eWidgetSsoPayload,
  startE2eServers,
} from './support/e2e-harness';
import { installLoopbackNetworkGuard, type LoopbackNetworkGuard } from './support/network-guard';

const WIDGET_ORIGIN = 'https://nextturn.example';
const EVIL_ORIGIN = 'https://evil.example';

interface ObservedWidgetMessage {
  protocol?: string;
  type?: string;
  handshakeId?: string;
  ok?: boolean;
  sessionMode?: string | null;
  errorCode?: string | null;
  retryable?: boolean;
}

type HostBehaviorMode = 'auto' | 'retry-on-second' | 'timeout' | 'untrusted-payload-origin';

let servers: E2eServerHandle;
let networkGuard: LoopbackNetworkGuard;

test.beforeAll(async () => {
  servers = await startE2eServers();
});

test.afterAll(async () => {
  await servers?.stop();
});

test.beforeEach(async ({ context }) => {
  servers.resetState();
  await context.clearCookies();
  networkGuard = await installLoopbackNetworkGuard(context, [
    E2E_WIDGET_HOST_ORIGIN,
    WIDGET_ORIGIN,
    EVIL_ORIGIN,
  ]);
});

test.afterEach(() => {
  networkGuard?.assertNoExternalRequests();
});

interface WidgetRouteRecorder {
  sessionProbeStatuses: number[];
  logoutSessionHeaders: string[];
  logoutSetCookieHeaders: string[];
  evilWidgetResponses: Array<{ status: number; csp: string | undefined; body: string }>;
}

async function setupWidgetHostEnvironment(
  context: BrowserContext,
  page: Page,
  options: { blockThirdPartyCookies: boolean; initialMode: HostBehaviorMode }
): Promise<WidgetRouteRecorder> {
  const recorder: WidgetRouteRecorder = {
    sessionProbeStatuses: [],
    logoutSessionHeaders: [],
    logoutSetCookieHeaders: [],
    evilWidgetResponses: [],
  };

  await page.exposeFunction('signWidgetPayloadForE2e', (mode: HostBehaviorMode) => {
    return signE2eWidgetSsoPayload({
      originDomain: mode === 'untrusted-payload-origin' ? EVIL_ORIGIN : E2E_WIDGET_HOST_ORIGIN,
    });
  });

  await context.route(`${WIDGET_ORIGIN}/**`, async (route) => {
    try {
      const request = route.request();
      const requestUrl = new URL(request.url());
      const targetUrl = `${servers.baseUrl}${requestUrl.pathname}${requestUrl.search}`;

      const forwardHeaders: Record<string, string> = {
        ...request.headers(),
        'x-forwarded-host': 'nextturn.example',
        'x-forwarded-proto': 'https',
      };
      delete forwardHeaders['host'];
      delete forwardHeaders['content-length'];

      if (options.blockThirdPartyCookies) {
        delete forwardHeaders['cookie'];
      }

      if (requestUrl.pathname === '/api/widget/pk-alpha/logout') {
        const tokenHeader = request.headers()['x-nextturn-widget-session'] ?? '';
        recorder.logoutSessionHeaders.push(tokenHeader);
      }

      const method = request.method();
      const postBody = method !== 'GET' && method !== 'HEAD' ? request.postDataBuffer() : null;

      const upstream = await fetch(targetUrl, {
        method,
        headers: forwardHeaders,
        body: postBody ? new Uint8Array(postBody) : undefined,
        redirect: 'manual',
      });

      const responseHeaders: Record<string, string> = {};
      upstream.headers.forEach((value, key) => {
        const lowerKey = key.toLowerCase();
        if (
          lowerKey === 'content-encoding' ||
          lowerKey === 'content-length' ||
          lowerKey === 'transfer-encoding'
        ) {
          return;
        }
        responseHeaders[lowerKey] = value;
      });

      const rawSetCookie = upstream.headers.get('set-cookie');
      if (requestUrl.pathname === '/api/widget/pk-alpha/session') {
        recorder.sessionProbeStatuses.push(upstream.status);
      }
      if (requestUrl.pathname === '/api/widget/pk-alpha/logout' && rawSetCookie) {
        recorder.logoutSetCookieHeaders.push(rawSetCookie);
      }

      const body = Buffer.from(await upstream.arrayBuffer());

      if (
        requestUrl.pathname === '/pk-alpha/widget' &&
        request.headers()['referer']?.startsWith(EVIL_ORIGIN)
      ) {
        recorder.evilWidgetResponses.push({
          status: upstream.status,
          csp: responseHeaders['content-security-policy'],
          body: body.toString('utf8'),
        });
      }

      if (options.blockThirdPartyCookies) {
        delete responseHeaders['set-cookie'];
      }

      await route.fulfill({
        status: upstream.status,
        headers: responseHeaders,
        body,
      });
    } catch {
      // Ignore routes interrupted by navigation or test teardown.
    }
  });

  await context.route(`${E2E_WIDGET_HOST_ORIGIN}/**`, async (route) => {
    const html = `<!doctype html>
<html lang="vi">
  <head>
    <meta charset="utf-8" />
    <title>Business Host Portal</title>
  </head>
  <body>
    <main>
      <h1>Cổng khách hàng doanh nghiệp</h1>
      <iframe
        id="nextturn-widget"
        title="Đặt lịch hẹn trực tuyến"
        src="${WIDGET_ORIGIN}/pk-alpha/widget"
        referrerpolicy="strict-origin-when-cross-origin"
        style="width: 100%; min-height: 680px; border: 0;"
      ></iframe>
    </main>
    <script>
      window.__widgetMode = ${JSON.stringify(options.initialMode)};
      window.__widgetMessages = [];
      window.__readyCount = 0;

      window.setWidgetMode = function setWidgetMode(nextMode) {
        window.__widgetMode = nextMode;
      };

      window.sendWidgetLogout = function sendWidgetLogout() {
        const frame = document.getElementById('nextturn-widget');
        if (frame && frame.contentWindow) {
          frame.contentWindow.postMessage(
            { protocol: 'nextturn.widget.v1', type: 'NEXTTURN_WIDGET_LOGOUT' },
            '${WIDGET_ORIGIN}'
          );
        }
      };

      window.reloadWidgetIframe = function reloadWidgetIframe() {
        const frame = document.getElementById('nextturn-widget');
        if (frame) {
          frame.src = '${WIDGET_ORIGIN}/pk-alpha/widget?reload=' + Date.now();
        }
      };

      window.addEventListener('message', async function onWidgetMessage(event) {
        if (event.origin !== '${WIDGET_ORIGIN}') {
          return;
        }
        const data = event.data;
        if (!data || data.protocol !== 'nextturn.widget.v1') {
          return;
        }
        window.__widgetMessages.push(data);

        const isReadyOrReauth =
          data.type === 'NEXTTURN_WIDGET_READY' ||
          data.type === 'NEXTTURN_WIDGET_REAUTH_REQUIRED';

        if (!isReadyOrReauth) {
          return;
        }

        if (data.type === 'NEXTTURN_WIDGET_READY') {
          window.__readyCount += 1;
        }

        const mode = window.__widgetMode;
        if (mode === 'timeout') {
          return;
        }
        if (mode === 'retry-on-second' && window.__readyCount < 2) {
          return;
        }

        const payload = await window.signWidgetPayloadForE2e(mode);
        const frame = document.getElementById('nextturn-widget');
        if (frame && frame.contentWindow) {
          frame.contentWindow.postMessage(
            {
              protocol: 'nextturn.widget.v1',
              type: 'NEXTTURN_WIDGET_SSO_INIT',
              handshakeId: data.handshakeId,
              payload: payload,
            },
            '${WIDGET_ORIGIN}'
          );
        }
      });
    </script>
  </body>
</html>`;

    await route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: html,
    });
  });

  await context.route(`${EVIL_ORIGIN}/**`, async (route) => {
    const html = `<!doctype html>
<html lang="vi">
  <body>
    <iframe
      id="evil-widget"
      src="${WIDGET_ORIGIN}/pk-alpha/widget"
      referrerpolicy="strict-origin-when-cross-origin"
      style="width: 100%; height: 600px; border: 0;"
    ></iframe>
  </body>
</html>`;

    await route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: html,
    });
  });

  return recorder;
}

test.describe('Widget SSO Cookie-Blocked Fallback, Timers, Logout, and Recovery E2E', () => {
  test('authenticates in memory mode when third-party cookies are blocked, silently re-handshakes on iframe reload, and revokes on NEXTTURN_WIDGET_LOGOUT', async ({
    context,
    page,
  }) => {
    const recorder = await setupWidgetHostEnvironment(context, page, {
      blockThirdPartyCookies: true,
      initialMode: 'auto',
    });

    await page.goto(`${E2E_WIDGET_HOST_ORIGIN}/booking`);

    const widgetFrame = page.frameLocator('#nextturn-widget');
    await expect(widgetFrame.getByText('Khám tổng quát')).toBeVisible({ timeout: 15000 });
    await expect(widgetFrame.getByText('Phòng khám Alpha')).toBeVisible();

    await expect
      .poll(
        async () => {
          const msgs = await page.evaluate(
            () =>
              (window as unknown as { __widgetMessages: ObservedWidgetMessage[] }).__widgetMessages
          );
          return msgs.some((msg) => msg.type === 'NEXTTURN_WIDGET_AUTH_RESULT');
        },
        { timeout: 10_000 }
      )
      .toBe(true);

    const firstAuthMessages = await page.evaluate(() => {
      return (window as unknown as { __widgetMessages: ObservedWidgetMessage[] }).__widgetMessages;
    });

    const firstReady = firstAuthMessages.find((msg) => msg.type === 'NEXTTURN_WIDGET_READY');
    const firstResult = firstAuthMessages.find((msg) => msg.type === 'NEXTTURN_WIDGET_AUTH_RESULT');
    expect(firstReady?.handshakeId).toBeTruthy();
    expect(firstResult).toEqual({
      protocol: 'nextturn.widget.v1',
      type: 'NEXTTURN_WIDGET_AUTH_RESULT',
      handshakeId: firstReady?.handshakeId,
      ok: true,
      sessionMode: 'memory',
      errorCode: null,
      retryable: false,
    });
    expect(recorder.sessionProbeStatuses).toEqual([401]);

    // Zero third-party cookies and zero browser-storage token leakage
    const allCookies = await context.cookies();
    expect(allCookies.find((c) => c.name === 'nt_widget_session')).toBeUndefined();

    const iframeChild = page.frames().find((f) => f.url().startsWith(WIDGET_ORIGIN));
    expect(iframeChild).toBeDefined();
    const iframeStorageCheck = await iframeChild!.evaluate(() => ({
      localLength: window.localStorage.length,
      sessionLength: window.sessionStorage.length,
      href: window.location.href,
    }));
    expect(iframeStorageCheck.localLength).toBe(0);
    expect(iframeStorageCheck.sessionLength).toBe(0);
    expect(iframeStorageCheck.href).not.toContain('signature');
    expect(iframeStorageCheck.href).not.toContain('ephemeralToken');

    // Reload iframe while cookies remain blocked -> silent re-handshake without Email OTP
    await page.evaluate(() => {
      (window as unknown as { reloadWidgetIframe: () => void }).reloadWidgetIframe();
    });

    await expect
      .poll(async () => {
        const msgs = await page.evaluate(
          () =>
            (window as unknown as { __widgetMessages: ObservedWidgetMessage[] }).__widgetMessages
        );
        return msgs.filter((msg) => msg.type === 'NEXTTURN_WIDGET_AUTH_RESULT' && msg.ok === true)
          .length;
      })
      .toBe(2);

    await expect(widgetFrame.getByText('Khám tổng quát')).toBeVisible();
    await expect(widgetFrame.getByRole('button', { name: 'Xác thực bằng email' })).toHaveCount(0);

    const allMessagesAfterReload = await page.evaluate(
      () => (window as unknown as { __widgetMessages: ObservedWidgetMessage[] }).__widgetMessages
    );
    const readyMessages = allMessagesAfterReload.filter(
      (msg) => msg.type === 'NEXTTURN_WIDGET_READY'
    );
    expect(readyMessages).toHaveLength(2);
    expect(readyMessages[1]?.handshakeId).not.toBe(readyMessages[0]?.handshakeId);

    // Host dispatches NEXTTURN_WIDGET_LOGOUT -> BFF receives X-NextTurn-Widget-Session and revokes
    await page.evaluate(() => {
      (window as unknown as { sendWidgetLogout: () => void }).sendWidgetLogout();
    });

    await expect(widgetFrame.getByText('Đã đăng xuất phiên đặt lịch')).toBeVisible();
    await expect.poll(() => recorder.logoutSetCookieHeaders.length).toBe(1);
    expect(recorder.logoutSessionHeaders).toHaveLength(1);
    expect(recorder.logoutSessionHeaders[0]?.length).toBeGreaterThan(10);
    expect(recorder.logoutSetCookieHeaders[0]).toContain('Max-Age=0');
  });

  test('retries NEXTTURN_WIDGET_READY at 2500 ms with same handshakeId, emits WIDGET_HANDSHAKE_TIMEOUT at 8000 ms, and keeps plain-iframe Service browsing with Email OTP available', async ({
    context,
    page,
  }) => {
    test.setTimeout(30_000);

    await setupWidgetHostEnvironment(context, page, {
      blockThirdPartyCookies: true,
      initialMode: 'retry-on-second',
    });

    await page.goto(`${E2E_WIDGET_HOST_ORIGIN}/booking`);

    const widgetFrame = page.frameLocator('#nextturn-widget');
    await expect(widgetFrame.getByText('Khám tổng quát')).toBeVisible({ timeout: 10_000 });

    await expect
      .poll(
        async () => {
          const msgs = await page.evaluate(
            () =>
              (window as unknown as { __widgetMessages: ObservedWidgetMessage[] }).__widgetMessages
          );
          return msgs.filter((msg) => msg.type === 'NEXTTURN_WIDGET_READY').length;
        },
        { timeout: 10_000 }
      )
      .toBe(2);

    const retryMessages = await page.evaluate(
      () => (window as unknown as { __widgetMessages: ObservedWidgetMessage[] }).__widgetMessages
    );
    const readies = retryMessages.filter((msg) => msg.type === 'NEXTTURN_WIDGET_READY');
    expect(readies).toHaveLength(2);
    expect(readies[0]?.handshakeId).toBe(readies[1]?.handshakeId);

    // Reload with an unresponsive host: Services stay browsable and Email OTP is offered
    await page.evaluate(() => {
      (window as unknown as { __widgetMessages: ObservedWidgetMessage[] }).__widgetMessages = [];
      (window as unknown as { setWidgetMode: (m: HostBehaviorMode) => void }).setWidgetMode(
        'timeout'
      );
      (window as unknown as { reloadWidgetIframe: () => void }).reloadWidgetIframe();
    });

    await expect(widgetFrame.getByText('Khám tổng quát')).toBeVisible({ timeout: 10_000 });
    await expect(widgetFrame.getByRole('button', { name: 'Xác thực bằng email' })).toBeVisible();
    await expect(
      widgetFrame.getByRole('heading', { name: 'Không thể kết nối phiên tài khoản', exact: true })
    ).toHaveCount(0);

    await expect
      .poll(
        async () => {
          const msgs = await page.evaluate(
            () =>
              (window as unknown as { __widgetMessages: ObservedWidgetMessage[] }).__widgetMessages
          );
          const result = msgs.find((msg) => msg.type === 'NEXTTURN_WIDGET_AUTH_RESULT');
          return result
            ? { ok: result.ok, errorCode: result.errorCode, retryable: result.retryable }
            : null;
        },
        { timeout: 15_000 }
      )
      .toEqual({ ok: false, errorCode: 'WIDGET_HANDSHAKE_TIMEOUT', retryable: true });
  });

  test('blocks untrusted origins at proxy CSP/403 and renders full-card blocking error without Email OTP fallback', async ({
    context,
    page,
  }) => {
    const recorder = await setupWidgetHostEnvironment(context, page, {
      blockThirdPartyCookies: true,
      initialMode: 'untrusted-payload-origin',
    });

    // 1. Untrusted framing host receives 403 WIDGET_ORIGIN_UNTRUSTED + frame-ancestors CSP
    await page.goto(`${EVIL_ORIGIN}/embed`);
    await expect.poll(() => recorder.evilWidgetResponses.length).toBeGreaterThanOrEqual(1);

    const evilResponse = recorder.evilWidgetResponses[0];
    expect(evilResponse?.status).toBe(403);
    expect(evilResponse?.csp).toBe("frame-ancestors 'self' https://portal.business.vn");
    expect(evilResponse?.body).toContain('WIDGET_ORIGIN_UNTRUSTED');

    // 2. Client-side WIDGET_ORIGIN_UNTRUSTED renders full-card blocking error with Email OTP disabled
    await page.goto(`${E2E_WIDGET_HOST_ORIGIN}/booking`);
    const widgetFrame = page.frameLocator('#nextturn-widget');

    await expect(
      widgetFrame.getByText(
        'Trang này chưa được cấp phép nhúng tiện ích đặt lịch. Vui lòng liên hệ cơ sở để kiểm tra tên miền tích hợp.'
      )
    ).toBeVisible({ timeout: 10_000 });
    await expect(widgetFrame.getByRole('button', { name: 'Xác thực bằng email' })).toHaveCount(0);
    await expect(widgetFrame.getByRole('button', { name: 'Thử kết nối lại' })).toHaveCount(0);
  });
});
