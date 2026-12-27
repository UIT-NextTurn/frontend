import { type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';

import {
  E2E_WIDGET_HOST_ORIGIN,
  type E2eServerHandle,
  type MockAppointmentRecord,
  signE2eWidgetSsoPayload,
  startE2eServers,
} from './support/e2e-harness';
import {
  type CounterMockState,
  createCounterMockState,
  createMockCounterRoutes,
  resetCounterMockState,
} from './support/mock-counter-routes';
import {
  createMockPlatformRoutes,
  createPlatformMockState,
  type PlatformMockState,
  resetPlatformMockState,
} from './support/mock-platform-routes';
import { installLoopbackNetworkGuard, type LoopbackNetworkGuard } from './support/network-guard';

const WIDGET_ORIGIN = 'https://nextturn.example';
const CAPTURE_SCREENSHOTS = process.env.CAPTURE_PR_SCREENSHOTS === '1';

const CUSTOM_TENANT_BRANDING = {
  'pk-alpha': {
    brand: '#8B1E3F',
    contrast: '#FFFFFF',
  },
  'pk-sun': {
    brand: '#FACC15',
    contrast: '#13221D',
  },
};

let servers: E2eServerHandle;
let platformState: PlatformMockState;
let counterState: CounterMockState;
let networkGuard: LoopbackNetworkGuard;

function getTomorrowIsoUtc(): string {
  return new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

async function selectCalendarDate(page: Page, targetIso: string): Promise<void> {
  const dateSection = page.getByRole('region', { name: 'Chọn ngày hẹn' });
  await expect(dateSection).toBeVisible({ timeout: 15_000 });
  const loadingText = page.getByText('Đang kiểm tra ngày còn khung giờ trống...');
  await expect(loadingText).toHaveCount(0, { timeout: 15_000 });

  const targetButton = dateSection.getByRole('button', { name: new RegExp(targetIso) });
  if ((await targetButton.count()) === 0) {
    await dateSection.getByRole('button', { name: 'Tháng sau' }).click();
    await expect(loadingText).toHaveCount(0, { timeout: 15_000 });
  }
  await expect(targetButton).toBeEnabled({ timeout: 15_000 });
  await targetButton.click();
}

async function readDialogThemeAudit(dialog: Locator) {
  return dialog.evaluate((el) => {
    const style = window.getComputedStyle(el);
    const portalRoot = el.closest('[data-customer-portal-root]');
    const themeRoot = el.closest('[data-tenant-theme="customer"]');
    const tenantRoot = el.closest('[data-tenant-slug]');

    return {
      isDirectBodyChild: el.parentElement === document.body,
      insidePortalRoot: Boolean(portalRoot),
      insideThemeRoot: Boolean(themeRoot),
      tenantSlug: tenantRoot?.getAttribute('data-tenant-slug') ?? null,
      portalRootAriaHidden: portalRoot?.getAttribute('aria-hidden') ?? null,
      themeRootAriaHidden: themeRoot?.getAttribute('aria-hidden') ?? null,
      tenantRootAriaHidden: tenantRoot?.getAttribute('aria-hidden') ?? null,
      tenantBrand: style.getPropertyValue('--nt-tenant-brand').trim().toUpperCase(),
      tenantBrandContrast: style
        .getPropertyValue('--nt-tenant-brand-contrast')
        .trim()
        .toUpperCase(),
      tenantBrandInk: style.getPropertyValue('--nt-tenant-brand-ink').trim().toUpperCase(),
      tenantBrandBorder: style.getPropertyValue('--nt-tenant-brand-border').trim().toUpperCase(),
      tenantFocusRing: style.getPropertyValue('--nt-tenant-focus-ring').trim().toUpperCase(),
      brand: style.getPropertyValue('--nt-brand').trim().toUpperCase(),
      focusRing: style.getPropertyValue('--nt-focus-ring').trim().toUpperCase(),
      tenantBrandWash: style.getPropertyValue('--nt-tenant-brand-wash').trim(),
      tenantBrandStrong: style.getPropertyValue('--nt-tenant-brand-strong').trim(),
    };
  });
}

async function setupWidgetHost(context: BrowserContext, page: Page): Promise<void> {
  await page.exposeFunction('signThemeWidgetSso', () =>
    signE2eWidgetSsoPayload({
      email: 'theme.widget@example.vn',
      phoneNumber: '0901234567',
      fullName: 'Nguyễn Thị Thương Hiệu',
    })
  );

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

  await context.route(`${E2E_WIDGET_HOST_ORIGIN}/host-theme`, async (route) => {
    const html = `<!doctype html>
<html lang="vi">
  <head><meta charset="utf-8" /><title>Widget Theme Host</title></head>
  <body>
    <iframe
      id="nt-widget-frame"
      title="NextTurn Widget"
      src="${WIDGET_ORIGIN}/pk-alpha/widget"
      style="width: 100%; height: 900px; border: 0;"
    ></iframe>
    <script>
      window.__resizeEvents = [];
      window.addEventListener('message', async (event) => {
        if (event.origin !== '${WIDGET_ORIGIN}') return;
        const msg = event.data;
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'NEXTTURN_WIDGET_RESIZE') {
          window.__resizeEvents.push(msg.height);
        }
        if (msg.type === 'NEXTTURN_WIDGET_READY') {
          const payload = await window.signThemeWidgetSso();
          const frame = document.getElementById('nt-widget-frame');
          frame.contentWindow.postMessage(
            {
              protocol: 'nextturn.widget.v1',
              type: 'NEXTTURN_WIDGET_SSO_INIT',
              handshakeId: msg.handshakeId,
              payload,
            },
            '${WIDGET_ORIGIN}'
          );
        }
      });
    </script>
  </body>
</html>`;
    await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
  });
}

test.beforeAll(async () => {
  platformState = createPlatformMockState();
  counterState = createCounterMockState();
  servers = await startE2eServers({
    extraRouteHandlers: [
      ({ request, pathName, response, writeJson }) => {
        if (request.method === 'GET' && pathName === '/api/v1/auth/tenant/pk-sun') {
          writeJson(response, 200, {
            success: true,
            data: {
              tenantCode: 'pk-sun',
              tenantName: 'Phòng khám Ánh Dương',
              status: 'ACTIVE',
            },
          });
          return true;
        }
        return false;
      },
      ...createMockPlatformRoutes(platformState),
      ...createMockCounterRoutes(counterState),
    ],
    env: {
      TENANT_BRANDING: JSON.stringify(CUSTOM_TENANT_BRANDING),
    },
  });
});

test.afterAll(async () => {
  await servers?.stop();
});

test.beforeEach(async ({ context }) => {
  servers.resetState();
  resetPlatformMockState(platformState);
  resetCounterMockState(counterState);
  await context.clearCookies();
  networkGuard = await installLoopbackNetworkGuard(context, [
    E2E_WIDGET_HOST_ORIGIN,
    WIDGET_ORIGIN,
  ]);
});

test.afterEach(() => {
  networkGuard?.assertNoExternalRequests();
});

test.describe('Customer dialog scoped theme portal & token inheritance', () => {
  test('ServiceSwitcherSheet and modal EmailOtpSheet inherit custom dark and light Tenant tokens and isolate background siblings', async ({
    page,
  }) => {
    const tomorrowIso = getTomorrowIsoUtc();
    servers.state.services = [
      {
        id: 'svc-1',
        serviceCode: 'SVC-0001',
        serviceName: 'Khám tổng quát',
        standardDuration: 30,
        price: 200000,
        status: 'ACTIVE',
      },
      {
        id: 'svc-2',
        serviceCode: 'SVC-0002',
        serviceName: 'Xét nghiệm máu',
        standardDuration: 20,
        price: 150000,
        status: 'ACTIVE',
      },
    ];

    // 1. Dark custom brand (pk-alpha: #8B1E3F / #FFFFFF) -> ServiceSwitcherSheet
    await page.goto(`${servers.baseUrl}/pk-alpha/book?serviceId=svc-1`);
    const changeServiceBtn = page.getByRole('button', { name: /Đổi dịch vụ/i });
    await expect(changeServiceBtn).toBeVisible({ timeout: 15_000 });
    await changeServiceBtn.click();

    const switcherDialog = page.getByRole('dialog', { name: 'Chọn dịch vụ' });
    await expect(switcherDialog).toBeVisible();

    const switcherAudit = await readDialogThemeAudit(switcherDialog);
    expect(switcherAudit.insidePortalRoot).toBe(true);
    expect(switcherAudit.insideThemeRoot).toBe(true);
    expect(switcherAudit.tenantSlug).toBe('pk-alpha');
    expect(switcherAudit.portalRootAriaHidden).toBeNull();
    expect(switcherAudit.themeRootAriaHidden).toBeNull();
    expect(switcherAudit.tenantRootAriaHidden).toBeNull();
    expect(switcherAudit.tenantBrand).toBe('#8B1E3F');
    expect(switcherAudit.tenantBrandContrast).toBe('#FFFFFF');
    expect(switcherAudit.tenantBrandInk).toBe('#8B1E3F');
    expect(switcherAudit.tenantBrandBorder).toBe('#8B1E3F');
    expect(switcherAudit.tenantFocusRing).toBe('#8B1E3F');
    expect(switcherAudit.brand).toBe('#8B1E3F');
    expect(switcherAudit.focusRing).toBe('#8B1E3F');
    expect(switcherAudit.tenantBrandWash).toContain('color-mix');
    expect(switcherAudit.tenantBrandStrong).toContain('color-mix');

    const confirmBtn = switcherDialog.getByRole('button', { name: 'Xác nhận' });
    const confirmStyles = await confirmBtn.evaluate((el) => {
      const s = window.getComputedStyle(el);
      return { backgroundColor: s.backgroundColor, color: s.color };
    });
    expect(confirmStyles.backgroundColor).toBe('rgb(139, 30, 63)');
    expect(confirmStyles.color).toBe('rgb(255, 255, 255)');

    // Sibling chrome and main page content are aria-hidden while the dialog is open
    // (aria-hidden hides <header>, <nav>, and non-live subtrees inside <main>).
    const siblingAriaState = await page.evaluate(() => {
      const header = document.querySelector('[data-customer-web-shell="true"] > header');
      const mobileNav = document.querySelector('[data-customer-web-shell="true"] > nav');
      const mainHeading = document.querySelector('[data-customer-web-shell="true"] > main h1');
      return {
        headerHidden: header?.getAttribute('aria-hidden') ?? null,
        mobileNavHidden: mobileNav?.getAttribute('aria-hidden') ?? null,
        mainHeadingHidden: Boolean(mainHeading?.closest('[aria-hidden="true"]')),
      };
    });
    expect(siblingAriaState.headerHidden).toBe('true');
    expect(siblingAriaState.mobileNavHidden).toBe('true');
    expect(siblingAriaState.mainHeadingHidden).toBe(true);

    if (CAPTURE_SCREENSHOTS) {
      await page.screenshot({ path: '/tmp/pr-customer-service-switcher-themed.png' });
    }

    await page.keyboard.press('Escape');
    await expect(switcherDialog).toHaveCount(0);

    // 2. Light custom brand (pk-sun: #FACC15 / #13221D) -> modal EmailOtpSheet with surface-safe ink/focus
    await page.goto(`${servers.baseUrl}/pk-sun/book?serviceId=svc-1`);
    await selectCalendarDate(page, tomorrowIso);
    const slotButton = page.getByRole('button', { name: /09:00 - 09:30/ });
    await expect(slotButton).toBeVisible({ timeout: 15_000 });
    await slotButton.click();

    const otpDialog = page.getByRole('dialog');
    await expect(otpDialog).toBeVisible();

    const sunAudit = await readDialogThemeAudit(otpDialog);
    expect(sunAudit.insidePortalRoot).toBe(true);
    expect(sunAudit.insideThemeRoot).toBe(true);
    expect(sunAudit.tenantSlug).toBe('pk-sun');
    expect(sunAudit.tenantBrand).toBe('#FACC15');
    expect(sunAudit.tenantBrandContrast).toBe('#13221D');
    expect(sunAudit.tenantBrandInk).toBe('#0E5A4F');
    expect(sunAudit.tenantFocusRing).toBe('#13221D');
    expect(sunAudit.focusRing).toBe('#13221D');

    await page.mouse.move(0, 0);
    const sendOtpBtn = otpDialog.getByRole('button', { name: 'Gửi mã xác minh' });
    await expect(sendOtpBtn).toHaveCSS('background-color', 'rgb(250, 204, 21)');
    await expect(sendOtpBtn).toHaveCSS('color', 'rgb(19, 34, 29)');

    if (CAPTURE_SCREENSHOTS) {
      await page.screenshot({ path: '/tmp/pr-customer-otp-light-brand-themed.png' });
    }
  });

  test('RescheduleSlotPicker, CancelAppointmentSheet, and nested EmailOtpSheet inherit Tenant tokens, stack correctly, and restore aria-hidden/focus', async ({
    page,
  }) => {
    const tomorrowIso = getTomorrowIsoUtc();
    const appointmentCode = 'APT-20261220-0077';
    const record: MockAppointmentRecord = {
      id: 'appt-theme-77',
      appointmentCode,
      tenantCode: 'pk-alpha',
      tenantName: 'Phòng khám Alpha',
      serviceId: 'svc-1',
      serviceCode: 'SVC-0001',
      serviceName: 'Khám tổng quát',
      slotId: `slot-${tomorrowIso}-0900`,
      workDate: tomorrowIso,
      slotStart: '09:00:00',
      slotEnd: '09:30:00',
      customerName: 'Trần Minh Khách',
      customerPhone: '0901234567',
      customerEmail: 'minh.khach@example.vn',
      requestedProviderId: null,
      requestedProviderName: null,
      qrToken: 'qr-theme-77',
      status: 'CONFIRMED',
      canModify: true,
      createdAt: new Date(Date.now() - 60_000).toISOString(),
    };
    servers.state.appointments.set(appointmentCode, record);

    // Look up appointment so confirmation view loads with canModify=true.
    await page.goto(`${servers.baseUrl}/pk-alpha/appointments/lookup`);
    await page.getByLabel('Mã lịch hẹn').fill(appointmentCode);
    await page.getByLabel('Số điện thoại').fill('0901234567');
    await page.getByRole('button', { name: 'Tra cứu lịch hẹn', exact: true }).click();
    await page.waitForURL(`**/pk-alpha/appointments/${appointmentCode}`);

    // 1. RescheduleSlotPicker inherits Tenant tokens inside [data-customer-portal-root].
    const rescheduleBtn = page.getByRole('button', { name: 'Đổi lịch hẹn' });
    await expect(rescheduleBtn).toBeVisible({ timeout: 15_000 });
    await rescheduleBtn.click();

    const rescheduleDialog = page.getByRole('dialog');
    await expect(rescheduleDialog).toBeVisible();
    const rescheduleAudit = await readDialogThemeAudit(rescheduleDialog);
    expect(rescheduleAudit.insidePortalRoot).toBe(true);
    expect(rescheduleAudit.insideThemeRoot).toBe(true);
    expect(rescheduleAudit.tenantSlug).toBe('pk-alpha');
    expect(rescheduleAudit.tenantBrand).toBe('#8B1E3F');
    expect(rescheduleAudit.tenantBrandInk).toBe('#8B1E3F');

    // Select a new slot so the primary submit CTA is enabled and uses bg-nt-tenant-brand.
    const rescheduleDateSection = rescheduleDialog.getByRole('region', { name: 'Chọn ngày hẹn' });
    await expect(rescheduleDateSection).toBeVisible({ timeout: 15_000 });
    await expect(
      rescheduleDialog.getByText('Đang kiểm tra ngày còn khung giờ trống...')
    ).toHaveCount(0, { timeout: 15_000 });
    const rescheduleDateBtn = rescheduleDateSection
      .locator('button[data-day]:not([disabled])')
      .first();
    await rescheduleDateBtn.click();
    const rescheduleSlotBtn = rescheduleDialog.getByRole('button', { name: /09:00 - 09:30/ });
    await expect(rescheduleSlotBtn).toBeVisible({ timeout: 15_000 });
    await rescheduleSlotBtn.click();

    const confirmRescheduleBtn = rescheduleDialog.getByRole('button', {
      name: 'Xác nhận đổi lịch',
    });
    await expect(confirmRescheduleBtn).toBeEnabled();
    await expect(confirmRescheduleBtn).toHaveCSS('background-color', 'rgb(139, 30, 63)');
    await expect(confirmRescheduleBtn).toHaveCSS('color', 'rgb(255, 255, 255)');

    const rescheduleHeaderIconColor = await rescheduleDialog
      .locator('svg.text-nt-tenant-brand-ink')
      .first()
      .evaluate((el) => window.getComputedStyle(el).color);
    expect(rescheduleHeaderIconColor).toBe('rgb(139, 30, 63)');

    await page.keyboard.press('Escape');
    await expect(rescheduleDialog).toHaveCount(0);

    // 2. CancelAppointmentSheet -> nested delegated EmailOtpSheet stacking & focus/aria restoration.
    await page.route(`**/api/public/*/appointments/${appointmentCode}/cancel**`, async (route) => {
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          requiresVerification: true,
          verificationPurpose: 'delegated_manage',
          message: 'Vui lòng xác minh email để hủy lịch hẹn.',
        }),
      });
    });

    const cancelTrigger = page.getByRole('button', { name: 'Hủy lịch hẹn' });
    await cancelTrigger.click();

    const cancelDialog = page.getByRole('dialog', { name: 'Hủy lịch hẹn' });
    await expect(cancelDialog).toBeVisible();
    const cancelAudit = await readDialogThemeAudit(cancelDialog);
    expect(cancelAudit.insidePortalRoot).toBe(true);
    expect(cancelAudit.tenantBrand).toBe('#8B1E3F');

    await cancelDialog.getByRole('button', { name: 'Xác nhận hủy lịch' }).click();

    const nestedOtpDialog = page.locator('[data-customer-portal-root] [role="dialog"]').last();
    await expect(nestedOtpDialog).toBeVisible({ timeout: 10_000 });
    await expect(nestedOtpDialog.getByLabel('Email nhận mã')).toBeVisible();

    const nestedAudit = await readDialogThemeAudit(nestedOtpDialog);
    expect(nestedAudit.insidePortalRoot).toBe(true);
    expect(nestedAudit.insideThemeRoot).toBe(true);
    expect(nestedAudit.tenantSlug).toBe('pk-alpha');
    expect(nestedAudit.tenantBrand).toBe('#8B1E3F');
    expect(nestedAudit.portalRootAriaHidden).toBeNull();

    // Outer cancel dialog is aria-hidden while nested OTP dialog is exposed and on top.
    const stackCheck = await page.evaluate(() => {
      const dialogs = Array.from(
        document.querySelectorAll<HTMLElement>('[data-customer-portal-root] [role="dialog"]')
      );
      if (dialogs.length < 2) {
        return { count: dialogs.length, outerHidden: null, innerHidden: null, innerActive: false };
      }
      const outer = dialogs[0];
      const inner = dialogs[dialogs.length - 1];
      return {
        count: dialogs.length,
        outerHidden: outer.getAttribute('aria-hidden'),
        innerHidden: inner.getAttribute('aria-hidden'),
        innerActive: inner.contains(document.activeElement),
      };
    });
    expect(stackCheck.count).toBe(2);
    expect(stackCheck.outerHidden).toBe('true');
    expect(stackCheck.innerHidden).toBeNull();
    expect(stackCheck.innerActive).toBe(true);

    if (CAPTURE_SCREENSHOTS) {
      await page.screenshot({ path: '/tmp/pr-customer-nested-cancel-otp-themed.png' });
    }

    // Pressing Escape dismisses only the nested OTP dialog and restores the outer cancel sheet.
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-customer-portal-root] [role="dialog"]')).toHaveCount(1);
    await expect(cancelDialog).not.toHaveAttribute('aria-hidden', 'true');

    // Standalone widget presentation (?presentation=widget) uses CustomerMainSurface portal host.
    await page.goto(
      `${servers.baseUrl}/pk-alpha/appointments/${appointmentCode}?presentation=widget`
    );
    await page.getByRole('button', { name: 'Đổi lịch hẹn' }).click();
    const standaloneReschedule = page.getByRole('dialog');
    await expect(standaloneReschedule).toBeVisible();
    const standaloneAudit = await readDialogThemeAudit(standaloneReschedule);
    expect(standaloneAudit.insidePortalRoot).toBe(true);
    expect(standaloneAudit.insideThemeRoot).toBe(true);
    expect(standaloneAudit.tenantSlug).toBe('pk-alpha');
    expect(standaloneAudit.tenantBrand).toBe('#8B1E3F');
  });

  test('WidgetShell iframe modals inherit Tenant tokens without triggering spurious NEXTTURN_WIDGET_RESIZE messages', async ({
    context,
    page,
  }) => {
    servers.state.services = [
      {
        id: 'svc-1',
        serviceCode: 'SVC-0001',
        serviceName: 'Khám tổng quát',
        standardDuration: 30,
        price: 200000,
        status: 'ACTIVE',
      },
      {
        id: 'svc-2',
        serviceCode: 'SVC-0002',
        serviceName: 'Xét nghiệm máu',
        standardDuration: 20,
        price: 150000,
        status: 'ACTIVE',
      },
    ];

    await setupWidgetHost(context, page);
    await page.goto(`${E2E_WIDGET_HOST_ORIGIN}/host-theme`);

    const widgetFrame = page.frameLocator('#nt-widget-frame');
    await expect(widgetFrame.getByText('Khám tổng quát')).toBeVisible({ timeout: 15_000 });
    await widgetFrame.getByRole('button', { name: /Khám tổng quát/i }).click();

    const changeServiceBtn = widgetFrame.getByRole('button', { name: /Đổi dịch vụ/i });
    await expect(changeServiceBtn).toBeVisible({ timeout: 15_000 });

    // Wait for async booking directory and calendar availability queries to finish rendering
    // so their layout updates do not fire NEXTTURN_WIDGET_RESIZE after the modal opens.
    await expect(widgetFrame.getByRole('region', { name: 'Chọn ngày hẹn' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(widgetFrame.getByText('Đang kiểm tra ngày còn khung giờ trống...')).toHaveCount(
      0,
      { timeout: 15_000 }
    );
    await changeServiceBtn.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        )
    );
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        )
    );
    const resizeCountBeforeModal = await page.evaluate(
      () => (window as unknown as { __resizeEvents: number[] }).__resizeEvents.length
    );

    await changeServiceBtn.click();
    const widgetDialog = widgetFrame.getByRole('dialog', { name: 'Chọn dịch vụ' });
    await expect(widgetDialog).toBeVisible();

    const widgetAudit = await readDialogThemeAudit(widgetDialog);
    expect(widgetAudit.insidePortalRoot).toBe(true);
    expect(widgetAudit.insideThemeRoot).toBe(true);
    expect(widgetAudit.tenantSlug).toBe('pk-alpha');
    expect(widgetAudit.tenantBrand).toBe('#8B1E3F');
    expect(widgetAudit.tenantBrandContrast).toBe('#FFFFFF');

    const widgetConfirmBg = await widgetDialog
      .getByRole('button', { name: 'Xác nhận' })
      .evaluate((el) => window.getComputedStyle(el).backgroundColor);
    expect(widgetConfirmBg).toBe('rgb(139, 30, 63)');

    await page.waitForTimeout(250);
    const resizeCountAfterModal = await page.evaluate(
      () => (window as unknown as { __resizeEvents: number[] }).__resizeEvents.length
    );
    expect(resizeCountAfterModal).toBe(resizeCountBeforeModal);
  });

  test('Operational and Platform dialogs continue to portal to document.body with fixed global tokens', async ({
    page,
  }) => {
    // 1. Platform Admin modal (/admin/tenants)
    await page.goto(`${servers.baseUrl}/auth/callback?code=code-superadmin`);
    await page.waitForURL('**/admin**');
    await page.goto(`${servers.baseUrl}/admin/tenants`);

    await page.getByRole('button', { name: /Tạo cơ sở mới/i }).click();
    const platformDialog = page.getByRole('dialog', { name: 'Tạo cơ sở trực tiếp' });
    await expect(platformDialog).toBeVisible();

    const platformAudit = await readDialogThemeAudit(platformDialog);
    expect(platformAudit.isDirectBodyChild).toBe(true);
    expect(platformAudit.insidePortalRoot).toBe(false);
    expect(platformAudit.insideThemeRoot).toBe(false);
    expect(platformAudit.tenantSlug).toBeNull();
    expect(platformAudit.brand).toBe('#0E5A4F');

    await page.keyboard.press('Escape');
    await expect(platformDialog).toHaveCount(0);

    // 2. Operational Counter AlertDialog (/pk-alpha/counter) stays on document.body with global tokens.
    counterState.callingTickets = [
      {
        id: 'tk-theme-1',
        ticketCode: 'A001',
        sequenceNumber: 1,
        serviceId: 'svc-1',
        serviceCode: 'SVC-0001',
        serviceName: 'Khám tổng quát',
        serviceStandardDuration: 20,
        customerType: 'WALK_IN',
        customerName: 'Trần Văn B',
        customerPhone: '0901234567',
        status: 'CALLING',
        priorityScore: 100,
        waitingMinutes: 5,
        recallCount: 0,
        version: 1,
        autoCompleted: false,
        actualDuration: null,
        counterStaffId: 'staff-1',
        counterStaffName: 'Nhân viên Quầy',
        counterLabel: 'Quầy 01',
        providerId: null,
        providerName: null,
        receptionPointId: 'rp-main',
        receptionPointName: 'Quầy tiếp đón chính',
        issuedAt: new Date(Date.now() - 10 * 60_000).toISOString(),
        calledAt: new Date(Date.now() - 5 * 60_000).toISOString(),
        servedAt: null,
        completedAt: null,
        callEligible: true,
        callIneligibilityReason: null,
      },
    ];

    await page.goto(`${servers.baseUrl}/auth/callback?code=code-counter-staff`);
    await page.waitForURL('**/pk-alpha/counter**');
    await expect(page.getByTestId('counter-console')).toBeVisible();
    await page.getByLabel('Dịch vụ đang phụ trách').selectOption('svc-1');

    await page
      .getByTestId('calling-card-tk-theme-1')
      .getByRole('button', { name: 'Vắng mặt' })
      .click();
    const counterDialog = page.getByRole('alertdialog');
    await expect(counterDialog).toBeVisible();

    const counterAudit = await readDialogThemeAudit(counterDialog);
    expect(counterAudit.isDirectBodyChild).toBe(true);
    expect(counterAudit.insidePortalRoot).toBe(false);
    expect(counterAudit.insideThemeRoot).toBe(false);
    expect(counterAudit.tenantSlug).toBeNull();
    expect(counterAudit.brand).toBe('#0E5A4F');
  });
});
