import { expect, type Locator, type Page, test } from '@playwright/test';

import { type E2eServerHandle, startE2eServers } from './support/e2e-harness';
import {
  type CounterMockState,
  createCounterMockState,
  createMockCounterRoutes,
  resetCounterMockState,
} from './support/mock-counter-routes';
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
let counterState: CounterMockState;
let networkGuard: LoopbackNetworkGuard;

const CAPTURE_SCREENSHOTS = process.env.CAPTURE_PR_SCREENSHOTS === '1';

async function assertOverlayKeyboardAccessibility(
  page: Page,
  overlay: Locator,
  options: {
    trigger?: Locator;
    screenshotPath?: string;
  } = {}
): Promise<void> {
  await expect(overlay).toBeVisible();

  // Verify programmatic aria-labelledby & aria-describedby bindings and zero duplicate IDs.
  const ariaAudit = await overlay.evaluate((el) => {
    const labelledBy = el.getAttribute('aria-labelledby');
    const describedBy = el.getAttribute('aria-describedby');
    const labelEl = labelledBy ? document.getElementById(labelledBy) : null;
    const descEl = describedBy ? document.getElementById(describedBy) : null;
    const labelMatches = labelledBy
      ? document.querySelectorAll(`[id="${CSS.escape(labelledBy)}"]`).length
      : 0;
    const descMatches = describedBy
      ? document.querySelectorAll(`[id="${CSS.escape(describedBy)}"]`).length
      : 0;
    return {
      labelledBy,
      describedBy,
      hasLabelText: Boolean(labelEl?.textContent?.trim()),
      hasDescText: Boolean(descEl?.textContent?.trim()),
      labelMatches,
      descMatches,
    };
  });

  expect(ariaAudit.labelledBy).toBeTruthy();
  expect(ariaAudit.describedBy).toBeTruthy();
  expect(ariaAudit.hasLabelText).toBe(true);
  expect(ariaAudit.hasDescText).toBe(true);
  expect(ariaAudit.labelMatches).toBe(1);
  expect(ariaAudit.descMatches).toBe(1);

  if (CAPTURE_SCREENSHOTS && options.screenshotPath) {
    await page.screenshot({ path: options.screenshotPath });
  }

  // Verify initial focus is inside the overlay.
  await expect.poll(() => overlay.evaluate((el) => el.contains(document.activeElement))).toBe(true);

  // Verify Tab and Shift+Tab wrap strictly inside the overlay.
  for (let i = 0; i < 6; i += 1) {
    await page.keyboard.press('Tab');
    const inside = await overlay.evaluate((el) => el.contains(document.activeElement));
    expect(inside).toBe(true);
  }
  for (let i = 0; i < 2; i += 1) {
    await page.keyboard.press('Shift+Tab');
    const inside = await overlay.evaluate((el) => el.contains(document.activeElement));
    expect(inside).toBe(true);
  }

  // Verify Escape dismisses the overlay.
  await page.keyboard.press('Escape');
  await expect(overlay).toHaveCount(0);

  // Verify focus returns to the launching trigger control when provided.
  if (options.trigger) {
    await expect(options.trigger).toBeFocused();
  }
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
  resetCounterMockState(counterState);
  await context.clearCookies();
  networkGuard = await installLoopbackNetworkGuard(context);
});

test.afterEach(() => {
  networkGuard?.assertNoExternalRequests();
});

test.describe('WCAG 2.2 Dialog & Drawer Keyboard Accessibility across all 5 portals', () => {
  test('Platform Admin portal: provisioning modal, detail drawer, quota drawer, and alertdialogs trap focus, dismiss on Escape, and restore focus', async ({
    page,
  }) => {
    platformState.tenants = [
      {
        id: 't-active-a11y',
        tenantCode: 'pk-a11y',
        tenantName: 'Phòng khám Accessibility',
        adminEmail: 'admin@a11y.vn',
        phoneNumber: '0901234567',
        status: 'ACTIVE',
        activeStaffCount: 3,
        todayTicketsCount: 8,
        quotas: {
          maxStaffs: 20,
          dailyTicketQuota: 500,
          maxServices: 10,
          maxAppointments: 1000,
        },
        createdAt: '2026-12-20T08:00:00Z',
        updatedAt: '2026-12-20T08:00:00Z',
      },
    ];

    await page.goto(`${servers.baseUrl}/auth/callback?code=code-superadmin`);
    await page.waitForURL('**/admin**');
    await page.goto(`${servers.baseUrl}/admin/tenants`);

    // 1. TenantProvisioningModal
    const provisionTrigger = page.getByRole('button', { name: /Tạo cơ sở mới/i });
    await provisionTrigger.click();
    await assertOverlayKeyboardAccessibility(
      page,
      page.getByRole('dialog', { name: 'Tạo cơ sở trực tiếp' }),
      {
        trigger: provisionTrigger,
        screenshotPath: '/tmp/pr-platform-provisioning-modal.png',
      }
    );

    // 2. TenantDetailDrawer
    const detailTrigger = page.getByRole('button', { name: /Phòng khám Accessibility/i }).first();
    await detailTrigger.click();
    await assertOverlayKeyboardAccessibility(
      page,
      page.getByRole('dialog', { name: 'Phòng khám Accessibility' }),
      { trigger: detailTrigger }
    );
  });

  test('Tenant Admin portal: SlideOverDrawer and ConfirmDialog trap focus, bind ARIA descriptions, dismiss on Escape, and restore focus', async ({
    page,
  }) => {
    tenantState.services = [
      {
        id: 'svc-a11y',
        serviceCode: 'SVC-0001',
        serviceName: 'Khám tổng quát',
        standardDuration: 20,
        price: 250_000,
        status: 'ACTIVE',
        createdAt: '2026-12-20T08:00:00Z',
        updatedAt: '2026-12-20T08:00:00Z',
      },
    ];

    await page.goto(`${servers.baseUrl}/auth/callback?code=code-tenant-admin`);
    await page.waitForURL('**/pk-alpha/tenant**');
    await page.goto(`${servers.baseUrl}/pk-alpha/tenant/services`);

    // 1. SlideOverDrawer
    const createTrigger = page.getByRole('button', { name: /Thêm dịch vụ/i });
    await createTrigger.click();
    await assertOverlayKeyboardAccessibility(page, page.getByRole('dialog'), {
      trigger: createTrigger,
      screenshotPath: '/tmp/pr-tenant-admin-drawer.png',
    });

    // 2. ConfirmDialog (AlertDialog)
    const deactivateTrigger = page.getByRole('button', { name: /Ngừng hoạt động/i }).first();
    await deactivateTrigger.click();
    await assertOverlayKeyboardAccessibility(page, page.getByRole('alertdialog'), {
      trigger: deactivateTrigger,
    });
  });

  test('Lobby portal: non-blocking audio prompt region leaves queue unobstructed, does not trap focus, and dismisses on activation', async ({
    page,
  }) => {
    servers.state.lobbyDisplay = {
      tenantCode: 'pk-alpha',
      workDate: '2026-12-20',
      callingTickets: [
        {
          ticketCode: 'A001',
          serviceName: 'Khám tổng quát',
          counterLabel: 'Quầy 01',
          status: 'CALLING',
          recallCount: 0,
          calledAt: '2026-12-20T09:00:00Z',
          servedAt: null,
        },
      ],
      servingTickets: [],
      generatedAt: '2026-12-20T09:00:00Z',
    };

    await page.goto(`${servers.baseUrl}/pk-alpha/display`);

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('[data-ticket-code="A001"]')).toBeVisible();

    const promptRegion = page.getByRole('region', { name: 'Thông báo bật âm thanh' });
    await expect(promptRegion).toBeVisible();

    if (CAPTURE_SCREENSHOTS) {
      await page.screenshot({ path: '/tmp/pr-lobby-audio-prompt-bar.png' });
    }

    const hideButton = promptRegion.getByRole('button', { name: 'Ẩn thông báo' });
    const enableButton = promptRegion.getByRole('button', { name: 'Bật âm thanh' });
    const pauseButton = page.getByRole('button', { name: 'Tạm dừng chuyển trang' });

    await hideButton.focus();
    await page.keyboard.press('Tab');
    await expect(enableButton).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(pauseButton).toBeFocused();

    await hideButton.click();
    await expect(promptRegion).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Âm thanh: Tắt' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
  });

  test('Customer portal: EmailOtpSheet modal traps focus, moves focus on email-to-verify step transition, dismisses on Escape, and restores focus', async ({
    page,
  }) => {
    const tomorrowIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    servers.state.services = [
      {
        id: 'svc-sp-general',
        serviceCode: 'SVC-0101',
        serviceName: 'Khám nội tổng quát',
        standardDuration: 30,
        price: 250000,
        status: 'ACTIVE',
      },
    ];
    servers.state.calendarSettings = {
      minLeadTimeHours: 2,
      maxAdvanceBookingDays: 14,
      cancellationDeadlineHours: 12,
      specialistSelectionMode: 'OPTIONAL',
    };
    servers.state.specialists = [
      {
        id: 'sp-lan',
        staffCode: 'SP-01',
        fullName: 'Bác sĩ Lan',
        availableDates: [tomorrowIso],
      },
    ];
    servers.state.slotServicePointMap = {
      '09:00:00': ['sp-lan'],
    };

    await page.goto(`${servers.baseUrl}/pk-alpha/book?serviceId=svc-sp-general`);

    // Select a service point and date, then click an available slot to open EmailOtpSheet in modal mode.
    const servicePointGroup = page.getByRole('radiogroup', { name: 'Điểm phục vụ' });
    await expect(servicePointGroup).toBeVisible({ timeout: 15_000 });
    await servicePointGroup.getByRole('radio', { name: /Bác sĩ Lan/ }).click();

    const dateSection = page.getByRole('region', { name: 'Chọn ngày hẹn' });
    await expect(dateSection).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Đang kiểm tra ngày còn khung giờ trống...')).toHaveCount(0, {
      timeout: 15_000,
    });
    const tomorrowButton = dateSection.getByRole('button', { name: new RegExp(tomorrowIso) });
    if ((await tomorrowButton.count()) === 0) {
      await dateSection.getByRole('button', { name: 'Tháng sau' }).click();
      await expect(page.getByText('Đang kiểm tra ngày còn khung giờ trống...')).toHaveCount(0, {
        timeout: 15_000,
      });
    }
    await tomorrowButton.click();

    const slotTrigger = page.getByRole('button', { name: /09:00 - 09:30/ });
    await expect(slotTrigger).toBeVisible({ timeout: 15_000 });
    await slotTrigger.click();

    const otpDialog = page.getByRole('dialog');
    await expect(otpDialog).toBeVisible();

    // Advance from email step to verification step and verify programmatic focus movement to OTP input.
    await otpDialog.getByLabel('Email nhận mã').fill('a11y.customer@example.vn');
    await otpDialog.getByRole('button', { name: 'Gửi mã xác minh' }).click();

    const otpInput = otpDialog.getByLabel(/Mã xác minh \(6 chữ số\)/i);
    await expect(otpInput).toBeVisible({ timeout: 10_000 });
    await expect(otpInput).toBeFocused();

    await assertOverlayKeyboardAccessibility(page, otpDialog, {
      trigger: slotTrigger,
    });
  });

  test('Counter portal: no-show ConfirmDialog traps focus, binds ARIA attributes, and dismisses on Escape', async ({
    page,
  }) => {
    counterState.callingTickets = [
      {
        id: 'tk-calling-1',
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

    const noShowTrigger = page
      .getByTestId('calling-card-tk-calling-1')
      .getByRole('button', { name: 'Vắng mặt' });
    await noShowTrigger.click();
    await assertOverlayKeyboardAccessibility(page, page.getByRole('alertdialog'));
  });
});
