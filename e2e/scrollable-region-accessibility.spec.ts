import { expect, type Locator, type Page, test } from '@playwright/test';

import { type E2eServerHandle, startE2eServers } from './support/e2e-harness';
import { createCounterMockState, createMockCounterRoutes } from './support/mock-counter-routes';
import {
  type PlatformMockState,
  createMockPlatformRoutes,
  createPlatformMockState,
  resetPlatformMockState,
} from './support/mock-platform-routes';
import {
  type TenantAdminMockState,
  createMockTenantAdminRoutes,
  createTenantAdminMockState,
  resetTenantAdminMockState,
} from './support/mock-tenant-admin-routes';
import { installLoopbackNetworkGuard, type LoopbackNetworkGuard } from './support/network-guard';

let servers: E2eServerHandle;
let platformState: PlatformMockState;
let tenantState: TenantAdminMockState;
let counterState: ReturnType<typeof createCounterMockState>;
let networkGuard: LoopbackNetworkGuard;

const CAPTURE_SCREENSHOTS = process.env.CAPTURE_SCREENSHOTS === '1';

async function focusViaKeyboardAndVerifyScroll(
  page: Page,
  region: Locator,
  screenshotPath?: string
) {
  await expect(region).toBeVisible();
  await expect(region).toHaveAttribute('tabindex', '0');

  // Verify the region actually overflows horizontally before testing keyboard scroll
  const metricsBefore = await region.evaluate((el) => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
    scrollLeft: el.scrollLeft,
  }));
  expect(metricsBefore.scrollWidth).toBeGreaterThan(metricsBefore.clientWidth);

  // Trigger keyboard modality (:focus-visible) by focusing an element and pressing Tab,
  // or focusing the region directly after a keyboard event so Chromium activates :focus-visible.
  await page.keyboard.press('Tab');
  await region.focus();
  await expect(region).toBeFocused();

  const focusOutline = await region.evaluate((el) => {
    const style = window.getComputedStyle(el);
    return {
      outlineStyle: style.outlineStyle,
      outlineWidth: parseFloat(style.outlineWidth),
      matchesFocusVisible: el.matches(':focus-visible'),
    };
  });
  expect(focusOutline.matchesFocusVisible).toBe(true);
  expect(focusOutline.outlineStyle).not.toBe('none');
  expect(focusOutline.outlineWidth).toBeGreaterThan(0);

  if (CAPTURE_SCREENSHOTS && screenshotPath) {
    await region.scrollIntoViewIfNeeded();
    await page.screenshot({ path: screenshotPath });
  }

  // ArrowRight increases scrollLeft
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect
    .poll(() => region.evaluate((el) => el.scrollLeft))
    .toBeGreaterThan(metricsBefore.scrollLeft);

  // Wait for smooth scroll animation to settle before reversing direction
  await page.waitForTimeout(250);
  const settledRight = await region.evaluate((el) => el.scrollLeft);
  expect(settledRight).toBeGreaterThan(metricsBefore.scrollLeft);

  // ArrowLeft decreases scrollLeft back toward 0
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => region.evaluate((el) => el.scrollLeft)).toBeLessThan(settledRight);
}

test.beforeAll(async () => {
  platformState = createPlatformMockState();
  tenantState = createTenantAdminMockState();
  counterState = createCounterMockState();
  servers = await startE2eServers({
    extraRouteHandlers: [
      ...createMockPlatformRoutes(platformState),
      ...createMockTenantAdminRoutes(tenantState),
      ...createMockCounterRoutes(counterState),
    ],
  });
});

test.afterAll(async () => {
  await servers?.stop();
});

test.beforeEach(async ({ context }) => {
  servers.resetState();
  resetPlatformMockState(platformState);
  resetTenantAdminMockState(tenantState);
  await context.clearCookies();
  networkGuard = await installLoopbackNetworkGuard(context);
});

test.afterEach(() => {
  networkGuard?.assertNoExternalRequests();
});

test.describe('ScrollableRegion keyboard scrolling, focus ring, and Quota Watchboard 320px reflow', () => {
  test('Platform Quota Watchboard stacks summary strip at 320px, shows 3 columns on desktop, announces filter count, and scrolls table via keyboard', async ({
    page,
  }) => {
    platformState.tenants = [
      {
        id: 't-alpha',
        tenantCode: 'pk-alpha',
        tenantName: 'Phòng khám Đa khoa Alpha',
        adminEmail: 'alpha@pk.vn',
        phoneNumber: '0901111111',
        status: 'ACTIVE',
        activeStaffCount: 18,
        todayTicketsCount: 185,
        quotas: {
          maxStaffs: 20,
          dailyTicketQuota: 200,
          maxServices: 50,
          maxAppointments: 1000,
        },
        createdAt: '2026-12-20T08:00:00Z',
        updatedAt: '2026-12-20T08:00:00Z',
      },
      {
        id: 't-beta',
        tenantCode: 'pk-beta',
        tenantName: 'Phòng khám Chuyên khoa Beta',
        adminEmail: 'beta@pk.vn',
        phoneNumber: '0902222222',
        status: 'ACTIVE',
        activeStaffCount: 25,
        todayTicketsCount: 310,
        quotas: {
          maxStaffs: 25,
          dailyTicketQuota: 300,
          maxServices: 40,
          maxAppointments: 800,
        },
        createdAt: '2026-12-20T08:05:00Z',
        updatedAt: '2026-12-20T08:05:00Z',
      },
    ];
    platformState.quotaRows = [
      {
        tenantId: 't-alpha',
        tenantCode: 'pk-alpha',
        tenantName: 'Phòng khám Đa khoa Alpha',
        status: 'ACTIVE',
        dailyTicketsUsed: 185,
        dailyTicketQuota: 200,
        ticketUsagePercentage: 92.5,
        activeStaffCount: 18,
        maxStaffQuota: 20,
        staffUsagePercentage: 90,
        activeServicesCount: 12,
        maxServicesQuota: 50,
        quotaExceeded: false,
        alertLevel: 'WARNING',
      },
      {
        tenantId: 't-beta',
        tenantCode: 'pk-beta',
        tenantName: 'Phòng khám Chuyên khoa Beta',
        status: 'ACTIVE',
        dailyTicketsUsed: 310,
        dailyTicketQuota: 300,
        ticketUsagePercentage: 103.3,
        activeStaffCount: 25,
        maxStaffQuota: 25,
        staffUsagePercentage: 100,
        activeServicesCount: 18,
        maxServicesQuota: 40,
        quotaExceeded: true,
        alertLevel: 'CRITICAL',
      },
    ];

    // 1. Desktop (1280x800): verify 3-column summary strip
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${servers.baseUrl}/auth/callback?code=code-superadmin`);
    await page.waitForURL('**/admin');
    await page.goto(`${servers.baseUrl}/admin/quotas`);
    await expect(page.getByText('Phòng khám Đa khoa Alpha')).toBeVisible();

    const summaryCardsDesktop = await page
      .getByRole('region', { name: 'Tổng hợp cảnh báo toàn nền tảng' })
      .locator('> div')
      .evaluateAll((nodes) =>
        nodes.map((node) => {
          const rect = node.getBoundingClientRect();
          return { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width) };
        })
      );
    expect(summaryCardsDesktop).toHaveLength(3);
    expect(summaryCardsDesktop[0].y).toBe(summaryCardsDesktop[1].y);
    expect(summaryCardsDesktop[1].y).toBe(summaryCardsDesktop[2].y);
    expect(summaryCardsDesktop[0].x).toBeLessThan(summaryCardsDesktop[1].x);
    expect(summaryCardsDesktop[1].x).toBeLessThan(summaryCardsDesktop[2].x);

    if (CAPTURE_SCREENSHOTS) {
      await page.screenshot({ path: '/tmp/quota-watchboard-desktop.png', fullPage: true });
    }

    // Verify live region attributes and dynamic filter count update
    const filterStatus = page.getByRole('status').filter({ hasText: /Đang hiển thị/ });
    await expect(filterStatus).toHaveAttribute('aria-live', 'polite');
    await expect(filterStatus).toHaveAttribute('aria-atomic', 'true');
    await expect(filterStatus).toHaveText('Đang hiển thị 2 cơ sở');

    await page.getByLabel('Lọc nhanh cơ sở').fill('Beta');
    await expect(filterStatus).toHaveText('Đang hiển thị 1 cơ sở');
    await page.getByLabel('Lọc nhanh cơ sở').fill('');
    await expect(filterStatus).toHaveText('Đang hiển thị 2 cơ sở');

    // 2. Mobile 320px: verify single-column summary strip stacking & keyboard table scroll
    await page.setViewportSize({ width: 320, height: 800 });
    const summaryCardsMobile = await page
      .getByRole('region', { name: 'Tổng hợp cảnh báo toàn nền tảng' })
      .locator('> div')
      .evaluateAll((nodes) =>
        nodes.map((node) => {
          const rect = node.getBoundingClientRect();
          return { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width) };
        })
      );
    expect(summaryCardsMobile).toHaveLength(3);
    expect(summaryCardsMobile[0].x).toBe(summaryCardsMobile[1].x);
    expect(summaryCardsMobile[1].x).toBe(summaryCardsMobile[2].x);
    expect(summaryCardsMobile[0].y).toBeLessThan(summaryCardsMobile[1].y);
    expect(summaryCardsMobile[1].y).toBeLessThan(summaryCardsMobile[2].y);

    if (CAPTURE_SCREENSHOTS) {
      await page.screenshot({ path: '/tmp/quota-watchboard-320.png', fullPage: true });
    }

    const quotaTableRegion = page.getByRole('region', {
      name: 'Bảng giám sát hạn ngạch cơ sở toàn nền tảng',
    });
    await focusViaKeyboardAndVerifyScroll(
      page,
      quotaTableRegion,
      '/tmp/quota-watchboard-320-focused.png'
    );

    // 3. Platform Tenant Lifecycle (/admin/tenants) at 320px
    await page.goto(`${servers.baseUrl}/admin/tenants`);
    await expect(page.getByText('Phòng khám Đa khoa Alpha')).toBeVisible();
    const tenantsTableRegion = page.getByRole('region', {
      name: 'Bảng danh sách cơ sở trên nền tảng',
    });
    await focusViaKeyboardAndVerifyScroll(
      page,
      tenantsTableRegion,
      '/tmp/platform-tenants-320-focused.png'
    );
  });

  test('Tenant Admin tables and code blocks focus with visible outline and scroll horizontally via keyboard at 320px', async ({
    page,
  }) => {
    tenantState.staff = [
      {
        id: 'stf-1',
        staffCode: 'STF-0001',
        keycloakUserId: null,
        fullName: 'Bác sĩ Nguyễn Thị Lan Anh',
        email: 'lan.anh.nguyen@pk-alpha.vn',
        phoneNumber: '0901234567',
        role: 'SPECIALIST',
        status: 'ACTIVE',
        assignedServices: [],
        createdAt: '2026-12-20T08:00:00Z',
        updatedAt: '2026-12-20T08:00:00Z',
      },
    ];
    tenantState.services = [
      {
        id: 'svc-1',
        serviceCode: 'SVC-0001',
        serviceName: 'Khám chuyên khoa tổng quát nâng cao',
        standardDuration: 30,
        price: 250000,
        status: 'ACTIVE',
        createdAt: '2026-12-20T08:00:00Z',
        updatedAt: '2026-12-20T08:00:00Z',
      },
    ];
    counterState.receptionPoints = [
      {
        id: 'rp-1',
        pointCode: 'LOBBY-01',
        pointName: 'Sảnh tiếp đón trung tâm tầng 1',
        locationLabel: 'Khu A - Cổng chính',
        serviceId: 'svc-1',
        serviceCode: 'SVC-0001',
        serviceName: 'Khám chuyên khoa tổng quát nâng cao',
        qrMode: 'DYNAMIC',
        rotationSeconds: 60,
        status: 'ACTIVE',
        createdAt: '2026-12-20T08:00:00Z',
        updatedAt: '2026-12-20T08:00:00Z',
      },
    ];
    tenantState.notificationLogs = [
      {
        id: 'log-wide-1',
        appointmentId: null,
        appointmentCode: 'APT-20261224-0001',
        ticketId: 'tk-1',
        ticketCode: 'A-001',
        recipientContact: 'khachhang.ratdai@doanhnghiep.example.vn',
        channel: 'EMAIL',
        templateCode: 'FEEDBACK_SURVEY',
        messagePayload:
          'https://booking.nextturn.vn/pk-alpha/feedback?token=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.very_long_unbroken_payload_segment_for_horizontal_scroll_verification_1234567890',
        status: 'SUCCESS',
        errorMessage: null,
        sentAt: '2026-12-24T08:30:00Z',
      },
    ];

    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto(`${servers.baseUrl}/auth/callback?code=code-tenant-admin`);
    await page.waitForURL('**/pk-alpha/tenant');

    // 1. Staff Directory
    await page.goto(`${servers.baseUrl}/pk-alpha/tenant/staff`);
    await expect(page.getByText('Bác sĩ Nguyễn Thị Lan Anh')).toBeVisible();
    await focusViaKeyboardAndVerifyScroll(
      page,
      page.getByRole('region', { name: 'Bảng danh sách nhân sự' }),
      '/tmp/staff-directory-320-focused.png'
    );

    // 2. Service Catalog
    await page.goto(`${servers.baseUrl}/pk-alpha/tenant/services`);
    await expect(page.getByText('Khám chuyên khoa tổng quát nâng cao')).toBeVisible();
    await focusViaKeyboardAndVerifyScroll(
      page,
      page.getByRole('region', { name: 'Bảng danh mục dịch vụ' }),
      '/tmp/service-catalog-320-focused.png'
    );

    // 3. Reception Points
    await page.goto(`${servers.baseUrl}/pk-alpha/tenant/reception-points`);
    await expect(page.getByRole('table', { name: 'Danh sách điểm tiếp đón' })).toBeVisible();
    await focusViaKeyboardAndVerifyScroll(
      page,
      page.getByRole('region', { name: 'Bảng danh sách điểm tiếp đón' }),
      '/tmp/reception-points-320-focused.png'
    );

    // 4 & 5. Delivery Logs table + payload <pre> in drawer
    await page.goto(`${servers.baseUrl}/pk-alpha/tenant/notifications`);
    await expect(page.getByTestId('notification-log-row')).toHaveCount(1);
    await focusViaKeyboardAndVerifyScroll(
      page,
      page.getByRole('region', { name: 'Bảng nhật ký gửi thông báo' }),
      '/tmp/delivery-logs-320-focused.png'
    );

    await page.getByRole('button', { name: 'Chi tiết' }).click();
    const drawer = page.getByRole('dialog', { name: 'Chi tiết nhật ký gửi thông báo' });
    await expect(drawer).toBeVisible();
    await focusViaKeyboardAndVerifyScroll(
      page,
      drawer.getByRole('region', { name: 'Nội dung thông báo đã gửi' }),
      '/tmp/delivery-logs-payload-320-focused.png'
    );

    // 6 & 7. Widget Setup allowed-origins table + iframe <pre> snippet
    await page.goto(`${servers.baseUrl}/pk-alpha/tenant/widget`);
    await expect(page.getByRole('heading', { name: 'Tích hợp Widget đặt lịch' })).toBeVisible();
    await focusViaKeyboardAndVerifyScroll(
      page,
      page.getByRole('region', { name: 'Bảng tên miền được phép nhúng' }),
      '/tmp/widget-origins-320-focused.png'
    );
    await focusViaKeyboardAndVerifyScroll(
      page,
      page.getByRole('region', { name: 'Đoạn mã nhúng trang web' }),
      '/tmp/widget-iframe-320-focused.png'
    );

    // Desktop visual comparison capture for Widget Setup
    await page.setViewportSize({ width: 1280, height: 800 });
    if (CAPTURE_SCREENSHOTS) {
      await page.screenshot({ path: '/tmp/widget-setup-desktop.png', fullPage: true });
    }
  });
});
