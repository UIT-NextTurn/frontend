import { expect, test } from '@playwright/test';

import { type E2eServerHandle, startE2eServers } from './support/e2e-harness';
import {
  type PlatformMockState,
  createMockPlatformRoutes,
  createPlatformMockState,
  resetPlatformMockState,
} from './support/mock-platform-routes';
import { installLoopbackNetworkGuard, type LoopbackNetworkGuard } from './support/network-guard';

let servers: E2eServerHandle;
let platformState: PlatformMockState;
let networkGuard: LoopbackNetworkGuard;

test.beforeAll(async () => {
  platformState = createPlatformMockState();
  servers = await startE2eServers({
    extraRouteHandlers: createMockPlatformRoutes(platformState),
  });
});

test.afterAll(async () => {
  await servers?.stop();
});

test.beforeEach(async ({ context }) => {
  servers.resetState();
  resetPlatformMockState(platformState);
  await context.clearCookies();
  networkGuard = await installLoopbackNetworkGuard(context);
});

test.afterEach(() => {
  networkGuard?.assertNoExternalRequests();
});

test.describe('Platform Governance Portal E2E', () => {
  test('/register drops upstream status: 0 quirk and returns 201 PENDING_APPROVAL confirmation', async ({
    page,
  }) => {
    await page.goto(`${servers.baseUrl}/register`);

    await page.locator('#reg-tenant-name').fill('Phòng khám Đa khoa Sài Gòn');
    await page.locator('#reg-tenant-code').fill('pk-sai-gon');
    await page.locator('#reg-admin-email').fill('admin@saigonclinic.vn');
    await page.locator('#reg-admin-name').fill('Trần Thị Mai');
    await page.locator('#reg-phone').fill('0912345678');

    const registerResponsePromise = page.waitForResponse(
      (res) => new URL(res.url()).pathname === '/api/register' && res.request().method() === 'POST'
    );

    await page.getByRole('button', { name: 'Gửi hồ sơ đăng ký' }).click();

    const registerResponse = await registerResponsePromise;
    expect(registerResponse.status()).toBe(201);
    const body = (await registerResponse.json()) as Record<string, unknown>;
    expect(body.success).toBe(true);
    expect('status' in body).toBe(false);
    expect((body.data as Record<string, unknown>).status).toBe('PENDING_APPROVAL');

    const confirmation = page.locator('[data-registration-confirmation="true"]');
    await expect(confirmation).toBeVisible();
    await expect(confirmation).toContainText('Chờ phê duyệt');
    await expect(confirmation).toContainText('pk-sai-gon');
    await expect(confirmation).toContainText('admin@saigonclinic.vn');
  });

  test('/admin/tenants approves with Standard Quota elevation, preserves HTTP 200 QUOTA_ELEVATION_FAILED warning, and recovers via drawer retry', async ({
    page,
  }) => {
    platformState.tenants = [
      {
        id: 't-pending-ok',
        tenantCode: 'pk-ok',
        tenantName: 'Cơ sở Hợp Lệ',
        adminEmail: 'ok@pk.vn',
        phoneNumber: '0901111111',
        status: 'PENDING_APPROVAL',
        activeStaffCount: 0,
        todayTicketsCount: 0,
        quotas: null,
        createdAt: '2026-12-20T08:00:00Z',
        updatedAt: '2026-12-20T08:00:00Z',
      },
      {
        id: 't-pending-warn',
        tenantCode: 'pk-warn',
        tenantName: 'Cơ sở Lỗi Hạn Ngạch',
        adminEmail: 'warn@pk.vn',
        phoneNumber: '0902222222',
        status: 'PENDING_APPROVAL',
        activeStaffCount: 0,
        todayTicketsCount: 0,
        quotas: null,
        createdAt: '2026-12-20T08:05:00Z',
        updatedAt: '2026-12-20T08:05:00Z',
      },
    ];
    // Fail the approve elevation AND the first banner retry so we test drawer recovery too.
    platformState.failQuotaPutRemaining.set('t-pending-warn', 2);

    await page.goto(`${servers.baseUrl}/auth/callback?code=code-superadmin`);
    await page.waitForURL('**/admin');
    await page.goto(`${servers.baseUrl}/admin/tenants`);

    // 1. Standard approval with immediate Standard Quota elevation (200 / 10000 / 100 / 25000).
    const okRow = page.locator('tr', { hasText: 'Cơ sở Hợp Lệ' });
    await okRow.getByRole('button', { name: 'Phê duyệt' }).click();
    await expect.poll(() => platformState.quotaPutCalls.length).toBe(1);
    expect(platformState.quotaPutCalls[0]).toEqual({
      tenantId: 't-pending-ok',
      body: {
        maxStaffs: 200,
        dailyTicketQuota: 10000,
        maxServices: 100,
        maxAppointments: 25000,
      },
    });

    // 2. Partial failure returns HTTP 200 with QUOTA_ELEVATION_FAILED warning envelope.
    const warnApprovePromise = page.waitForResponse(
      (res) => new URL(res.url()).pathname === '/api/admin/tenants/t-pending-warn/approve'
    );
    const warnRow = page.locator('tr', { hasText: 'Cơ sở Lỗi Hạn Ngạch' });
    await warnRow.getByRole('button', { name: 'Phê duyệt' }).click();

    const warnApproveRes = await warnApprovePromise;
    expect(warnApproveRes.status()).toBe(200);
    const warnBody = (await warnApproveRes.json()) as {
      success: boolean;
      warning?: { code: string; retryable: boolean };
    };
    expect(warnBody.success).toBe(true);
    expect(warnBody.warning?.code).toBe('QUOTA_ELEVATION_FAILED');
    expect(warnBody.warning?.retryable).toBe(true);

    const warningBanner = page.locator('[data-quota-elevation-warning="true"]');
    await expect(warningBanner).toBeVisible();

    // Banner retry fails once -> offers Mở ngăn hạn ngạch button.
    await warningBanner.getByRole('button', { name: 'Áp dụng hạn ngạch chuẩn' }).click();
    await expect(warningBanner.getByRole('button', { name: 'Mở ngăn hạn ngạch' })).toBeVisible();

    // Open quota drawer -> click Áp dụng hạn ngạch chuẩn -> Lưu hạn ngạch -> succeeds.
    await warningBanner.getByRole('button', { name: 'Mở ngăn hạn ngạch' }).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();
    await drawer.getByRole('button', { name: 'Áp dụng hạn ngạch chuẩn' }).click();
    await drawer.getByRole('button', { name: 'Lưu hạn ngạch' }).click();

    await expect(drawer).toHaveCount(0);
    const lastPut = platformState.quotaPutCalls[platformState.quotaPutCalls.length - 1];
    expect(lastPut).toEqual({
      tenantId: 't-pending-warn',
      body: {
        maxStaffs: 200,
        dailyTicketQuota: 10000,
        maxServices: 100,
        maxAppointments: 25000,
      },
    });
  });

  test('/admin/quotas renders unpaged watchboard with - cells on pending and rejected Tenants', async ({
    page,
  }) => {
    platformState.quotaRows = [
      {
        tenantId: 't-active',
        tenantCode: 'pk-alpha',
        tenantName: 'Phòng khám Alpha',
        status: 'ACTIVE',
        dailyTicketsUsed: 180,
        dailyTicketQuota: 200,
        ticketUsagePercentage: 90,
        activeStaffCount: 4,
        maxStaffQuota: 5,
        staffUsagePercentage: 80,
        activeServicesCount: 3,
        maxServicesQuota: 20,
        quotaExceeded: false,
        alertLevel: 'WARNING',
      },
      {
        tenantId: 't-unlimited',
        tenantCode: 'pk-vip',
        tenantName: 'Bệnh viện VIP',
        status: 'ACTIVE',
        dailyTicketsUsed: 420,
        dailyTicketQuota: -1,
        ticketUsagePercentage: 0,
        activeStaffCount: 10,
        maxStaffQuota: 200,
        staffUsagePercentage: 5,
        activeServicesCount: 8,
        maxServicesQuota: -1,
        quotaExceeded: false,
        alertLevel: 'UNLIMITED',
      },
      {
        tenantId: 't-pend',
        tenantCode: 'pk-pending',
        tenantName: 'Cơ sở Chờ Duyệt',
        status: 'PENDING_APPROVAL',
        dailyTicketsUsed: 0,
        dailyTicketQuota: 0,
        ticketUsagePercentage: 0,
        activeStaffCount: 0,
        maxStaffQuota: 0,
        staffUsagePercentage: 0,
        activeServicesCount: 0,
        maxServicesQuota: 0,
        quotaExceeded: false,
        alertLevel: 'NORMAL',
      },
      {
        tenantId: 't-rej',
        tenantCode: 'pk-rejected',
        tenantName: 'Cơ sở Bị Từ Chối',
        status: 'REJECTED',
        dailyTicketsUsed: 0,
        dailyTicketQuota: 0,
        ticketUsagePercentage: 0,
        activeStaffCount: 0,
        maxStaffQuota: 0,
        staffUsagePercentage: 0,
        activeServicesCount: 0,
        maxServicesQuota: 0,
        quotaExceeded: false,
        alertLevel: 'NORMAL',
      },
    ];

    await page.goto(`${servers.baseUrl}/auth/callback?code=code-superadmin`);
    await page.waitForURL('**/admin');
    await page.goto(`${servers.baseUrl}/admin/quotas`);

    await expect(page.locator('[data-quota-row="pk-alpha"]')).toBeVisible();
    await expect(page.locator('[data-quota-row="pk-vip"]')).toContainText('Không giới hạn');
    await expect(
      page.locator('[data-quota-row="pk-vip"] [data-unlimited-bar="true"]')
    ).toBeVisible();

    for (const slug of ['pk-pending', 'pk-rejected']) {
      const cells = page.locator(`[data-quota-row="${slug}"] td`);
      await expect(cells.nth(2)).toHaveText('-');
      await expect(cells.nth(3)).toHaveText('-');
      await expect(cells.nth(4)).toHaveText('-');
      await expect(cells.nth(5)).toHaveText('-');
    }

    await page.getByRole('tab', { name: 'Vượt hạn ngạch vé' }).click();
    await expect.poll(() => page.url()).toContain('filter=TICKET_EXCEEDED');
  });

  test('/admin refreshes every 60s when visible, pauses when hidden, and opens zero platform SSE streams', async ({
    page,
  }) => {
    const streamRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/stream')) {
        streamRequests.push(req.url());
      }
    });

    await page.clock.install();
    await page.goto(`${servers.baseUrl}/auth/callback?code=code-superadmin`);
    await page.waitForURL('**/admin');

    const countdown = page.locator('[data-refresh-countdown="true"]');
    await expect(countdown).toHaveText('Làm mới sau 60s');
    await expect.poll(() => platformState.overviewFetchCount).toBe(1);
    expect(streamRequests).toEqual([]);

    // Advance 30s while visible -> countdown ticks to 30s, no refetch yet.
    await page.clock.runFor(30_000);
    await expect(countdown).toHaveText('Làm mới sau 30s');
    expect(platformState.overviewFetchCount).toBe(1);

    // Hide document visibility -> countdown and 60s refetch pause completely.
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', {
        value: 'hidden',
        configurable: true,
      });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.clock.runFor(65_000);
    await expect(countdown).toHaveText('Làm mới sau 30s');
    expect(platformState.overviewFetchCount).toBe(1);

    // Restore visibility and advance 31s -> triggers refresh and resets countdown.
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', {
        value: 'visible',
        configurable: true,
      });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.clock.runFor(31_000);
    await expect.poll(() => platformState.overviewFetchCount).toBe(2);
    expect(streamRequests).toEqual([]);
  });
});
