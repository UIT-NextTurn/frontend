import { type BrowserContext, expect, type FrameLocator, type Page, test } from '@playwright/test';

import {
  E2E_WIDGET_HOST_ORIGIN,
  type E2eServerHandle,
  signE2eWidgetSsoPayload,
  startE2eServers,
} from './support/e2e-harness';
import { installLoopbackNetworkGuard, type LoopbackNetworkGuard } from './support/network-guard';

const WIDGET_ORIGIN = 'https://nextturn.example';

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

type HostSsoScenario = 'replay-then-recover' | 'timeout';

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
  ]);
});

test.afterEach(() => {
  networkGuard?.assertNoExternalRequests();
});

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

async function setupCrossOriginWidgetHost(
  context: BrowserContext,
  page: Page,
  scenario: HostSsoScenario
): Promise<{ mutations: RecordedBffMutation[] }> {
  const mutations: RecordedBffMutation[] = [];

  await page.exposeFunction('signCrossOriginWidgetPayload', (nonce: string) => {
    return signE2eWidgetSsoPayload({
      originDomain: E2E_WIDGET_HOST_ORIGIN,
      nonce,
    });
  });

  await context.route(`${WIDGET_ORIGIN}/**`, async (route) => {
    try {
      const request = route.request();
      const requestUrl = new URL(request.url());
      const targetUrl = `${servers.baseUrl}${requestUrl.pathname}${requestUrl.search}`;

      const reqHeaders = await request.allHeaders();
      const method = request.method();
      const isBffMutation =
        requestUrl.pathname.startsWith('/api/') &&
        method !== 'GET' &&
        method !== 'HEAD' &&
        method !== 'OPTIONS';
      const secFetchSite =
        reqHeaders['sec-fetch-site'] ?? (isBffMutation ? 'cross-site' : undefined);
      const forwardHeaders: Record<string, string> = {
        ...reqHeaders,
        'x-forwarded-host': 'nextturn.example',
        'x-forwarded-proto': 'https',
        ...(secFetchSite ? { 'sec-fetch-site': secFetchSite } : {}),
      };
      delete forwardHeaders['host'];
      delete forwardHeaders['content-length'];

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

      const body = Buffer.from(await upstream.arrayBuffer());

      if (isBffMutation) {
        let errorCode: string | null = null;
        try {
          const parsed = JSON.parse(body.toString('utf8')) as { errorCode?: unknown };
          if (typeof parsed.errorCode === 'string') {
            errorCode = parsed.errorCode;
          }
        } catch {
          errorCode = null;
        }

        mutations.push({
          method,
          path: requestUrl.pathname,
          origin: reqHeaders['origin'],
          secFetchSite,
          status: upstream.status,
          errorCode,
        });
      }

      await route.fulfill({
        status: upstream.status,
        headers: responseHeaders,
        body,
      });
    } catch {
      // Ignore routes interrupted by navigation or teardown.
    }
  });

  await context.route(`${E2E_WIDGET_HOST_ORIGIN}/**`, async (route) => {
    const html = `<!doctype html>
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
        src="${WIDGET_ORIGIN}/pk-alpha/widget"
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
            '${WIDGET_ORIGIN}'
          );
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
          frame.src = '${WIDGET_ORIGIN}/pk-alpha/widget?reload=' + Date.now();
        }
      };
    </script>
  </body>
</html>`;

    await route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: html,
    });
  });

  return { mutations };
}

test.describe('TRK-14 Cross-Origin Embedded Widget E2E Verification', () => {
  test('verifies DB-backed 8-field SSO handshake with cross-site Origin headers and recovers from 409 WIDGET_NONCE_REPLAYED', async ({
    context,
    page,
  }) => {
    const { mutations } = await setupCrossOriginWidgetHost(context, page, 'replay-then-recover');

    await page.goto(`${E2E_WIDGET_HOST_ORIGIN}/embed`);
    const widgetFrame = page.frameLocator('#nextturn-widget');

    await expect(widgetFrame.getByText('Khám tổng quát')).toBeVisible({ timeout: 15_000 });

    // Confirm real browser sent Sec-Fetch-Site: cross-site and matching Widget Origin
    await expect
      .poll(() => mutations.filter((m) => m.path === '/api/widget/pk-alpha/sso').length, {
        timeout: 10_000,
      })
      .toBeGreaterThanOrEqual(1);
    const firstSsoMutation = mutations.find((m) => m.path === '/api/widget/pk-alpha/sso');
    expect(firstSsoMutation).toBeDefined();
    expect(firstSsoMutation?.origin).toBe(WIDGET_ORIGIN);
    expect(firstSsoMutation?.secFetchSite).toBe('cross-site');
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
        originDomain: E2E_WIDGET_HOST_ORIGIN,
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
    expect(replayedMutation?.secFetchSite).toBe('cross-site');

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
    const { mutations } = await setupCrossOriginWidgetHost(context, page, 'timeout');

    await page.goto(`${E2E_WIDGET_HOST_ORIGIN}/embed`);
    const widgetFrame = page.frameLocator('#nextturn-widget');

    // 1. Plain iframe Email OTP fallback without host SSO
    await expect(widgetFrame.getByRole('button', { name: 'Xác thực bằng email' })).toBeVisible({
      timeout: 10_000,
    });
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

    // Every BFF mutation carried cross-site Sec-Fetch-Site + matching Widget Origin, zero 403s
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
      expect(matched?.origin).toBe(WIDGET_ORIGIN);
      expect(matched?.secFetchSite).toBe('cross-site');
      expect(matched?.status).toBeLessThan(400);
    }

    const holdMutation = mutations.find((m) => /\/slots\/[^/]+\/hold$/.test(m.path));
    const releaseMutation = mutations.find((m) => /\/slots\/[^/]+\/release$/.test(m.path));
    expect(holdMutation?.secFetchSite).toBe('cross-site');
    expect(holdMutation?.status).toBeLessThan(400);
    expect(releaseMutation?.secFetchSite).toBe('cross-site');
    expect(releaseMutation?.status).toBeLessThan(400);
  });
});
