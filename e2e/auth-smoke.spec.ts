import { expect, type Locator, type Page, test } from '@playwright/test';

import { type E2eServerHandle, startE2eServers } from './support/e2e-harness';
import { installLoopbackNetworkGuard, type LoopbackNetworkGuard } from './support/network-guard';

let servers: E2eServerHandle;
let networkGuard: LoopbackNetworkGuard;

async function expectTouchTarget(locator: Locator): Promise<void> {
  const box = await locator.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
}

async function openPortalNavigationIfMobile(page: Page): Promise<Locator> {
  const viewportWidth = page.viewportSize()?.width ?? 1280;
  if (viewportWidth < 768) {
    const menuTrigger = page.getByRole('button', { name: 'Mở menu điều hướng' });
    await menuTrigger.click();
    const drawer = page.getByRole('dialog');
    await expect(drawer).toBeVisible();
    return drawer;
  }
  return page.locator('aside');
}

test.beforeAll(async () => {
  servers = await startE2eServers();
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

test.describe('Authentication & Entry Flows E2E', () => {
  test('/login renders the 420px Deep Pine rail, entry links, and no health badge', async ({
    page,
  }) => {
    const healthRequests: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/api/health') {
        healthRequests.push(request.url());
      }
    });

    await page.goto(`${servers.baseUrl}/login`);

    const rail = page.getByRole('complementary', { name: 'Cổng nhân sự NextTurn' });
    await expect(rail).toBeVisible();

    const registerLink = page.getByRole('link', { name: 'Đăng ký cơ sở' });
    const adminLoginLink = page.getByRole('link', { name: 'Đăng nhập nền tảng' });
    await expect(registerLink).toHaveAttribute('href', '/register');
    await expect(adminLoginLink).toHaveAttribute('href', '/admin/login');
    await expectTouchTarget(registerLink);
    await expectTouchTarget(adminLoginLink);

    const formPane = page.getByRole('region', { name: 'Khu vực xác minh' });
    await expect(formPane).toBeVisible();

    const viewport = page.viewportSize();
    const railBox = await rail.boundingBox();
    const paneBox = await formPane.boundingBox();
    expect(railBox).not.toBeNull();
    expect(paneBox).not.toBeNull();

    if ((viewport?.width ?? 0) >= 1024) {
      expect(Math.round(railBox?.width ?? 0)).toBe(420);
      expect(paneBox?.x ?? 0).toBeGreaterThanOrEqual(420);
    } else {
      expect(railBox?.width ?? 0).toBeLessThanOrEqual(viewport?.width ?? Infinity);
      expect(paneBox?.y ?? 0).toBeGreaterThanOrEqual(
        (railBox?.y ?? 0) + (railBox?.height ?? 0) - 1
      );
    }

    await expect(page.getByText(/Sức khỏe hệ thống|Health badge/i)).toHaveCount(0);
    expect(healthRequests).toEqual([]);

    const hasRailOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(hasRailOverflow).toBe(false);
  });

  test('/login validates client format, handles AUTH_003 / AUTH_004 / SYS_002 recovery, and checks mobile dimensions', async ({
    page,
  }) => {
    await page.goto(`${servers.baseUrl}/login`);

    const tenantInput = page.getByLabel('Mã cơ sở');
    const submitButton = page.getByRole('button', { name: 'Tiếp tục' });

    await expectTouchTarget(tenantInput);
    await expectTouchTarget(submitButton);

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(hasHorizontalOverflow).toBe(false);

    await tenantInput.fill('PK_Alpha');
    await submitButton.click();
    await expect(page.locator('main [role="alert"]')).toContainText('chỉ gồm chữ thường');

    for (const scenario of [
      { code: 'pk-pending', expected: 'Cơ sở đang chờ phê duyệt' },
      { code: 'pk-suspended', expected: 'Cơ sở đang tạm ngưng' },
      { code: 'pk-rejected', expected: 'Đăng ký cơ sở không được phê duyệt' },
      { code: 'pk-unknown', expected: 'Không tìm thấy cơ sở' },
      { code: 'pk-sys002', expected: 'Mã cơ sở không hợp lệ theo quy định máy chủ' },
    ]) {
      await tenantInput.fill(scenario.code);
      await submitButton.click();
      await expect(page.locator('main [role="alert"]').first()).toContainText(scenario.expected);
      await expect(page.locator('main [role="alert"]').first()).not.toContainText(
        /AUTH_\d{3}|SYS_\d{3}/
      );
      await expect(tenantInput).toHaveValue(scenario.code);
    }

    await tenantInput.fill('pk-alpha');
    await submitButton.click();
    await page.waitForURL(`**/mock-keycloak/tenant?tenantCode=pk-alpha`);
    await expect(page.getByTestId('mock-keycloak')).toContainText('/mock-keycloak/tenant');
  });

  test('/admin/login initiates OIDC through the BFF and recovers from outages without Mã cơ sở fields', async ({
    page,
  }) => {
    await page.goto(`${servers.baseUrl}/admin`);
    await page.waitForURL(`**/admin/login?reason=expired&next=%2Fadmin`);
    await expect(page.locator('main [role="alert"]')).toContainText('Phiên làm việc đã hết hạn');
    await page.getByRole('link', { name: 'Đăng nhập', exact: true }).click();
    await page.waitForURL(`**/mock-keycloak/superadmin`);
    await expect(page.getByTestId('mock-keycloak')).toContainText('/mock-keycloak/superadmin');

    servers.state.platformAdminOutage = true;
    await page.goto(`${servers.baseUrl}/admin/login`);
    await page.getByRole('link', { name: 'Đăng nhập', exact: true }).click();
    await page.waitForURL(`**/admin/login?error=outage`);

    const retryLink = page.getByRole('link', { name: 'Thử lại', exact: true });
    await expect(page.locator('main [role="alert"]')).toBeVisible();
    await expect(page.locator('main [role="alert"]')).not.toContainText('Keycloak');
    await expect(retryLink).toBeVisible();
    await expectTouchTarget(retryLink);
    await expect(page.getByText(/Đổi mã cơ sở/i)).toHaveCount(0);
    await expect(page.getByLabel(/Mã cơ sở/i)).toHaveCount(0);

    const hasOverflowOnAdminFallback = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(hasOverflowOnAdminFallback).toBe(false);

    servers.state.platformAdminOutage = false;
    await retryLink.click();
    await page.waitForURL(`**/mock-keycloak/superadmin`);
  });

  test('/auth/callback exchanges code via httpOnly cookies, routes TENANT_ADMIN, enforces /login guard, and signs out', async ({
    page,
    context,
  }) => {
    await page.goto(`${servers.baseUrl}/auth/callback?code=code-tenant-admin`);
    await page.waitForURL(`**/pk-alpha/tenant`);

    const mainRegion = page.getByRole('main');
    await expect(mainRegion.getByText('Quản trị viên cơ sở', { exact: true })).toBeVisible();
    await expect(mainRegion.getByText('pk-alpha', { exact: true })).toBeVisible();
    await expect(mainRegion.getByText('Nguyễn Văn An', { exact: true })).toBeVisible();
    expect(servers.state.tokenExchangeCalls).toBe(1);

    const storageAndClientCookies = await page.evaluate(() => ({
      documentCookie: document.cookie,
      localLen: window.localStorage.length,
      sessionLen: window.sessionStorage.length,
    }));
    expect(storageAndClientCookies.documentCookie).not.toContain('jwt-ta-access');
    expect(storageAndClientCookies.documentCookie).not.toContain('nt_access_token');
    expect(storageAndClientCookies.localLen).toBe(0);
    expect(storageAndClientCookies.sessionLen).toBe(0);

    const browserCookies = await context.cookies();
    const accessCookie = browserCookies.find((cookie) => cookie.name === 'nt_access_token');
    const refreshCookie = browserCookies.find((cookie) => cookie.name === 'nt_refresh_token');
    expect(accessCookie?.httpOnly).toBe(true);
    expect(accessCookie?.sameSite).toBe('Lax');
    expect(refreshCookie?.httpOnly).toBe(true);
    expect(refreshCookie?.sameSite).toBe('Lax');

    const hasPortalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(hasPortalOverflow).toBe(false);

    await page.goto(`${servers.baseUrl}/login`);
    await page.waitForURL(`**/pk-alpha/tenant`);

    const tenantNav = await openPortalNavigationIfMobile(page);
    const logoutButton = tenantNav.getByRole('button', { name: 'Đăng xuất' });
    await expectTouchTarget(logoutButton);
    await logoutButton.click();
    await page.waitForURL(`**/login`);
    await expect(page.getByLabel('Mã cơ sở')).toBeVisible();
    expect(servers.state.logoutCalls).toBe(1);
  });

  test('/auth/callback routes COUNTER_STAFF & SUPERADMIN, isolates wrong-role portals, and blocks END_USER', async ({
    page,
  }) => {
    await page.goto(`${servers.baseUrl}/auth/callback?code=code-counter-staff`);
    await page.waitForURL(`**/pk-alpha/counter`);
    const counterNav = await openPortalNavigationIfMobile(page);
    await expect(counterNav.getByText('Nhân viên quầy', { exact: true })).toBeVisible();

    await page.goto(`${servers.baseUrl}/pk-alpha/tenant`);
    await expect(page.locator('main [role="alert"]')).toContainText('Truy cập bị từ chối');
    const backToPortalLink = page.getByRole('link', { name: 'Quay lại cổng của bạn' });
    await expect(backToPortalLink).toHaveAttribute('href', '/pk-alpha/counter');
    await expectTouchTarget(backToPortalLink);

    await page.goto(`${servers.baseUrl}/auth/callback?code=code-superadmin`);
    await page.waitForURL(`**/admin`);
    const adminNav = await openPortalNavigationIfMobile(page);
    await expect(adminNav.getByText('Quản trị viên nền tảng', { exact: true })).toBeVisible();
    await expect(page.getByText(/Đổi mã cơ sở/i)).toHaveCount(0);

    const adminLogoutButton = adminNav.getByRole('button', { name: 'Đăng xuất' });
    await expectTouchTarget(adminLogoutButton);
    await adminLogoutButton.click();
    await page.waitForURL(`**/login`);

    await page.goto(`${servers.baseUrl}/auth/callback?code=code-end-user`);
    await expect(page.locator('main [role="alert"]')).toContainText(
      'Tài khoản không có quyền truy cập'
    );
    const backToLoginLink = page.getByRole('link', { name: 'Quay lại chọn cơ sở' });
    await expect(backToLoginLink).toHaveAttribute('href', '/login');
    await expectTouchTarget(backToLoginLink);
  });

  test('enforces cross-tenant access isolation and links back to the authorized portal', async ({
    page,
  }) => {
    await page.goto(`${servers.baseUrl}/auth/callback?code=code-tenant-admin`);
    await page.waitForURL(`**/pk-alpha/tenant`);

    await page.goto(`${servers.baseUrl}/pk-beta/tenant`);
    await expect(page.locator('main [role="alert"]')).toContainText('Truy cập bị từ chối');
    await expect(page.locator('main [role="alert"]')).not.toContainText('403');
    await expect(page.locator('main [role="alert"]')).toContainText(
      'Tài khoản này thuộc cơ sở khác'
    );

    const backToPortalLink = page.getByRole('link', { name: 'Quay lại cổng của bạn' });
    await expect(backToPortalLink).toHaveAttribute('href', '/pk-alpha/tenant');
    await expectTouchTarget(backToPortalLink);

    await backToPortalLink.click();
    await page.waitForURL(`**/pk-alpha/tenant`);
  });

  test('/auth/callback shows recovery UI for missing ?code and clears active session on ?error=access_denied', async ({
    page,
    context,
  }) => {
    await page.goto(`${servers.baseUrl}/auth/callback`);
    await expect(page.locator('main [role="alert"]')).toContainText('Thiếu mã xác thực');
    const missingCodeLink = page.getByRole('link', { name: 'Quay lại chọn cơ sở' });
    await expect(missingCodeLink).toHaveAttribute('href', '/login');
    await expectTouchTarget(missingCodeLink);
    await expect.poll(() => servers.state.logoutCalls).toBe(1);

    await page.goto(`${servers.baseUrl}/auth/callback?code=code-tenant-admin`);
    await page.waitForURL(`**/pk-alpha/tenant`);

    await page.goto(`${servers.baseUrl}/auth/callback?error=access_denied`);
    await expect(page.locator('main [role="alert"]')).toContainText('Bạn đã hủy đăng nhập');
    const deniedLink = page.getByRole('link', { name: 'Quay lại chọn cơ sở' });
    await expect(deniedLink).toHaveAttribute('href', '/login');
    await expectTouchTarget(deniedLink);

    await expect
      .poll(async () => {
        const currentCookies = await context.cookies();
        return currentCookies.some((cookie) => cookie.name === 'nt_access_token');
      })
      .toBe(false);
    expect(servers.state.logoutCalls).toBe(2);

    const cookiesAfterDenied = await context.cookies();
    for (const cookieName of ['nt_refresh_token', 'nt_session_meta']) {
      expect(cookiesAfterDenied.find((cookie) => cookie.name === cookieName)).toBeUndefined();
    }

    await deniedLink.click();
    await page.waitForURL(`**/login`);
    await expect(page.getByLabel('Mã cơ sở')).toBeVisible();
  });

  test('POST /api/auth/refresh rotates httpOnly cookies and clears session cookies on invalid refresh token', async ({
    page,
    context,
  }) => {
    const bootstrapRequests: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/api/dashboard/overview/bootstrap') {
        bootstrapRequests.push(request.url());
      }
    });

    await page.goto(`${servers.baseUrl}/auth/callback?code=code-tenant-admin`);
    await page.waitForURL(`**/pk-alpha/tenant`);
    await page.waitForLoadState('networkidle');

    const refreshSuccess = await page.evaluate(async () => {
      const response = await fetch('/api/auth/refresh', { method: 'POST' });
      const rawBody: unknown = await response.json();
      const body =
        typeof rawBody === 'object' && rawBody !== null
          ? Object.fromEntries(Object.entries(rawBody))
          : {};
      return {
        status: response.status,
        success: body.success,
        documentCookie: document.cookie,
      };
    });

    expect(refreshSuccess.status).toBe(200);
    expect(refreshSuccess.success).toBe(true);
    expect(servers.state.refreshCalls).toBe(1);
    expect(refreshSuccess.documentCookie).not.toContain('jwt-ta-access-rotated');
    expect(refreshSuccess.documentCookie).not.toContain('jwt-ta-refresh-rotated');
    expect(refreshSuccess.documentCookie).not.toContain('nt_access_token');

    const rotatedCookies = await context.cookies();
    const rotatedAccessCookie = rotatedCookies.find((cookie) => cookie.name === 'nt_access_token');
    const rotatedRefreshCookie = rotatedCookies.find(
      (cookie) => cookie.name === 'nt_refresh_token'
    );
    expect(rotatedAccessCookie?.value).toBe('jwt-ta-access-rotated');
    expect(rotatedAccessCookie?.httpOnly).toBe(true);
    expect(rotatedAccessCookie?.sameSite).toBe('Lax');
    expect(rotatedRefreshCookie?.value).toBe('jwt-ta-refresh-rotated');
    expect(rotatedRefreshCookie?.httpOnly).toBe(true);
    expect(rotatedRefreshCookie?.sameSite).toBe('Lax');

    await context.addCookies([
      {
        name: 'nt_refresh_token',
        value: 'invalid-refresh-token',
        url: servers.baseUrl,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);

    const refreshFailure = await page.evaluate(async () => {
      const response = await fetch('/api/auth/refresh', { method: 'POST' });
      const rawBody: unknown = await response.json();
      const body =
        typeof rawBody === 'object' && rawBody !== null
          ? Object.fromEntries(Object.entries(rawBody))
          : {};
      return {
        status: response.status,
        success: body.success,
        errorCode: body.errorCode,
      };
    });

    expect(refreshFailure.status).toBe(401);
    expect(refreshFailure.success).toBe(false);
    expect(refreshFailure.errorCode).toBe('AUTH_008');
    expect(servers.state.refreshCalls).toBe(2);

    const cookiesAfterFailure = await context.cookies();
    for (const cookieName of ['nt_access_token', 'nt_refresh_token', 'nt_session_meta']) {
      expect(cookiesAfterFailure.find((cookie) => cookie.name === cookieName)).toBeUndefined();
    }

    expect(bootstrapRequests).toEqual([]);
    await page.goto(`${servers.baseUrl}/login`);
    await page.waitForURL(`**/login`);
    await expect(page.getByLabel('Mã cơ sở')).toBeVisible();
  });

  test('dashboard SSE bootstrap 401 clears leftover cookies and redirects once via PortalSessionGuard without looping', async ({
    page,
    context,
  }) => {
    const expiredJwt = [
      Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
      Buffer.from(JSON.stringify({ exp: 1 })).toString('base64url'),
      'sig',
    ].join('.');

    await page.route('**/api/tenant/dashboard/overview', async (route) => {
      const existingCookies = await context.cookies();
      const sessionMetaCookie = existingCookies.find((cookie) => cookie.name === 'nt_session_meta');
      if (sessionMetaCookie) {
        await context.clearCookies();
        await context.addCookies([
          {
            name: 'nt_access_token',
            value: expiredJwt,
            url: servers.baseUrl,
            httpOnly: true,
            sameSite: 'Lax',
          },
          {
            name: 'nt_session_meta',
            value: sessionMetaCookie.value,
            url: servers.baseUrl,
            httpOnly: true,
            sameSite: 'Lax',
          },
        ]);
      }

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            workDate: '2026-12-20',
            generatedAt: '2026-12-20T08:00:00',
            totalTickets: 12,
            appointmentTickets: 5,
            walkInTickets: 7,
            completedTickets: 6,
            waitingTickets: 4,
            servingTickets: 1,
            noShowTickets: 1,
            totalAppointments: 8,
            cancelledAppointments: 1,
            noShowRate: 8.3,
            cancellationRate: 12.5,
            noShowSeverity: 'GREEN',
            avgServeMinutes: 14,
            avgCsatRating: 4.8,
            totalFeedbacksToday: 5,
          },
        }),
      });
    });

    await page.route('**/api/tenant/analytics/service-performance?preset=TODAY', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            fromDate: '2026-12-20',
            toDate: '2026-12-20',
            serviceId: null,
            staffId: null,
            totalCompletedServed: 6,
            overallAvgServeMinutes: 14,
            hourlyServeTrend: [],
            serviceVariances: [],
            staffLeaderboard: [],
            counterOvertimeAlerts: [],
          },
        }),
      });
    });

    await page.goto(`${servers.baseUrl}/auth/callback?code=code-tenant-admin`);
    await page.waitForURL(`**/login?reason=expired&tenantCode=pk-alpha&next=%2Fpk-alpha%2Ftenant`);
    await expect(page.locator('main [role="alert"]')).toContainText('Phiên làm việc đã hết hạn');
    await expect(page.getByLabel('Mã cơ sở')).toHaveValue('pk-alpha');

    const cookiesAfterBootstrap401 = await context.cookies();
    for (const cookieName of ['nt_access_token', 'nt_refresh_token', 'nt_session_meta']) {
      expect(cookiesAfterBootstrap401.find((cookie) => cookie.name === cookieName)).toBeUndefined();
    }
  });

  test('preserves deep route and tenantCode across expiry redirect, /login prefill, and /auth/callback return', async ({
    page,
  }) => {
    await page.goto(`${servers.baseUrl}/pk-alpha/counter/intake`);
    await page.waitForURL(
      `**/login?reason=expired&tenantCode=pk-alpha&next=%2Fpk-alpha%2Fcounter%2Fintake`
    );

    await expect(page.locator('main [role="alert"]')).toContainText('Phiên làm việc đã hết hạn');
    await expect(page.getByText('Tiếp nhận tại quầy')).toBeVisible();
    await expect(page.getByLabel('Mã cơ sở')).toHaveValue('pk-alpha');

    await page.getByRole('button', { name: 'Tiếp tục' }).click();
    await page.waitForURL(`**/mock-keycloak/tenant?tenantCode=pk-alpha`);

    await page.goto(`${servers.baseUrl}/auth/callback?code=code-counter-staff`);
    await page.waitForURL(`**/pk-alpha/counter/intake`);
  });
});
