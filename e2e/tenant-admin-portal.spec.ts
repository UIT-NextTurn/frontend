import { expect, test } from '@playwright/test';

import { type E2eServerHandle, startE2eServers } from './support/e2e-harness';
import {
  type TenantAdminMockState,
  createMockTenantAdminRoutes,
  createTenantAdminMockState,
  resetTenantAdminMockState,
} from './support/mock-tenant-admin-routes';
import { installLoopbackNetworkGuard, type LoopbackNetworkGuard } from './support/network-guard';

let servers: E2eServerHandle;
let tenantState: TenantAdminMockState;
let networkGuard: LoopbackNetworkGuard;

function getVietnamTodayIso(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '12';
  const d = parts.find((p) => p.type === 'day')?.value ?? '21';
  return `${y}-${m}-${d}`;
}

test.beforeAll(async () => {
  tenantState = createTenantAdminMockState();
  servers = await startE2eServers({
    extraRouteHandlers: createMockTenantAdminRoutes(tenantState),
  });
});

test.afterAll(async () => {
  await servers?.stop();
});

test.beforeEach(async ({ context }) => {
  servers.resetState();
  resetTenantAdminMockState(tenantState);
  await context.clearCookies();
  networkGuard = await installLoopbackNetworkGuard(context);
});

test.afterEach(() => {
  networkGuard?.assertNoExternalRequests();
});

test.describe('Tenant Administrator Portal E2E', () => {
  test('streams live SSE overview updates after opaque BFF stream bootstrap', async ({ page }) => {
    const initialSnapshotEvent = {
      eventType: 'INITIAL_SNAPSHOT',
      reason: null,
      scope: 'TENANT',
      tenantCode: 'pk-alpha',
      occurredAt: '2026-12-20T09:00:05Z',
      tenantOverview: {
        ...tenantState.overview,
        totalTickets: 12,
        waitingTickets: 4,
      },
    };
    servers.state.tenantDashboardInitialEvent = initialSnapshotEvent;

    await page.goto(`${servers.baseUrl}/auth/callback?code=code-tenant-admin`);
    await page.waitForURL('**/pk-alpha/tenant');

    await expect(page.locator('[data-kpi="total-tickets"]')).toContainText('12');
    await expect(page.locator('[data-kpi="queue-load"]')).toContainText('4');

    await servers.sse.waitForTenantDashboardClient();
    expect(tenantState.streamTokenCalls).toBe(1);
    expect(tenantState.streamSessionCalls).toBe(1);

    // Emit live delta event via mock-sse-hub and verify KPI ledger updates without reload.
    servers.sse.emitTenantDashboardEvent('TICKET_ISSUED', {
      eventType: 'TICKET_ISSUED',
      reason: 'walk-in-issued',
      scope: 'TENANT',
      tenantCode: 'pk-alpha',
      occurredAt: '2026-12-20T09:02:00Z',
      tenantOverview: {
        ...tenantState.overview,
        generatedAt: '2026-12-20T09:02:00Z',
        totalTickets: 15,
        waitingTickets: 7,
      },
    });

    await expect(page.locator('[data-kpi="total-tickets"]')).toContainText('15');
    await expect(page.locator('[data-kpi="queue-load"]')).toContainText('7');
  });

  test('handles /services and /staff CRUD, nuqs URL persistence, and client/BFF sort-key whitelist fallback', async ({
    page,
  }) => {
    tenantState.services = [
      {
        id: 'svc-1',
        serviceCode: 'SVC-0001',
        serviceName: 'Khám tổng quát',
        standardDuration: 30,
        price: 200000,
        status: 'ACTIVE',
        createdAt: '2026-12-20T08:00:00Z',
        updatedAt: '2026-12-20T08:00:00Z',
      },
    ];
    tenantState.staff = [
      {
        id: 'stf-1',
        staffCode: 'STF-0001',
        keycloakUserId: null,
        fullName: 'Bác sĩ Lan',
        email: 'lan@pk-alpha.vn',
        phoneNumber: '0901234567',
        role: 'SPECIALIST',
        status: 'ACTIVE',
        assignedServices: [],
        createdAt: '2026-12-20T08:00:00Z',
        updatedAt: '2026-12-20T08:00:00Z',
      },
    ];

    await page.goto(`${servers.baseUrl}/auth/callback?code=code-tenant-admin`);
    await page.waitForURL('**/pk-alpha/tenant');

    // BFF sort-key whitelist fallback prevents invalid sort keys from hitting backend (no 500 SYS_005).
    const servicesSortRes = await page.request.get(
      `${servers.baseUrl}/api/tenant/services?sort=evilSqlKey&dir=SIDEWAYS`
    );
    expect(servicesSortRes.status()).toBe(200);
    expect(tenantState.serviceListQueries[0]).toContain('sort=serviceCode%2Casc');
    expect(tenantState.serviceListQueries[0]).not.toContain('evilSqlKey');

    const staffSortRes = await page.request.get(
      `${servers.baseUrl}/api/tenant/staff?sort=badStaffKey&dir=INVALID`
    );
    expect(staffSortRes.status()).toBe(200);
    expect(tenantState.staffListQueries[0]).toContain('sort=staffCode%2Casc');
    expect(tenantState.staffListQueries[0]).not.toContain('badStaffKey');

    // /services CRUD + client/BFF sort fallback + nuqs URL persistence.
    tenantState.serviceListQueries = [];
    const clientServiceUrls: string[] = [];
    const clientStaffUrls: string[] = [];
    const onBrowserRequest = (request: { url: () => string }) => {
      const parsed = new URL(request.url());
      const currentPath = new URL(page.url()).pathname;
      if (parsed.pathname === '/api/tenant/services' && currentPath.endsWith('/services')) {
        clientServiceUrls.push(parsed.search);
      } else if (parsed.pathname === '/api/tenant/staff' && currentPath.endsWith('/staff')) {
        clientStaffUrls.push(parsed.search);
      }
    };
    page.on('request', onBrowserRequest);

    await page.goto(
      `${servers.baseUrl}/pk-alpha/tenant/services?sort=badKey&dir=up&status=ACTIVE&page=1`
    );
    await expect(page.getByRole('heading', { name: 'Danh mục dịch vụ' })).toBeVisible();
    await expect(page.getByText('Khám tổng quát')).toBeVisible();
    await expect.poll(() => clientServiceUrls.length).toBeGreaterThan(0);
    expect(clientServiceUrls[0]).toContain('sort=serviceCode');
    expect(clientServiceUrls[0]).toContain('dir=asc');
    expect(clientServiceUrls[0]).not.toContain('badKey');
    expect(clientServiceUrls[0]).not.toContain('dir=up');
    await expect.poll(() => tenantState.serviceListQueries.length).toBeGreaterThan(0);
    expect(tenantState.serviceListQueries[0]).toContain('sort=serviceCode%2Casc');
    expect(tenantState.serviceListQueries[0]).not.toContain('badKey');
    await expect.poll(() => page.url()).toContain('status=ACTIVE');
    await expect.poll(() => page.url()).not.toContain('badKey');
    await expect.poll(() => page.url()).not.toContain('dir=up');

    // Keyword filter persists via nuqs across reload.
    await page.getByLabel('Tìm kiếm dịch vụ').fill('Khám');
    await expect.poll(() => page.url()).toContain('keyword=Kh');
    await page.reload();
    await expect(page.getByLabel('Tìm kiếm dịch vụ')).toHaveValue('Khám');

    // Create Service.
    await page.getByRole('button', { name: 'Thêm dịch vụ' }).click();
    await page.locator('#serviceName').fill('Khám tim mạch');
    await page.locator('#standardDuration').fill('45');
    await page.locator('#price').fill('350000');
    await page.getByRole('button', { name: 'Tạo dịch vụ' }).click();
    await expect(page.getByText('Khám tim mạch')).toBeVisible();

    // Edit Service.
    await page.getByRole('button', { name: 'Chỉnh sửa Khám tim mạch' }).click();
    await page.locator('#serviceName').fill('Khám tim mạch nâng cao');
    await page.getByRole('button', { name: 'Lưu thay đổi' }).click();
    await expect(page.getByText('Khám tim mạch nâng cao')).toBeVisible();

    // Soft-deactivate Service.
    await page.getByRole('button', { name: 'Ngừng hoạt động Khám tim mạch nâng cao' }).click();
    await page.getByRole('button', { name: 'Xác nhận ngừng hoạt động' }).click();
    await expect(page.getByText('Khám tim mạch nâng cao')).toHaveCount(0);

    // /staff CRUD + client/BFF sort fallback + soft-delete hardDelete=false enforcement.
    tenantState.staffListQueries = [];
    await page.goto(`${servers.baseUrl}/pk-alpha/tenant/staff?sort=badStaff&role=SPECIALIST`);
    await expect(page.getByRole('heading', { name: 'Nhân sự' })).toBeVisible();
    await expect(page.getByText('Bác sĩ Lan')).toBeVisible();
    await expect.poll(() => clientStaffUrls.length).toBeGreaterThan(0);
    expect(clientStaffUrls[0]).toContain('sort=staffCode');
    expect(clientStaffUrls[0]).toContain('dir=asc');
    expect(clientStaffUrls[0]).not.toContain('badStaff');
    await expect.poll(() => tenantState.staffListQueries.length).toBeGreaterThan(0);
    expect(tenantState.staffListQueries[0]).toContain('sort=staffCode%2Casc');
    expect(tenantState.staffListQueries[0]).not.toContain('badStaff');
    await expect.poll(() => page.url()).toContain('role=SPECIALIST');
    await expect.poll(() => page.url()).not.toContain('badStaff');
    page.off('request', onBrowserRequest);

    await page.getByRole('button', { name: 'Thêm nhân sự' }).click();
    await page.locator('#staff-fullName').fill('Bác sĩ Minh');
    await page.locator('#staff-email').fill('minh@pk-alpha.vn');
    await page.locator('#staff-phoneNumber').fill('0912345678');
    await page.locator('#staff-role').selectOption('SPECIALIST');
    await page.getByRole('button', { name: 'Tạo nhân sự' }).click();
    await expect(page.getByText('Bác sĩ Minh')).toBeVisible();

    // Edit Staff (verifies PUT flow while keeping display name intact for soft-delete below).
    await page.getByRole('button', { name: 'Chỉnh sửa Bác sĩ Minh' }).click();
    await page.locator('#staff-phoneNumber').fill('0912345679');
    await page.getByRole('button', { name: 'Lưu thay đổi' }).click();
    await expect(page.locator('tr', { hasText: 'Bác sĩ Minh' })).toContainText('0912345679');

    await page.getByRole('button', { name: 'Ngừng hoạt động Bác sĩ Minh' }).click();
    await page.getByRole('button', { name: 'Xác nhận ngừng hoạt động' }).click();
    const deactivatedRow = page.locator('tr', { hasText: 'Bác sĩ Minh' });
    await expect(deactivatedRow).toContainText('Ngừng hoạt động');
    await expect.poll(() => tenantState.staffDeleteQueries.length).toBe(1);
    expect(tenantState.staffDeleteQueries[0]).toContain('hardDelete=false');
  });

  test('persists nuqs page=2 pagination and active status filter across reload on /services', async ({
    page,
  }) => {
    tenantState.services = [...Array(21).keys()].map((index) => {
      const seq = String(index + 1).padStart(4, '0');
      return {
        id: `svc-p-${index + 1}`,
        serviceCode: `SVC-${seq}`,
        serviceName: `Dịch vụ kiểm thử ${seq}`,
        standardDuration: 30,
        price: 150000,
        status: 'ACTIVE' as const,
        createdAt: '2026-12-20T08:00:00Z',
        updatedAt: '2026-12-20T08:00:00Z',
      };
    });

    await page.goto(`${servers.baseUrl}/auth/callback?code=code-tenant-admin`);
    await page.waitForURL('**/pk-alpha/tenant');
    await page.goto(`${servers.baseUrl}/pk-alpha/tenant/services?status=ACTIVE`);

    await expect(page.getByText('Dịch vụ kiểm thử 0001')).toBeVisible();
    await page.getByRole('button', { name: 'Trang tiếp' }).click();

    await expect.poll(() => page.url()).toContain('page=2');
    await expect.poll(() => page.url()).toContain('status=ACTIVE');
    await expect(page.getByText('Dịch vụ kiểm thử 0021')).toBeVisible();

    await page.reload();
    await expect.poll(() => page.url()).toContain('page=2');
    await expect.poll(() => page.url()).toContain('status=ACTIVE');
    await expect(page.getByText('Dịch vụ kiểm thử 0021')).toBeVisible();
    await expect(page.getByText('Dịch vụ kiểm thử 0001')).toHaveCount(0);
  });

  test('disables Hủy ca when bookedCount > 0 and offers Chỉnh sửa giờ recovery on 500 SYS_005', async ({
    page,
  }) => {
    const todayIso = getVietnamTodayIso();

    tenantState.services = [
      {
        id: 'svc-1',
        serviceCode: 'SVC-0001',
        serviceName: 'Khám tổng quát',
        standardDuration: 30,
        price: 200000,
        status: 'ACTIVE',
        createdAt: '2026-12-20T08:00:00Z',
        updatedAt: '2026-12-20T08:00:00Z',
      },
    ];
    tenantState.staff = [
      {
        id: 'sp-1',
        staffCode: 'SP-01',
        keycloakUserId: null,
        fullName: 'Bác sĩ Lan',
        email: 'lan@pk-alpha.vn',
        phoneNumber: '0901234567',
        role: 'SPECIALIST',
        status: 'ACTIVE',
        assignedServices: [],
        createdAt: '2026-12-20T08:00:00Z',
        updatedAt: '2026-12-20T08:00:00Z',
      },
    ];
    tenantState.shifts = [
      {
        id: 'shift-booked',
        staffId: 'sp-1',
        staffCode: 'SP-01',
        staffFullName: 'Bác sĩ Lan',
        serviceId: 'svc-1',
        serviceName: 'Khám tổng quát',
        workDate: todayIso,
        shiftStart: '08:00:00',
        shiftEnd: '12:00:00',
        status: 'SCHEDULED',
        createdAt: '2026-12-20T08:00:00Z',
      },
      {
        id: 'shift-sys005',
        staffId: 'sp-1',
        staffCode: 'SP-01',
        staffFullName: 'Bác sĩ Lan',
        serviceId: 'svc-1',
        serviceName: 'Khám tổng quát',
        workDate: todayIso,
        shiftStart: '13:00:00',
        shiftEnd: '17:00:00',
        status: 'SCHEDULED',
        createdAt: '2026-12-20T08:00:00Z',
      },
    ];
    tenantState.slots = [
      {
        id: 'slot-booked-1',
        serviceId: 'svc-1',
        serviceName: 'Khám tổng quát',
        workDate: todayIso,
        slotStart: '09:00:00',
        slotEnd: '09:30:00',
        capacityPerSlot: 2,
        bookedCount: 2,
        availableCount: 0,
        status: 'BOOKED',
      },
      {
        id: 'slot-free-1',
        serviceId: 'svc-1',
        serviceName: 'Khám tổng quát',
        workDate: todayIso,
        slotStart: '14:00:00',
        slotEnd: '14:30:00',
        capacityPerSlot: 2,
        bookedCount: 0,
        availableCount: 2,
        status: 'AVAILABLE',
      },
    ];
    tenantState.shiftCancelSys005Ids.add('shift-sys005');

    await page.goto(`${servers.baseUrl}/auth/callback?code=code-tenant-admin`);
    await page.waitForURL('**/pk-alpha/tenant');
    await page.goto(`${servers.baseUrl}/pk-alpha/tenant/schedule`);

    await expect(page.getByRole('heading', { name: 'Lịch ca làm việc' })).toBeVisible();
    await expect(page.getByText('Bác sĩ Lan')).toBeVisible();

    // 1. Booked shift disables Hủy ca confirm button with tooltip.
    await page.getByRole('button', { name: 'Hủy ca 08:00' }).click();
    const bookedDialog = page.getByRole('alertdialog');
    await expect(bookedDialog).toBeVisible();
    const bookedConfirm = bookedDialog.getByRole('button', { name: 'Xác nhận hủy ca' });
    await expect(bookedConfirm).toBeDisabled();
    await expect(bookedConfirm).toHaveAttribute(
      'title',
      'Ca đã có lịch hẹn nên tạm thời không thể hủy.'
    );
    await expect(bookedDialog.getByRole('alert')).toContainText(
      'Ca đã có lịch hẹn nên tạm thời không thể hủy.'
    );
    await bookedDialog.getByRole('button', { name: 'Hủy', exact: true }).click();

    // 2. 500 SYS_005 fallback displays recovery copy with Chỉnh sửa giờ CTA.
    await page.getByRole('button', { name: 'Hủy ca 13:00' }).click();
    const sys005Dialog = page.getByRole('alertdialog');
    await expect(sys005Dialog).toBeVisible();
    await sys005Dialog.getByRole('button', { name: 'Xác nhận hủy ca' }).click();
    await expect(sys005Dialog.getByRole('alert')).toContainText(
      'Không thể hủy ca vì ca đã có lịch sử lịch hẹn. Vui lòng chỉnh sửa giờ hoặc liên hệ hỗ trợ kỹ thuật.'
    );
    const editFallbackButton = sys005Dialog.getByRole('button', { name: 'Chỉnh sửa giờ' });
    await expect(editFallbackButton).toBeVisible();
    await editFallbackButton.click();
    await expect(page.getByRole('dialog')).toContainText('Chỉnh sửa');
  });

  test('sanitizes analytics CSV/XLSX export headers, sorts staffLeaderboard with Chưa phục vụ badge, and renders truthful notification badges', async ({
    page,
  }) => {
    // Intentionally inverted order from backend to prove client-side defensive sort.
    tenantState.staffLeaderboard = [
      {
        staffId: 'stf-zero',
        staffCode: 'STF-0003',
        staffName: 'Nhân viên Chưa Phục Vụ',
        servedCount: 0,
        avgServeMinutes: 0,
        overtimeCount: 0,
        totalFeedbackCount: 0,
        positiveFeedbackCount: 0,
        positiveFeedbackRate: null,
      },
      {
        staffId: 'stf-mid',
        staffCode: 'STF-0002',
        staffName: 'Bác sĩ Hai',
        servedCount: 5,
        avgServeMinutes: 12,
        overtimeCount: 0,
        totalFeedbackCount: 4,
        positiveFeedbackCount: 3,
        positiveFeedbackRate: 75,
      },
      {
        staffId: 'stf-top',
        staffCode: 'STF-0001',
        staffName: 'Bác sĩ Một',
        servedCount: 12,
        avgServeMinutes: 10,
        overtimeCount: 0,
        totalFeedbackCount: 10,
        positiveFeedbackCount: 10,
        positiveFeedbackRate: 100,
      },
    ];

    tenantState.notificationLogs = [
      {
        id: 'log-push',
        appointmentId: null,
        appointmentCode: null,
        ticketId: 'tkt-1',
        ticketCode: 'A001',
        recipientContact: '0901112222',
        channel: 'PUSH',
        templateCode: 'TICKET_CALLED_ALERT',
        messagePayload: 'Mời khách phiếu A001 đến Quầy 01',
        status: 'SUCCESS',
        errorMessage: null,
        sentAt: '2026-12-20T09:00:00Z',
      },
      {
        id: 'log-sms',
        appointmentId: null,
        appointmentCode: null,
        ticketId: 'tkt-2',
        ticketCode: 'A002',
        recipientContact: '0903334444',
        channel: 'SMS',
        templateCode: 'TICKET_CALLED_ALERT',
        messagePayload: 'Mời khách phiếu A002 đến Quầy 02',
        status: 'SUCCESS',
        errorMessage: null,
        sentAt: '2026-12-20T09:01:00Z',
      },
      {
        id: 'log-email-ok',
        appointmentId: 'apt-1',
        appointmentCode: 'APT-0001',
        ticketId: null,
        ticketCode: null,
        recipientContact: 'khach@example.com',
        channel: 'EMAIL',
        templateCode: 'APT_REMINDER_24H',
        messagePayload: 'Nhắc lịch hẹn APT-0001',
        status: 'SUCCESS',
        errorMessage: null,
        sentAt: '2026-12-20T09:02:00Z',
      },
      {
        id: 'log-email-fail',
        appointmentId: 'apt-2',
        appointmentCode: 'APT-0002',
        ticketId: null,
        ticketCode: null,
        recipientContact: 'loi@example.com',
        channel: 'EMAIL',
        templateCode: 'APT_REMINDER_1H',
        messagePayload: null,
        status: 'FAILED',
        errorMessage: 'SMTP timeout',
        sentAt: '2026-12-20T09:03:00Z',
      },
    ];

    await page.goto(`${servers.baseUrl}/auth/callback?code=code-tenant-admin`);
    await page.waitForURL('**/pk-alpha/tenant');

    // 1. Analytics performance tab: verify defensive sort + Chưa phục vụ badge.
    await page.goto(`${servers.baseUrl}/pk-alpha/tenant/analytics?tab=performance`);
    const rows = page.getByTestId('staff-leaderboard-row');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toHaveAttribute('data-staff-code', 'STF-0001');
    await expect(rows.nth(1)).toHaveAttribute('data-staff-code', 'STF-0002');
    await expect(rows.nth(2)).toHaveAttribute('data-staff-code', 'STF-0003');
    await expect(rows.nth(2)).toContainText('Chưa phục vụ');

    // 2. Verify CSV and XLSX export headers: sanitized filename + Cache-Control: no-store.
    for (const format of ['CSV', 'XLSX'] as const) {
      const exportRes = await page.request.get(
        `${servers.baseUrl}/api/tenant/analytics/export?format=${format}&preset=TODAY`
      );
      expect(exportRes.status()).toBe(200);
      expect(exportRes.headers()['cache-control']).toBe('no-store');
      const disposition = exportRes.headers()['content-disposition'] ?? '';
      expect(disposition).toMatch(/^attachment; filename="[A-Za-z0-9._-]+"$/);
      expect(disposition).not.toContain('..');
      expect(disposition).not.toContain('<');
      expect(disposition).not.toContain('>');
    }

    // 3. Notifications: read-only APT_CONFIRMATION (Chưa được áp dụng) + truthful Đã ghi nhận badges.
    await page.goto(`${servers.baseUrl}/pk-alpha/tenant/notifications`);
    await expect(page.getByTestId('template-editor')).toHaveAttribute('data-readonly', 'true');
    await expect(page.getByTestId('template-unapplied-badge')).toHaveText('Chưa được áp dụng');
    await expect(page.locator('#notification-template-body')).toHaveAttribute('readonly', '');
    await expect(page.getByRole('button', { name: 'Lưu mẫu thông báo' })).toHaveCount(0);

    const logRows = page.getByTestId('notification-log-row');
    await expect(logRows).toHaveCount(4);
    await expect(page.locator('[data-channel="PUSH"] [data-testid="log-status-badge"]')).toHaveText(
      'Đã ghi nhận'
    );
    await expect(page.locator('[data-channel="SMS"] [data-testid="log-status-badge"]')).toHaveText(
      'Đã ghi nhận'
    );
    await expect(
      page.locator('[data-channel="EMAIL"][data-status="SUCCESS"] [data-testid="log-status-badge"]')
    ).toHaveText('Thành công');
    await expect(
      page.locator('[data-channel="EMAIL"][data-status="FAILED"] [data-testid="log-status-badge"]')
    ).toHaveText('Thất bại');
  });

  test('translates vertical mouse-wheel scrolling into horizontal scroll on the overflowing week calendar', async ({
    page,
  }) => {
    const todayIso = getVietnamTodayIso();
    tenantState.shifts = [
      {
        id: 'shift-wheel-1',
        staffId: 'stf-1',
        staffCode: 'STF-001',
        staffFullName: 'Bác sĩ Lan',
        serviceId: 'svc-1',
        serviceName: 'Khám tổng quát',
        workDate: todayIso,
        shiftStart: '08:00:00',
        shiftEnd: '12:00:00',
        status: 'SCHEDULED',
        createdAt: `${todayIso} 07:00:00`,
      },
      {
        id: 'shift-wheel-2',
        staffId: 'stf-1',
        staffCode: 'STF-001',
        staffFullName: 'Bác sĩ Lan',
        serviceId: 'svc-1',
        serviceName: 'Khám tổng quát',
        workDate: todayIso,
        shiftStart: '13:30:00',
        shiftEnd: '17:00:00',
        status: 'SCHEDULED',
        createdAt: `${todayIso} 07:00:00`,
      },
    ];

    await page.goto(`${servers.baseUrl}/auth/callback?code=code-tenant-admin`);
    await page.waitForURL('**/pk-alpha/tenant');
    await page.goto(`${servers.baseUrl}/pk-alpha/tenant/schedule`);

    await expect(page.getByRole('heading', { name: 'Lịch ca làm việc' })).toBeVisible();
    await expect(page.getByText('Bác sĩ Lan')).toBeVisible();

    const scrollContainer = page.getByTestId('schedule-calendar-scroll');
    await expect(scrollContainer).toBeVisible();

    const initialMetrics = await scrollContainer.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      scrollLeft: el.scrollLeft,
      pageOverflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }));

    expect(initialMetrics.scrollWidth).toBeGreaterThan(initialMetrics.clientWidth);
    expect(initialMetrics.scrollLeft).toBe(0);
    expect(initialMetrics.pageOverflowX).toBeLessThanOrEqual(1);

    const box = await scrollContainer.boundingBox();
    expect(box).not.toBeNull();
    if (!box) {
      return;
    }

    await page.mouse.move(box.x + box.width / 2, box.y + Math.min(box.height / 2, 120));
    await page.mouse.wheel(0, 180);

    await expect.poll(() => scrollContainer.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);

    const scrolledRight = await scrollContainer.evaluate((el) => el.scrollLeft);

    await page.mouse.wheel(0, -80);

    await expect
      .poll(() => scrollContainer.evaluate((el) => el.scrollLeft))
      .toBeLessThan(scrolledRight);
  });

  test('supports keyboard scrolling on empty week schedule, semantic row headers, expanded chart tables, and read-only admin tables', async ({
    page,
  }) => {
    tenantState.staff = [
      {
        id: 'stf-1',
        staffCode: 'STF-0001',
        keycloakUserId: null,
        fullName: 'Bác sĩ Lan',
        email: 'lan@pk-alpha.vn',
        phoneNumber: '0901234567',
        role: 'SPECIALIST',
        status: 'ACTIVE',
        assignedServices: [],
        createdAt: '2026-12-20T08:00:00Z',
        updatedAt: '2026-12-20T08:00:00Z',
      },
    ];
    tenantState.shifts = [];
    tenantState.staffLeaderboard = [
      {
        staffId: 'stf-1',
        staffCode: 'STF-0001',
        staffName: 'Bác sĩ Lan',
        servedCount: 12,
        avgServeMinutes: 14,
        overtimeCount: 1,
        totalFeedbackCount: 5,
        positiveFeedbackCount: 4,
        positiveFeedbackRate: 80,
      },
    ];

    await page.goto(`${servers.baseUrl}/auth/callback?code=code-tenant-admin`);
    await page.waitForURL('**/pk-alpha/tenant');
    await page.goto(`${servers.baseUrl}/pk-alpha/tenant/schedule`);

    await expect(page.getByRole('heading', { name: 'Lịch ca làm việc' })).toBeVisible();
    const rowHeader = page.getByRole('rowheader', { name: /Bác sĩ Lan/ });
    await expect(rowHeader).toBeVisible();
    await expect(rowHeader).toHaveAttribute('scope', 'row');

    const scrollContainer = page.getByTestId('schedule-calendar-scroll');
    await expect(scrollContainer).toHaveAttribute('role', 'region');
    await expect(scrollContainer).toHaveAttribute('tabindex', '0');

    // Focus the button right before the schedule table and Tab into the scroll region.
    await page.getByRole('button', { name: 'Hôm nay' }).focus();
    await page.keyboard.press('Tab');
    await expect(scrollContainer).toBeFocused();

    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => scrollContainer.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);

    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => scrollContainer.evaluate((el) => el.scrollLeft)).toBe(0);

    // Verify expanded chart table and read-only analytics table expose focusable regions.
    await page.goto(`${servers.baseUrl}/pk-alpha/tenant/analytics`);
    const toggleButtons = page.getByRole('button', { name: 'Xem bảng dữ liệu' });
    await expect(toggleButtons.first()).toBeVisible();
    const tableContainerId = await toggleButtons.first().getAttribute('aria-controls');
    expect(tableContainerId).toBeTruthy();

    const chartTableContainer = page.locator(`#${tableContainerId}`);
    await expect(chartTableContainer).not.toHaveAttribute('tabindex', '0');
    await expect(chartTableContainer).not.toHaveAttribute('role', 'region');

    await toggleButtons.first().click();
    await expect(chartTableContainer).toHaveAttribute('tabindex', '0');
    await expect(chartTableContainer).toHaveAttribute('role', 'region');

    await page.getByRole('tab', { name: 'Hiệu suất dịch vụ và nhân sự' }).click();
    await expect(
      page.getByRole('region', { name: 'Bảng dữ liệu xếp hạng nhân sự' })
    ).toHaveAttribute('tabindex', '0');
  });
});
