import { expect, test } from '@playwright/test';

import { type E2eServerHandle, startE2eServers } from './support/e2e-harness';
import { createMockCounterRoutes, createCounterMockState } from './support/mock-counter-routes';
import { createMockPlatformRoutes, createPlatformMockState } from './support/mock-platform-routes';
import { installLoopbackNetworkGuard, type LoopbackNetworkGuard } from './support/network-guard';

let servers: E2eServerHandle;
let networkGuard: LoopbackNetworkGuard;

const CAPTURE_SCREENSHOTS = process.env.CAPTURE_SCREENSHOTS === '1';

test.beforeAll(async () => {
  const counterState = createCounterMockState();
  const platformState = createPlatformMockState();
  servers = await startE2eServers({
    extraRouteHandlers: [
      ...createMockCounterRoutes(counterState),
      ...createMockPlatformRoutes(platformState),
    ],
  });
});

test.afterAll(async () => {
  await servers?.stop();
});

test.beforeEach(async ({ context }) => {
  servers.resetState();
  await context.clearCookies();
  networkGuard = await installLoopbackNetworkGuard(context);
});

test.afterEach(() => {
  networkGuard?.assertNoExternalRequests();
});

test.describe('PortalShell WCAG 2.2 accessibility and 320px reflow', () => {
  test.use({ viewport: { width: 320, height: 800 } });

  test('Platform Governance portal reflows at 320px, supports SkipLink and mobile drawer Escape, and sets unique titles', async ({
    page,
  }) => {
    await page.goto(`${servers.baseUrl}/auth/callback?code=code-superadmin`);
    await page.waitForURL('**/admin');
    await expect(page).toHaveTitle('Tổng quan nền tảng — NextTurn');

    // Zero horizontal overflow at 320px
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow).toBe(false);

    if (CAPTURE_SCREENSHOTS) {
      await page.screenshot({ path: '/tmp/platform-320.png' });
    }

    // One Tab reveals SkipLink; Enter moves focus to <main id="main-content">
    await page.keyboard.press('Tab');
    const skipLink = page.getByRole('link', { name: 'Chuyển đến nội dung chính' });
    await expect(skipLink).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main-content')).toBeFocused();

    // Open mobile drawer, verify navigation, press Escape to close and restore focus
    const menuTrigger = page.getByRole('button', { name: 'Mở menu điều hướng' });
    await menuTrigger.click();
    const drawer = page.getByRole('dialog', { name: 'Điều hướng quản trị nền tảng' });
    await expect(drawer).toBeVisible();

    if (CAPTURE_SCREENSHOTS) {
      await page.screenshot({ path: '/tmp/platform-320-drawer.png' });
    }

    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await expect(menuTrigger).toBeFocused();

    // Verify distinct titles on /admin/tenants and /admin/quotas
    await page.goto(`${servers.baseUrl}/admin/tenants`);
    await expect(page).toHaveTitle('Quản lý cơ sở — NextTurn');
    await page.goto(`${servers.baseUrl}/admin/quotas`);
    await expect(page).toHaveTitle('Giám sát hạn ngạch — NextTurn');
  });

  test('Counter portal and ActiveDeskStrip reflow at 320px with SkipLink and mobile drawer', async ({
    page,
  }) => {
    await page.goto(`${servers.baseUrl}/auth/callback?code=code-counter-staff`);
    await page.waitForURL('**/pk-alpha/counter');

    const strip = page.getByTestId('active-desk-strip');
    await expect(strip).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow).toBe(false);

    if (CAPTURE_SCREENSHOTS) {
      await page.screenshot({ path: '/tmp/counter-320.png' });
    }

    // Open shortcut legend at 320px: zero horizontal clipping and closes on Tab focusout
    const shortcutTrigger = page.getByRole('button', { name: 'Phím tắt', exact: true });
    await shortcutTrigger.click();
    const legend = page.getByTestId('shortcut-legend');
    await expect(legend).toBeVisible();
    const legendBox = await legend.boundingBox();
    expect(legendBox).not.toBeNull();
    expect(legendBox?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((legendBox?.x ?? 0) + (legendBox?.width ?? 0)).toBeLessThanOrEqual(320);

    if (CAPTURE_SCREENSHOTS) {
      await page.screenshot({ path: '/tmp/counter-320-shortcuts.png' });
    }

    await page.keyboard.press('Tab');
    await expect(legend).toHaveCount(0);

    await page.goto(`${servers.baseUrl}/pk-alpha/counter`);
    await expect(strip).toBeVisible();
    await page.keyboard.press('Tab');
    const skipLink = page.getByRole('link', { name: 'Chuyển đến nội dung chính' });
    await expect(skipLink).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main-content')).toBeFocused();
  });

  test('Tenant Admin portal reflows at 320px and exposes SkipLink on first Tab', async ({
    page,
  }) => {
    await page.goto(`${servers.baseUrl}/auth/callback?code=code-tenant-admin`);
    await page.waitForURL('**/pk-alpha/tenant');
    await expect(page.getByRole('heading', { name: 'Tổng quan cơ sở' })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow).toBe(false);

    await page.keyboard.press('Tab');
    const skipLink = page.getByRole('link', { name: 'Chuyển đến nội dung chính' });
    await expect(skipLink).toBeFocused();

    if (CAPTURE_SCREENSHOTS) {
      await page.screenshot({ path: '/tmp/tenant-320-skiplink.png' });
    }

    await page.keyboard.press('Enter');
    await expect(page.locator('#main-content')).toBeFocused();
  });
});

test.describe('CustomerWebShell & Counter scroll-padding WCAG 2.2 accessibility', () => {
  test('Customer web routes expose SkipLink as first Tab stop, unique <main id="main-content">, and scroll-padding offsets', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    for (const route of [
      '/pk-alpha',
      '/pk-alpha/book',
      '/pk-alpha/account',
      '/pk-alpha/tickets/recover',
    ]) {
      await page.goto(`${servers.baseUrl}${route}`);
      await expect(page.locator('[data-customer-web-shell="true"]')).toBeVisible();
      await expect(page.locator('[data-customer-web-shell="true"]')).toHaveAttribute(
        'data-shell-mode',
        'browse'
      );

      // Exactly one <main> landmark per document (no nested <main>)
      const mainCount = await page.locator('main').count();
      expect(mainCount).toBe(1);

      // First Tab reveals SkipLink above the sticky header; Enter focuses #main-content
      await page.keyboard.press('Tab');
      const skipLink = page.getByRole('link', { name: 'Chuyển đến nội dung chính' });
      await expect(skipLink).toBeFocused();

      if (CAPTURE_SCREENSHOTS && route === '/pk-alpha') {
        await page.screenshot({ path: '/tmp/customer-skiplink-focus.png' });
      }

      await page.keyboard.press('Enter');
      await expect(page.locator('#main-content')).toBeFocused();

      // Root scroll-padding-top and scroll-padding-bottom account for sticky header + mobile bottom bar
      const scrollPadding = await page.evaluate(() => {
        const style = window.getComputedStyle(document.documentElement);
        return {
          top: Number.parseFloat(style.scrollPaddingTop),
          bottom: Number.parseFloat(style.scrollPaddingBottom),
        };
      });
      expect(scrollPadding.top).toBeGreaterThanOrEqual(60);
      expect(scrollPadding.bottom).toBeGreaterThanOrEqual(60);
    }

    // Focused mobile routes replace the bottom bar with a compact contextual sub-header
    for (const route of ['/pk-alpha/check-in?token=qr-main', '/pk-alpha/appointments/lookup']) {
      await page.goto(`${servers.baseUrl}${route}`);
      await expect(page.locator('[data-customer-web-shell="true"]')).toBeVisible();
      await expect(page.locator('[data-customer-web-shell="true"]')).toHaveAttribute(
        'data-shell-mode',
        'focused'
      );
      await expect(page.getByRole('navigation', { name: 'Điều hướng ngữ cảnh' })).toBeVisible();
      await expect(page.getByRole('navigation', { name: 'Điều hướng nhanh' })).toHaveCount(0);

      const mainCount = await page.locator('main').count();
      expect(mainCount).toBe(1);

      await page.keyboard.press('Tab');
      const skipLink = page.getByRole('link', { name: 'Chuyển đến nội dung chính' });
      await expect(skipLink).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('#main-content')).toBeFocused();

      const focusedPadding = await page.evaluate(() => {
        const style = window.getComputedStyle(document.documentElement);
        return {
          top: Number.parseFloat(style.scrollPaddingTop),
          bottom: Number.parseFloat(style.scrollPaddingBottom),
        };
      });
      expect(focusedPadding.top).toBeGreaterThanOrEqual(96);
      expect(focusedPadding.bottom).toBeLessThan(30);
    }

    // On desktop (>= 640px), mobile bottom bar is hidden so scroll-padding-bottom shrinks to buffer only
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${servers.baseUrl}/pk-alpha/book`);
    await expect(page.locator('[data-customer-web-shell="true"]')).toBeVisible();
    const desktopPadding = await page.evaluate(() => {
      const style = window.getComputedStyle(document.documentElement);
      return {
        top: Number.parseFloat(style.scrollPaddingTop),
        bottom: Number.parseFloat(style.scrollPaddingBottom),
      };
    });
    expect(desktopPadding.top).toBeGreaterThanOrEqual(60);
    expect(desktopPadding.bottom).toBeLessThan(30);

    if (CAPTURE_SCREENSHOTS) {
      await page.keyboard.press('Tab');
      await page.screenshot({ path: '/tmp/customer-booking-desktop-skiplink.png' });
    }
  });

  test('Counter ActiveDeskStrip syncs scroll-padding-top on desktop and tablet so focused controls stay visible below the sticky strip', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 700 });
    await page.goto(`${servers.baseUrl}/auth/callback?code=code-counter-staff`);
    await page.waitForURL('**/pk-alpha/counter');

    const strip = page.getByTestId('active-desk-strip');
    await expect(strip).toBeVisible();

    const metrics = await page.evaluate(() => {
      const stripEl = document.querySelector('[data-testid="active-desk-strip"]');
      const paneEl = document.querySelector('.nt-counter-scroll-pane');
      const rootStyle = window.getComputedStyle(document.documentElement);
      const paneStyle = paneEl ? window.getComputedStyle(paneEl) : null;
      return {
        stripHeight: stripEl ? Math.ceil(stripEl.getBoundingClientRect().height) : 0,
        rootScrollPaddingTop: Number.parseFloat(rootStyle.scrollPaddingTop),
        paneScrollPaddingTop: paneStyle ? Number.parseFloat(paneStyle.scrollPaddingTop) : 0,
      };
    });

    expect(metrics.stripHeight).toBeGreaterThanOrEqual(64);
    expect(metrics.rootScrollPaddingTop).toBeGreaterThanOrEqual(metrics.stripHeight);
    expect(metrics.paneScrollPaddingTop).toBeGreaterThanOrEqual(metrics.stripHeight);

    if (CAPTURE_SCREENSHOTS) {
      await page.screenshot({ path: '/tmp/counter-desk-strip-desktop.png' });
    }
  });
});
