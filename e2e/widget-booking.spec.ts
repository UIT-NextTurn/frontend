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
  tenantSlug?: string;
  appointmentCode?: string;
  serviceName?: string;
  workDate?: string;
  slotStart?: string;
  slotEnd?: string;
  status?: string;
  height?: number;
  [key: string]: unknown;
}

type BookingHostMode = 'email-only' | 'phone-only' | 'timeout';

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

async function setupWidgetBookingHost(
  context: BrowserContext,
  page: Page,
  options: {
    blockThirdPartyCookies: boolean;
    mode: BookingHostMode;
    throwStorageSecurityError?: boolean;
  }
): Promise<{
  confirmationCspHeaders: string[];
  sessionProbeStatuses: number[];
  widgetSessionFallbackPaths: string[];
}> {
  const confirmationCspHeaders: string[] = [];
  const sessionProbeStatuses: number[] = [];
  const widgetSessionFallbackPaths: string[] = [];

  if (options.throwStorageSecurityError) {
    await context.addInitScript(() => {
      if (window.location.origin === 'https://nextturn.example') {
        const throwSecErr = () => {
          throw new DOMException('Storage blocked in third-party iframe', 'SecurityError');
        };
        Object.defineProperty(window, 'localStorage', {
          configurable: true,
          get: throwSecErr,
        });
        Object.defineProperty(window, 'sessionStorage', {
          configurable: true,
          get: throwSecErr,
        });
      }
    });
  }

  await page.exposeFunction('signBookingSsoPayloadForE2e', (mode: BookingHostMode) => {
    if (mode === 'phone-only') {
      return signE2eWidgetSsoPayload({
        email: '',
        phoneNumber: '0901234567',
        fullName: 'Nguyễn Văn Khách',
      });
    }
    return signE2eWidgetSsoPayload({
      email: 'khach.widget@example.com',
      phoneNumber: '',
      fullName: 'Nguyễn Văn Khách',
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

      if (request.headers()['x-nextturn-widget-session']) {
        widgetSessionFallbackPaths.push(requestUrl.pathname);
      }

      const method = request.method();
      const postBody = method !== 'GET' && method !== 'HEAD' ? request.postDataBuffer() : null;

      const upstream = await fetch(targetUrl, {
        method,
        headers: forwardHeaders,
        body: postBody ? new Uint8Array(postBody) : undefined,
        redirect: 'manual',
      });

      if (requestUrl.pathname === '/api/widget/pk-alpha/session') {
        sessionProbeStatuses.push(upstream.status);
      }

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

      if (
        /^\/pk-alpha\/appointments\/APT-/.test(requestUrl.pathname) &&
        responseHeaders['content-security-policy']
      ) {
        confirmationCspHeaders.push(responseHeaders['content-security-policy']);
      }

      if (options.blockThirdPartyCookies) {
        delete responseHeaders['set-cookie'];
      }

      const body = Buffer.from(await upstream.arrayBuffer());
      await route.fulfill({
        status: upstream.status,
        headers: responseHeaders,
        body,
      });
    } catch {
      // Ignore routes interrupted by teardown.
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
        style="width: 100%; min-height: 760px; border: 0;"
      ></iframe>
    </main>
    <script>
      window.__widgetMode = ${JSON.stringify(options.mode)};
      window.__widgetMessages = [];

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

        if (window.__widgetMode === 'timeout') {
          return;
        }

        const payload = await window.signBookingSsoPayloadForE2e(window.__widgetMode);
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

  return { confirmationCspHeaders, sessionProbeStatuses, widgetSessionFallbackPaths };
}

test.describe('Widget In-Iframe Booking Flow, Cookie-Safe Ledger, and Completion Event E2E', () => {
  test('completes full Appointment creation, QR reveal, and cancel in cookie-blocked iframe and emits NEXTTURN_WIDGET_BOOKING_COMPLETED', async ({
    context,
    page,
  }) => {
    const tomorrowIso = getTomorrowIsoUtc();
    const { confirmationCspHeaders, sessionProbeStatuses, widgetSessionFallbackPaths } =
      await setupWidgetBookingHost(context, page, {
        blockThirdPartyCookies: true,
        mode: 'email-only',
      });

    await page.goto(`${E2E_WIDGET_HOST_ORIGIN}/booking`);
    const widgetFrame = page.frameLocator('#nextturn-widget');

    await widgetFrame.getByRole('button', { name: 'Đặt lịch hẹn cho Khám tổng quát' }).click();

    await selectBookingDate(widgetFrame, tomorrowIso);

    await widgetFrame.getByRole('button', { name: /09:00 - 09:30/ }).click();

    const emailInput = widgetFrame.getByLabel('Email xác nhận');
    await expect(emailInput).toHaveAttribute('readonly', '');
    await expect(emailInput).toHaveValue('khach.widget@example.com');

    await widgetFrame.getByLabel('Họ và tên').fill('Nguyễn Văn Khách');
    await widgetFrame.getByLabel('Số điện thoại liên hệ').fill('0901234567');
    await widgetFrame.getByLabel('Nhập lại số điện thoại').fill('0901234567');
    await widgetFrame
      .getByRole('checkbox', {
        name: /Tôi xác nhận số điện thoại này dùng để liên hệ và tra cứu lịch hẹn/i,
      })
      .click();
    await widgetFrame.getByRole('button', { name: 'Xác nhận đặt hẹn' }).click();

    await expect(widgetFrame.getByText('APT-20261220-0001').first()).toBeVisible({
      timeout: 15_000,
    });
    await expect(widgetFrame.getByText('Đặt lịch thành công')).toBeVisible();
    await expect(widgetFrame.getByRole('link', { name: 'Tra cứu lịch hẹn khác' })).toHaveCount(0);
    await expect(widgetFrame.getByRole('button', { name: 'Đặt lịch hẹn khác' })).toBeVisible();
    await expect(widgetFrame.getByRole('button', { name: 'Xem danh sách dịch vụ' })).toBeVisible();

    // Top-level host URL never changed; iframe stayed mounted on /pk-alpha/widget
    expect(page.url()).toBe(`${E2E_WIDGET_HOST_ORIGIN}/booking`);
    const iframeChild = page.frames().find((f) => f.url().startsWith(WIDGET_ORIGIN));
    expect(iframeChild?.url()).toContain('/pk-alpha/widget');

    // Verify Host received NEXTTURN_WIDGET_BOOKING_COMPLETED with strictly public summary fields
    const hostMessages = await page.evaluate(
      () => (window as unknown as { __widgetMessages: ObservedWidgetMessage[] }).__widgetMessages
    );
    const completed = hostMessages.find((m) => m.type === 'NEXTTURN_WIDGET_BOOKING_COMPLETED');
    expect(completed).toEqual({
      protocol: 'nextturn.widget.v1',
      type: 'NEXTTURN_WIDGET_BOOKING_COMPLETED',
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261220-0001',
      serviceName: 'Khám tổng quát',
      workDate: tomorrowIso,
      slotStart: '09:00:00',
      slotEnd: '09:30:00',
      status: 'CONFIRMED',
    });
    expect(completed).not.toHaveProperty('appointmentId');
    expect(completed).not.toHaveProperty('qrToken');
    expect(completed).not.toHaveProperty('phone');
    expect(completed).not.toHaveProperty('email');
    expect(completed).not.toHaveProperty('customerPhoneMasked');

    // Direct confirmation route inside iframe still serves matching frame-ancestors CSP
    const directNavRes = await iframeChild!.evaluate(async () => {
      const res = await fetch('/pk-alpha/appointments/APT-20261220-0001?presentation=widget', {
        credentials: 'include',
      });
      return res.status;
    });
    expect(directNavRes).toBe(200);
    expect(
      confirmationCspHeaders.some((csp) =>
        csp.includes("frame-ancestors 'self' https://portal.business.vn")
      )
    ).toBe(true);

    // QR reveal & Cancel work inside the cookie-blocked iframe via closure-only X-NextTurn-Widget-Session
    expect(sessionProbeStatuses).toEqual([401]);
    expect(
      widgetSessionFallbackPaths.some((path) => path.includes('/api/public/pk-alpha/appointments'))
    ).toBe(true);
    await widgetFrame.getByRole('button', { name: 'Xác minh để hiện mã' }).click();
    await expect(widgetFrame.getByTestId('appointment-qr-token')).toHaveText('qr-e2e-0001');

    await widgetFrame.getByRole('button', { name: 'Hủy lịch hẹn' }).click();
    await widgetFrame.getByRole('button', { name: 'Xác nhận hủy lịch' }).click();
    await expect(widgetFrame.getByText('Đã hủy lịch hẹn thành công.')).toBeVisible();

    // Post-cancellation recovery action returns to Service discovery in-place
    await widgetFrame.getByRole('button', { name: 'Đặt lịch hẹn khác' }).click();
    await expect(
      widgetFrame.getByRole('button', { name: 'Đặt lịch hẹn cho Khám tổng quát' })
    ).toBeVisible();
  });

  test('locks asserted phone and requires editable customerEmail for phone-only Widget SSO while surviving localStorage SecurityError', async ({
    context,
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const tomorrowIso = getTomorrowIsoUtc();
    await setupWidgetBookingHost(context, page, {
      blockThirdPartyCookies: true,
      mode: 'phone-only',
      throwStorageSecurityError: true,
    });

    await page.goto(`${E2E_WIDGET_HOST_ORIGIN}/booking`);
    const widgetFrame = page.frameLocator('#nextturn-widget');

    await widgetFrame.getByRole('button', { name: 'Đặt lịch hẹn cho Khám tổng quát' }).click();
    await selectBookingDate(widgetFrame, tomorrowIso);
    await widgetFrame.getByRole('button', { name: /09:00 - 09:30/ }).click();

    const phoneInput = widgetFrame.getByLabel('Số điện thoại liên hệ');
    await expect(phoneInput).toHaveAttribute('readonly', '');
    await expect(phoneInput).toHaveValue('0901234567');

    const emailInput = widgetFrame.getByLabel('Email xác nhận');
    await expect(emailInput).not.toHaveAttribute('readonly', '');
    await emailInput.fill('customer.email@example.vn');

    await widgetFrame.getByRole('button', { name: 'Xác nhận đặt hẹn' }).click();

    await expect(widgetFrame.getByText('APT-20261220-0001').first()).toBeVisible({
      timeout: 15_000,
    });
    expect(pageErrors).toEqual([]);
  });

  test('browses Services and enters TRK-03 Email OTP booking flow inside a plain iframe without waiting for host SSO timeout', async ({
    context,
    page,
  }) => {
    test.setTimeout(30_000);
    const tomorrowIso = getTomorrowIsoUtc();

    await setupWidgetBookingHost(context, page, {
      blockThirdPartyCookies: false,
      mode: 'timeout',
    });

    await page.goto(`${E2E_WIDGET_HOST_ORIGIN}/booking`);
    const widgetFrame = page.frameLocator('#nextturn-widget');

    await expect(
      widgetFrame.getByRole('heading', { level: 1, name: 'Chọn dịch vụ đặt hẹn' })
    ).toBeVisible({ timeout: 10_000 });
    await expect(
      widgetFrame.getByRole('button', { name: 'Đặt lịch hẹn cho Khám tổng quát' })
    ).toBeVisible();
    await expect(
      widgetFrame.getByRole('heading', { name: 'Không thể kết nối phiên tài khoản', exact: true })
    ).toHaveCount(0);

    await widgetFrame.getByRole('button', { name: 'Xác thực bằng email' }).click();
    await widgetFrame.getByLabel('Email nhận mã').fill('otp.fallback@example.vn');
    await widgetFrame.getByRole('button', { name: 'Gửi mã xác minh' }).click();

    await widgetFrame.getByLabel('Mã xác minh (6 chữ số)').fill('123456');
    await widgetFrame.getByRole('button', { name: 'Xác nhận mã' }).click();

    await widgetFrame.getByRole('button', { name: 'Đặt lịch hẹn cho Khám tổng quát' }).click();
    await selectBookingDate(widgetFrame, tomorrowIso);
    await widgetFrame.getByRole('button', { name: /09:00 - 09:30/ }).click();

    const emailInput = widgetFrame.getByLabel('Email xác nhận');
    await expect(emailInput).toHaveAttribute('readonly', '');
    await expect(emailInput).toHaveValue('otp.fallback@example.vn');
  });
});
