import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { type BrowserContext, expect, type FrameLocator, type Page, test } from '@playwright/test';

import {
  type E2eServerHandle,
  signE2eWidgetSsoPayload,
  startE2eServers,
} from './support/e2e-harness';
import { installLoopbackNetworkGuard, type LoopbackNetworkGuard } from './support/network-guard';

interface ObservedWidgetMessage {
  protocol?: string;
  type?: string;
  handshakeId?: string;
  ok?: boolean;
  sessionMode?: string | null;
  errorCode?: string | null;
  retryable?: boolean;
  [key: string]: unknown;
}

interface RecordedBffMutation {
  method: string;
  path: string;
  origin: string | undefined;
  secFetchSite: string | undefined;
  status: number;
  errorCode: string | null;
}

interface ObservedWidgetDocumentRequest {
  path: string;
  origin: string | undefined;
  referer: string | undefined;
  secFetchSite: string | undefined;
}

type HostSsoScenario = 'replay-then-recover' | 'timeout';

let servers: E2eServerHandle;
let hostServer: http.Server;
let hostOrigin: string;
let widgetOrigin: string;
let networkGuard: LoopbackNetworkGuard;

test.beforeAll(async () => {
  servers = await startE2eServers();
  widgetOrigin = servers.baseUrl;

  hostServer = http.createServer((request, response) => {
    const requestUrl = new URL(request.url ?? '/', 'http://localhost');
    if (requestUrl.pathname !== '/embed') {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Not found');
      return;
    }

    const scenario: HostSsoScenario =
      requestUrl.searchParams.get('scenario') === 'timeout' ? 'timeout' : 'replay-then-recover';
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end(buildHostPageHtml(scenario));
  });

  await new Promise<void>((resolve, reject) => {
    hostServer.on('error', reject);
    hostServer.listen(0, () => resolve());
  });
  const hostAddress = hostServer.address() as AddressInfo;
  hostOrigin = `http://localhost:${hostAddress.port}`;
});

test.afterAll(async () => {
  await servers?.stop();
  await new Promise<void>((resolve) => {
    if (!hostServer?.listening) {
      resolve();
      return;
    }
    hostServer.close(() => resolve());
  });
});

test.beforeEach(async ({ context }) => {
  servers.resetState();
  registerCrossOriginHostOrigin();
  await context.clearCookies();
  networkGuard = await installLoopbackNetworkGuard(context);
});

test.afterEach(() => {
  networkGuard?.assertNoExternalRequests();
});

function registerCrossOriginHostOrigin(): void {
  const config = servers.state.widgetConfigs.get('pk-alpha');
  if (!config) {
    throw new Error('Missing pk-alpha widget config in mock backend state.');
  }
  config.domains = [
    {
      id: 'dom-cross-origin-host',
      domainName: hostOrigin,
      normalizedOrigin: hostOrigin,
      createdAt: new Date().toISOString(),
    },
  ];
}

function buildHostPageHtml(scenario: HostSsoScenario): string {
  return `<!doctype html>
<html lang="vi">
  <head>
    <meta charset="utf-8" />
    <title>Cross-Origin Business Portal</title>
  </head>
  <body>
    <main>
      <h1>Cổng đối tác nhúng Widget</h1>
      <iframe
        id="nextturn-widget"
        title="Đặt lịch hẹn trực tuyến"
        src="${widgetOrigin}/pk-alpha/widget"
        referrerpolicy="strict-origin-when-cross-origin"
        style="width: 100%; min-height: 760px; border: 0;"
      ></iframe>
    </main>
    <script>
      window.__scenario = ${JSON.stringify(scenario)};
      window.__widgetMessages = [];
      window.__readyCount = 0;

      window.sendManualSsoInit = async function sendManualSsoInit(nonce, handshakeId) {
        const payload = await window.signCrossOriginWidgetPayload(nonce);
        const frame = document.getElementById('nextturn-widget');
        if (frame && frame.contentWindow) {
          frame.contentWindow.postMessage(
            {
              protocol: 'nextturn.widget.v1',
              type: 'NEXTTURN_WIDGET_SSO_INIT',
              handshakeId: handshakeId,
              payload: payload,
            },
            '${widgetOrigin}'
          );
        }
      };

      window.addEventListener('message', async function onWidgetMessage(event) {
        if (event.origin !== '${widgetOrigin}') {
          return;
        }
        const data = event.data;
        if (!data || data.protocol !== 'nextturn.widget.v1') {
          return;
        }
        window.__widgetMessages.push(data);

        if (
          data.type !== 'NEXTTURN_WIDGET_READY' &&
          data.type !== 'NEXTTURN_WIDGET_REAUTH_REQUIRED'
        ) {
          return;
        }

        if (window.__scenario === 'timeout') {
          return;
        }

        if (data.type === 'NEXTTURN_WIDGET_READY') {
          window.__readyCount += 1;
          if (window.__readyCount === 1) {
            await window.sendManualSsoInit('nonce-replay-e2e-1', data.handshakeId);
          } else if (window.__readyCount === 2) {
            await window.sendManualSsoInit('nonce-replay-e2e-1', data.handshakeId);
          } else {
            await window.sendManualSsoInit('nonce-fresh-e2e-2', data.handshakeId);
          }
        }
      });

      window.reloadWidgetIframe = function reloadWidgetIframe() {
        const frame = document.getElementById('nextturn-widget');
        if (frame) {
          frame.src = '${widgetOrigin}/pk-alpha/widget?reload=' + Date.now();
        }
      };
    </script>
  </body>
</html>`;
}

function getTomorrowIsoUtc(): string {
  return new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

async function selectBookingDate(widgetFrame: FrameLocator, targetIso: string): Promise<void> {
  const dateSection = widgetFrame.getByRole('region', { name: 'Chọn ngày hẹn' });
  await expect(dateSection).toBeVisible({ timeout: 15_000 });
  await expect(widgetFrame.getByText('Đang kiểm tra ngày còn khung giờ trống...')).toHaveCount(0, {
    timeout: 15_000,
  });

  const dateButton = dateSection.getByRole('button', { name: new RegExp(targetIso) });
  if ((await dateButton.count()) === 0) {
    const nextMonthBtn = widgetFrame.getByRole('button', { name: /Tháng sau/i });
    if ((await nextMonthBtn.count()) > 0 && (await nextMonthBtn.isEnabled())) {
      await nextMonthBtn.click();
      await expect(widgetFrame.getByText('Đang kiểm tra ngày còn khung giờ trống...')).toHaveCount(
        0,
        { timeout: 15_000 }
      );
    }
  }
  await expect(dateButton).toBeEnabled({ timeout: 15_000 });
  await dateButton.click();
}

function getHeader(headers: Record<string, string>, name: string): string | undefined {
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) {
      return value;
    }
  }
  return undefined;
}

/**
 * Observes real Chromium request headers through the DevTools Protocol
 * (`Network.requestWillBeSentExtraInfo`) and response status/bodies through
 * Chromium network events. Nothing is intercepted or mutated. The host page is
 * served from `http://localhost:<port>` while the Next.js BFF runs on
 * `http://127.0.0.1:<port>`, so the iframe document load is a genuine
 * cross-site request and all BFF mutations carry real browser headers.
 */
async function setupCrossOriginWidgetHost(
  context: BrowserContext,
  page: Page,
  scenario: HostSsoScenario
): Promise<{
  mutations: RecordedBffMutation[];
  widgetDocumentRequests: ObservedWidgetDocumentRequest[];
}> {
  const mutations: RecordedBffMutation[] = [];
  const widgetDocumentRequests: ObservedWidgetDocumentRequest[] = [];

  await page.exposeFunction('signCrossOriginWidgetPayload', (nonce: string) => {
    return signE2eWidgetSsoPayload({
      originDomain: hostOrigin,
      nonce,
    });
  });

  const cdpSession = await context.newCDPSession(page);
  await cdpSession.send('Network.enable');

  const requestDetails = new Map<string, { method?: string; path?: string; origin?: string }>();
  const requestHeadersById = new Map<string, Record<string, string>>();
  const responseStatusById = new Map<string, number>();
  const documentRequestIds = new Set<string>();
  const mutationRequestIds = new Set<string>();

  function maybeRecordDocumentRequest(requestId: string): void {
    const details = requestDetails.get(requestId);
    const headers = requestHeadersById.get(requestId);
    if (
      !details ||
      !headers ||
      details.origin !== widgetOrigin ||
      details.method !== 'GET' ||
      details.path !== '/pk-alpha/widget' ||
      documentRequestIds.has(requestId)
    ) {
      return;
    }
    documentRequestIds.add(requestId);
    widgetDocumentRequests.push({
      path: details.path,
      origin: getHeader(headers, 'origin'),
      referer: getHeader(headers, 'referer'),
      secFetchSite: getHeader(headers, 'sec-fetch-site'),
    });
  }

  cdpSession.on('Network.requestWillBeSent', (event) => {
    let requestUrl: URL;
    try {
      requestUrl = new URL(event.request.url);
    } catch {
      return;
    }
    requestDetails.set(event.requestId, {
      method: event.request.method,
      path: requestUrl.pathname,
      origin: requestUrl.origin,
    });
    maybeRecordDocumentRequest(event.requestId);
  });

  cdpSession.on('Network.requestWillBeSentExtraInfo', (event) => {
    requestHeadersById.set(event.requestId, event.headers);
    maybeRecordDocumentRequest(event.requestId);
  });

  cdpSession.on('Network.responseReceived', (event) => {
    responseStatusById.set(event.requestId, event.response.status);
  });

  cdpSession.on('Network.loadingFinished', (event) => {
    const requestId = event.requestId;
    const details = requestDetails.get(requestId);
    const headers = requestHeadersById.get(requestId);
    if (
      !details ||
      !headers ||
      details.origin !== widgetOrigin ||
      !details.path ||
      !details.path.startsWith('/api/') ||
      !details.method ||
      details.method === 'GET' ||
      details.method === 'HEAD' ||
      details.method === 'OPTIONS' ||
      mutationRequestIds.has(requestId)
    ) {
      return;
    }
    mutationRequestIds.add(requestId);
    const method = details.method;
    const path = details.path;
    const status = responseStatusById.get(requestId) ?? 0;

    void cdpSession
      .send('Network.getResponseBody', { requestId })
      .then(({ body, base64Encoded }) => {
        const text = base64Encoded ? Buffer.from(body, 'base64').toString('utf8') : body;
        let errorCode: string | null = null;
        try {
          const parsed = JSON.parse(text) as { errorCode?: unknown };
          if (typeof parsed.errorCode === 'string') {
            errorCode = parsed.errorCode;
          }
        } catch {
          errorCode = null;
        }
        mutations.push({
          method,
          path,
          origin: getHeader(headers, 'origin'),
          secFetchSite: getHeader(headers, 'sec-fetch-site'),
          status,
          errorCode,
        });
      })
      .catch(() => {
        mutations.push({
          method,
          path,
          origin: getHeader(headers, 'origin'),
          secFetchSite: getHeader(headers, 'sec-fetch-site'),
          status,
          errorCode: null,
        });
      });
  });

  await page.goto(`${hostOrigin}/embed?scenario=${encodeURIComponent(scenario)}`);
  return { mutations, widgetDocumentRequests };
}

test.describe('TRK-14 Cross-Origin Embedded Widget E2E Verification', () => {
  test('verifies DB-backed 8-field SSO handshake with cross-site Origin headers and recovers from 409 WIDGET_NONCE_REPLAYED', async ({
    context,
    page,
  }) => {
    const { mutations, widgetDocumentRequests } = await setupCrossOriginWidgetHost(
      context,
      page,
      'replay-then-recover'
    );
    const widgetFrame = page.frameLocator('#nextturn-widget');

    await expect(widgetFrame.getByText('Khám tổng quát')).toBeVisible({ timeout: 15_000 });

    // Confirm Chromium sent its genuine cross-site header on the embedded document load.
    await expect
      .poll(() => widgetDocumentRequests.length, { timeout: 10_000 })
      .toBeGreaterThanOrEqual(1);
    const firstWidgetDocumentRequest = widgetDocumentRequests[0];
    expect(firstWidgetDocumentRequest).toBeDefined();
    expect(firstWidgetDocumentRequest?.secFetchSite).toBe('cross-site');
    expect(firstWidgetDocumentRequest?.origin).toBeUndefined();
    expect(firstWidgetDocumentRequest?.referer).toBeDefined();
    expect(new URL(firstWidgetDocumentRequest?.referer ?? '').origin).toBe(hostOrigin);

    // Confirm real browser sent matching Origin and genuine Sec-Fetch-Site on the BFF mutation.
    await expect
      .poll(() => mutations.filter((m) => m.path === '/api/widget/pk-alpha/sso').length, {
        timeout: 10_000,
      })
      .toBeGreaterThanOrEqual(1);
    const firstSsoMutation = mutations.find((m) => m.path === '/api/widget/pk-alpha/sso');
    expect(firstSsoMutation).toBeDefined();
    expect(firstSsoMutation?.origin).toBe(widgetOrigin);
    expect(firstSsoMutation?.secFetchSite).toBe('same-origin');
    expect(firstSsoMutation?.status).toBe(200);

    // Confirm mock backend received all 8 fields + signature verbatim
    expect(servers.state.widgetSsoPayloads).toHaveLength(1);
    const forwardedPayload = servers.state.widgetSsoPayloads[0];
    expect(forwardedPayload).toEqual(
      expect.objectContaining({
        widgetApiKey: expect.any(String),
        externalMemberId: 'MEM-E2E-1',
        email: 'khach.widget@example.com',
        phoneNumber: '0901234567',
        fullName: 'Nguyễn Văn Khách',
        timestamp: expect.any(Number),
        originDomain: hostOrigin,
        nonce: 'nonce-replay-e2e-1',
        signature: expect.stringMatching(/^[0-9a-f]{64}$/),
      })
    );

    // Replay same nonce -> backend 409 AUTH_024 -> BFF 409 WIDGET_NONCE_REPLAYED (retryable)
    await page.evaluate(() => {
      (window as unknown as { reloadWidgetIframe: () => void }).reloadWidgetIframe();
    });

    await expect
      .poll(
        () =>
          mutations.filter((m) => m.path === '/api/widget/pk-alpha/sso' && m.status === 409).length
      )
      .toBe(1);

    const replayedMutation = mutations.find(
      (m) => m.path === '/api/widget/pk-alpha/sso' && m.status === 409
    );
    expect(replayedMutation?.errorCode).toBe('WIDGET_NONCE_REPLAYED');
    expect(replayedMutation?.origin).toBe(widgetOrigin);
    expect(replayedMutation?.secFetchSite).toBe('same-origin');

    // The iframe reload itself is also a genuine cross-site document navigation.
    await expect
      .poll(() => widgetDocumentRequests.filter((r) => r.secFetchSite === 'cross-site').length, {
        timeout: 10_000,
      })
      .toBeGreaterThanOrEqual(2);
    expect(widgetDocumentRequests.every((r) => r.secFetchSite === 'cross-site')).toBe(true);

    await expect
      .poll(async () => {
        const msgs = await page.evaluate(
          () =>
            (window as unknown as { __widgetMessages: ObservedWidgetMessage[] }).__widgetMessages
        );
        return msgs.some(
          (m) =>
            m.type === 'NEXTTURN_WIDGET_AUTH_RESULT' &&
            m.ok === false &&
            m.errorCode === 'WIDGET_NONCE_REPLAYED' &&
            m.retryable === true
        );
      })
      .toBe(true);

    // Retry with fresh nonce -> recovers to ok: true
    await page.evaluate(() => {
      (window as unknown as { reloadWidgetIframe: () => void }).reloadWidgetIframe();
    });

    await expect
      .poll(
        () =>
          mutations.filter((m) => m.path === '/api/widget/pk-alpha/sso' && m.status === 200).length
      )
      .toBe(2);

    await expect(widgetFrame.getByText('Khám tổng quát')).toBeVisible({ timeout: 15_000 });

    // No 403 SYS_009 or 403 WIDGET_ORIGIN_UNTRUSTED anywhere
    expect(
      mutations.filter(
        (m) =>
          m.status === 403 &&
          (m.errorCode === 'SYS_009' || m.errorCode === 'WIDGET_ORIGIN_UNTRUSTED')
      )
    ).toEqual([]);
  });

  test('completes plain-iframe Email OTP fallback, Slot Holding and release, and Delegated Booking Appointment creation cross-origin', async ({
    context,
    page,
  }) => {
    test.setTimeout(45_000);
    const tomorrowIso = getTomorrowIsoUtc();
    const { mutations, widgetDocumentRequests } = await setupCrossOriginWidgetHost(
      context,
      page,
      'timeout'
    );
    const widgetFrame = page.frameLocator('#nextturn-widget');

    // 1. Plain iframe Email OTP fallback without host SSO
    await expect(widgetFrame.getByRole('button', { name: 'Xác thực bằng email' })).toBeVisible({
      timeout: 10_000,
    });
    await expect
      .poll(() => widgetDocumentRequests.length, { timeout: 10_000 })
      .toBeGreaterThanOrEqual(1);
    expect(widgetDocumentRequests[0]?.secFetchSite).toBe('cross-site');
    expect(new URL(widgetDocumentRequests[0]?.referer ?? '').origin).toBe(hostOrigin);

    await widgetFrame.getByRole('button', { name: 'Xác thực bằng email' }).click();
    await widgetFrame.getByLabel('Email nhận mã').fill('sender.crossorigin@example.vn');
    await widgetFrame.getByRole('button', { name: 'Gửi mã xác minh' }).click();
    await widgetFrame.getByLabel('Mã xác minh (6 chữ số)').fill('123456');
    await widgetFrame.getByRole('button', { name: 'Xác nhận mã' }).click();

    await widgetFrame.getByRole('button', { name: 'Đặt lịch hẹn cho Khám tổng quát' }).click();
    await selectBookingDate(widgetFrame, tomorrowIso);

    // 2. Time Slot holding and release
    await widgetFrame.getByRole('button', { name: /09:00 - 09:30/ }).click();
    await expect(widgetFrame.getByRole('button', { name: 'Hủy giữ chỗ' })).toBeVisible({
      timeout: 15_000,
    });
    await widgetFrame.getByRole('button', { name: 'Hủy giữ chỗ' }).click();

    await expect.poll(() => servers.state.releaseCalls.length).toBeGreaterThanOrEqual(1);

    // 3. Delegated Booking (Đặt cho người khác) + Appointment creation
    const delegatedSwitch = widgetFrame.getByRole('switch', { name: /Đặt cho người khác/i });
    await expect(delegatedSwitch).toBeVisible({ timeout: 15_000 });
    await delegatedSwitch.click();

    await widgetFrame.getByRole('button', { name: /10:00 - 10:30/ }).click();
    await widgetFrame.getByLabel('Email nhận mã').fill('recipient.crossorigin@example.vn');
    await widgetFrame.getByRole('button', { name: 'Gửi mã xác minh' }).click();
    await widgetFrame.getByLabel('Mã xác minh (6 chữ số)').fill('654321');
    await widgetFrame.getByRole('button', { name: 'Xác nhận mã' }).click();

    await expect(widgetFrame.getByLabel('Email xác nhận')).toHaveValue(
      'recipient.crossorigin@example.vn',
      { timeout: 15_000 }
    );
    await widgetFrame.getByLabel('Họ và tên').fill('Trần Thị Người Nhận');
    await widgetFrame.getByLabel('Số điện thoại liên hệ').fill('0912345678');
    await widgetFrame.getByLabel('Nhập lại số điện thoại').fill('0912345678');
    await widgetFrame
      .getByRole('checkbox', {
        name: /Tôi xác nhận số điện thoại này dùng để liên hệ và tra cứu lịch hẹn/i,
      })
      .click();
    await widgetFrame.getByRole('button', { name: 'Xác nhận đặt hẹn' }).click();

    await expect(widgetFrame.getByText('APT-20261220-0001').first()).toBeVisible({
      timeout: 15_000,
    });
    expect(servers.state.createAppointmentCalls).toHaveLength(1);
    expect(servers.state.createAppointmentCalls[0]?.customerEmail).toBe(
      'recipient.crossorigin@example.vn'
    );

    // Every BFF mutation carried the genuine browser Origin + Sec-Fetch-Site headers, zero 403s
    const forbidden = mutations.filter(
      (m) =>
        m.status === 403 && (m.errorCode === 'SYS_009' || m.errorCode === 'WIDGET_ORIGIN_UNTRUSTED')
    );
    expect(forbidden).toEqual([]);

    const keyPaths = [
      '/api/auth/customer/otp/send',
      '/api/auth/customer/otp/verify',
      '/api/auth/customer/booking-contact/otp/verify',
      '/api/public/pk-alpha/appointments',
    ];
    for (const keyPath of keyPaths) {
      const matched = mutations.find((m) => m.path === keyPath);
      expect(matched, `Expected mutation for ${keyPath}`).toBeDefined();
      expect(matched?.origin).toBe(widgetOrigin);
      expect(matched?.secFetchSite).toBe('same-origin');
      expect(matched?.status).toBeLessThan(400);
    }

    const holdMutation = mutations.find((m) => /\/slots\/[^/]+\/hold$/.test(m.path));
    const releaseMutation = mutations.find((m) => /\/slots\/[^/]+\/release$/.test(m.path));
    expect(holdMutation?.origin).toBe(widgetOrigin);
    expect(holdMutation?.secFetchSite).toBe('same-origin');
    expect(holdMutation?.status).toBeLessThan(400);
    expect(releaseMutation?.origin).toBe(widgetOrigin);
    expect(releaseMutation?.secFetchSite).toBe('same-origin');
    expect(releaseMutation?.status).toBeLessThan(400);
  });
});
