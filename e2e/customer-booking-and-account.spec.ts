import { readFile } from 'node:fs/promises';

import { expect, type Locator, type Page, test } from '@playwright/test';

import {
  type E2eServerHandle,
  type MockAppointmentRecord,
  startE2eServers,
} from './support/e2e-harness';
import { installLoopbackNetworkGuard, type LoopbackNetworkGuard } from './support/network-guard';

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
  networkGuard = await installLoopbackNetworkGuard(context);
});

test.afterEach(() => {
  networkGuard?.assertNoExternalRequests();
});

function getIsoDateUtcOffset(daysOffset: number): string {
  return new Date(Date.now() + daysOffset * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function getTomorrowIsoUtc(): string {
  return getIsoDateUtcOffset(1);
}

type CalendarScope = Page | Locator;

async function revealCalendarDate(scope: CalendarScope, targetIso: string): Promise<Locator> {
  const dateSection = scope.getByRole('region', { name: 'Chọn ngày hẹn' });
  await expect(dateSection).toBeVisible({ timeout: 15_000 });
  const loadingText = scope.getByText('Đang kiểm tra ngày còn khung giờ trống...');
  await expect(loadingText).toHaveCount(0, { timeout: 15_000 });
  const targetMonthKey = targetIso.slice(0, 7);

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const targetButton = dateSection.getByRole('button', { name: new RegExp(targetIso) });
    if ((await targetButton.count()) > 0) {
      return targetButton;
    }
    const captionText = (await dateSection.getByText(/Tháng \d+\/\d{4}/).textContent()) ?? '';
    const captionMatch = /Tháng (\d+)\/(\d{4})/.exec(captionText);
    if (!captionMatch) {
      break;
    }
    const [, monthText, yearText] = captionMatch;
    if (!monthText || !yearText) {
      break;
    }
    const visibleMonthKey = `${yearText}-${monthText.padStart(2, '0')}`;
    const navButton = dateSection.getByRole('button', {
      name: visibleMonthKey < targetMonthKey ? 'Tháng sau' : 'Tháng trước',
    });
    await expect(navButton).not.toHaveAttribute('aria-disabled', 'true');
    await navButton.click();
    await expect(loadingText).toHaveCount(0, { timeout: 15_000 });
  }

  throw new Error(`Calendar date ${targetIso} was not reachable within the booking window.`);
}

async function selectCalendarDate(scope: CalendarScope, targetIso: string): Promise<void> {
  const targetButton = await revealCalendarDate(scope, targetIso);
  await expect(targetButton).toBeEnabled({ timeout: 15_000 });
  await targetButton.click();
}

async function expectCalendarAvailabilitySettled(scope: CalendarScope): Promise<void> {
  const dateSection = scope.getByRole('region', { name: 'Chọn ngày hẹn' });
  await expect(scope.getByText('Đang kiểm tra ngày còn khung giờ trống...')).toHaveCount(0, {
    timeout: 15_000,
  });
  await expect(dateSection.locator('button[data-day]:not([disabled])').first()).toBeVisible({
    timeout: 15_000,
  });
}

async function selectBookingDate(page: Page, targetIso: string): Promise<void> {
  await selectCalendarDate(page, targetIso);
}

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const widths = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(widths.scrollWidth).toBeLessThanOrEqual(widths.clientWidth);
}

async function completeEmailOtpModal(page: Page, email: string, otp: string): Promise<void> {
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Email nhận mã').fill(email);
  await dialog.getByRole('button', { name: 'Gửi mã xác minh' }).click();
  await dialog.getByLabel('Mã xác minh (6 chữ số)').fill(otp);
  await dialog.getByRole('button', { name: 'Xác nhận mã' }).click();
}

test.describe('End-user Customer Discovery, OTP Booking, Delegated Isolation, and Account Ledger E2E', () => {
  test('enforces Email OTP before hold, creates a Service Point-first Appointment, and reveals memory-only QR', async ({
    page,
  }) => {
    const tomorrowIso = getTomorrowIsoUtc();
    servers.state.services = [
      {
        id: 'svc-sp-general',
        serviceCode: 'SVC-0101',
        serviceName: 'Khám nội tổng quát',
        standardDuration: 30,
        price: 250000,
        status: 'ACTIVE',
      },
      {
        id: 'svc-sp-lab',
        serviceCode: 'SVC-0102',
        serviceName: 'Xét nghiệm máu',
        standardDuration: 20,
        price: 150000,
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
      {
        id: 'sp-c302',
        staffCode: 'SP-02',
        fullName: 'Phòng C302',
        availableDates: [tomorrowIso],
      },
    ];
    servers.state.slotServicePointMap = {
      '09:00:00': ['sp-lan'],
      '10:00:00': ['sp-lan', 'sp-c302'],
    };

    // 1. Service Discovery on /<tenantSlug>
    await page.goto(`${servers.baseUrl}/pk-alpha`);
    await expect(page.getByRole('heading', { name: 'Chọn dịch vụ đặt hẹn' })).toBeVisible();
    await expect(page.getByText('Khám nội tổng quát')).toBeVisible();
    await expect(page.getByText('Xét nghiệm máu')).toBeVisible();

    await page.getByRole('link', { name: 'Đặt lịch hẹn cho Khám nội tổng quát' }).click();
    await page.waitForURL('**/pk-alpha/book?serviceId=svc-sp-general');

    // 2. Step 1: Service Point-first selection before date
    const servicePointGroup = page.getByRole('radiogroup', { name: 'Điểm phục vụ' });
    await expect(servicePointGroup).toBeVisible();
    await servicePointGroup.getByRole('radio', { name: /Phòng C302/ }).click();
    await selectBookingDate(page, tomorrowIso);

    // Only 10:00 - 10:30 includes Phòng C302; 09:00 - 09:30 is filtered out.
    await expect(page.getByRole('button', { name: /10:00 - 10:30/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /09:00 - 09:30/ })).toHaveCount(0);

    // Switch back to Step 1 and pick Bác sĩ Lan, who covers 09:00 - 09:30.
    await page.getByRole('button', { name: 'Thay đổi' }).click();
    await page
      .getByRole('radiogroup', { name: 'Điểm phục vụ' })
      .getByRole('radio', { name: /Bác sĩ Lan/ })
      .click();
    await selectBookingDate(page, tomorrowIso);

    // 3. Step 2: Clicking a slot without a session opens Email OTP BEFORE any POST .../hold
    expect(servers.state.holdCalls).toHaveLength(0);
    await page.getByRole('button', { name: /09:00 - 09:30/ }).click();

    await expect(page.getByRole('dialog')).toContainText('Xác minh email để giữ chỗ');
    expect(servers.state.holdCalls).toHaveLength(0);

    await completeEmailOtpModal(page, 'khach.self@example.vn', '123456');

    // Hold fires strictly AFTER Email OTP verification succeeds.
    await expect(page.getByLabel('Email xác nhận')).toBeVisible({ timeout: 15_000 });
    expect(servers.state.otpSendCalls).toHaveLength(1);
    expect(servers.state.otpVerifyCalls).toHaveLength(1);
    expect(servers.state.holdCalls).toHaveLength(1);

    // 4. Step 3: Contact details and Appointment creation with requestedProviderId
    await expect(page.getByText('Bác sĩ Lan')).toBeVisible();
    const emailInput = page.getByLabel('Email xác nhận');
    await expect(emailInput).toHaveAttribute('readonly', '');
    await expect(emailInput).toHaveValue('khach.self@example.vn');

    await page.getByLabel('Họ và tên').fill('Nguyễn Minh Khang');
    await page.getByLabel('Số điện thoại liên hệ').fill('0901234567');
    await page.getByLabel('Nhập lại số điện thoại').fill('0901234567');
    await page
      .getByRole('checkbox', {
        name: /Tôi xác nhận số điện thoại này dùng để liên hệ và tra cứu lịch hẹn/i,
      })
      .click();
    await page.getByRole('button', { name: 'Xác nhận đặt hẹn' }).click();

    // 5. Confirmation and memory-only QR reveal
    await page.waitForURL('**/pk-alpha/appointments/APT-20261220-0001');
    expect(servers.state.createAppointmentCalls).toHaveLength(1);
    expect(servers.state.createAppointmentCalls[0]?.requestedProviderId).toBe('sp-lan');

    await expect(page.getByText('Đặt lịch thành công')).toBeVisible();
    await expect(page.getByText('Bác sĩ Lan')).toBeVisible();
    await expect(page.getByTestId('appointment-qr-blurred')).toBeVisible();

    await page.getByRole('button', { name: 'Xác minh để hiện mã' }).click();
    await expect(page.getByTestId('appointment-qr-token')).toHaveText('qr-e2e-0001');

    // Download the revealed booking QR code as a standalone SVG file.
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Tải mã QR (SVG)' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('nextturn-qr-apt-20261220-0001.svg');
    const downloadedPath = await download.path();
    expect(downloadedPath).toBeTruthy();
    const downloadedSvg = await readFile(downloadedPath!, 'utf8');
    expect(downloadedSvg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(downloadedSvg).toContain('viewBox="');
    expect(downloadedSvg).toContain('<path');
    expect(downloadedSvg).not.toContain('var(--');

    // Assert QR token and raw phone never leak to storage, cookies, or URL, and ledger stays 8-field clean.
    const clientStorageAudit = await page.evaluate(() => {
      const ledgerRaw = window.localStorage.getItem('nt.ledger.v1');
      return {
        href: window.location.href,
        documentCookie: document.cookie,
        ledgerRaw,
        sessionStorageJoined: Object.values(window.sessionStorage).join('|'),
      };
    });

    expect(clientStorageAudit.href).not.toContain('qr-e2e-0001');
    expect(clientStorageAudit.documentCookie).not.toContain('qr-e2e-0001');
    expect(clientStorageAudit.sessionStorageJoined).not.toContain('qr-e2e-0001');
    expect(clientStorageAudit.ledgerRaw).toBeTruthy();
    expect(clientStorageAudit.ledgerRaw).toContain('APT-20261220-0001');
    expect(clientStorageAudit.ledgerRaw).not.toContain('qr-e2e-0001');
    expect(clientStorageAudit.ledgerRaw).not.toContain('0901234567');
    expect(clientStorageAudit.ledgerRaw).not.toContain('khach.self@example.vn');
  });

  test('isolates delegated booking via nt_booking_contact, requires recipient OTP, and excludes it from initiator nt.ledger.v1', async ({
    page,
    context,
  }) => {
    const tomorrowIso = getTomorrowIsoUtc();

    // 1. Initiator creates a self Appointment first so initiator has an active session + ledger partition.
    await page.goto(`${servers.baseUrl}/pk-alpha/book?serviceId=svc-1`);
    await selectBookingDate(page, tomorrowIso);
    await page.getByRole('button', { name: /09:00 - 09:30/ }).click();
    await completeEmailOtpModal(page, 'initiator@example.vn', '111111');

    await page.getByLabel('Họ và tên').fill('Nguyễn Chủ Phiên');
    await page.getByLabel('Số điện thoại liên hệ').fill('0901112222');
    await page.getByLabel('Nhập lại số điện thoại').fill('0901112222');
    await page
      .getByRole('checkbox', {
        name: /Tôi xác nhận số điện thoại này dùng để liên hệ và tra cứu lịch hẹn/i,
      })
      .click();
    await page.getByRole('button', { name: 'Xác nhận đặt hẹn' }).click();
    await page.waitForURL('**/pk-alpha/appointments/APT-20261220-0001');

    // 2. Initiator returns to /book and switches on Đặt cho người khác.
    await page.goto(`${servers.baseUrl}/pk-alpha/book?serviceId=svc-1`);
    await selectBookingDate(page, tomorrowIso);

    const delegatedSwitch = page.getByRole('switch', { name: 'Đặt cho người khác' });
    await delegatedSwitch.click();
    await expect(delegatedSwitch).toHaveAttribute('aria-checked', 'true');

    // Clicking a slot must still demand recipient OTP BEFORE POST .../hold even though initiator is logged in.
    const holdsBeforeDelegated = servers.state.holdCalls.length;
    await page.getByRole('button', { name: /10:00 - 10:30/ }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Xác minh email người nhận');
    expect(servers.state.holdCalls).toHaveLength(holdsBeforeDelegated);

    // Initiator's own email must be rejected for delegated booking.
    await dialog.getByLabel('Email nhận mã').fill('initiator@example.vn');
    await dialog.getByRole('button', { name: 'Gửi mã xác minh' }).click();
    await expect(dialog).toContainText('Email người nhận phải khác email phiên hiện tại.');

    // Verify recipient OTP -> mints single-use httpOnly nt_booking_contact cookie.
    await dialog.getByLabel('Email nhận mã').fill('recipient@example.vn');
    await dialog.getByRole('button', { name: 'Gửi mã xác minh' }).click();
    await dialog.getByLabel('Mã xác minh (6 chữ số)').fill('654321');
    await dialog.getByRole('button', { name: 'Xác nhận mã' }).click();

    await expect(page.getByLabel('Email xác nhận')).toHaveValue('recipient@example.vn', {
      timeout: 15_000,
    });
    expect(servers.state.holdCalls).toHaveLength(holdsBeforeDelegated + 1);

    const cookiesBeforeSubmit = await context.cookies();
    const bookingContactCookie = cookiesBeforeSubmit.find(
      (c) => c.name === 'nt_booking_contact_pk-alpha'
    );
    expect(bookingContactCookie?.httpOnly).toBe(true);

    // Fill recipient details and confirm delegated Appointment.
    await page.getByLabel('Họ và tên').fill('Trần Thị Nhận');
    await page.getByLabel('Số điện thoại liên hệ').fill('0903334444');
    await page.getByLabel('Nhập lại số điện thoại').fill('0903334444');
    await page
      .getByRole('checkbox', {
        name: /Tôi xác nhận số điện thoại này dùng để liên hệ và tra cứu lịch hẹn/i,
      })
      .click();
    await page.getByRole('button', { name: 'Xác nhận đặt hẹn' }).click();
    await page.waitForURL('**/pk-alpha/appointments/APT-20261220-0002');

    // Single-use nt_booking_contact cookie is cleared after consumption.
    const cookiesAfterSubmit = await context.cookies();
    expect(
      cookiesAfterSubmit.find((c) => c.name === 'nt_booking_contact_pk-alpha')
    ).toBeUndefined();

    // 3. Initiator's /account remains authenticated as initiator and excludes delegated APT-20261220-0002.
    await page.goto(`${servers.baseUrl}/pk-alpha/account`);
    await expect(page.getByTestId('ledger-card-APT-20261220-0001')).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByTestId('ledger-card-APT-20261220-0001')).toContainText('Đã xác nhận');
    await expect(page.getByTestId('ledger-card-APT-20261220-0002')).toHaveCount(0);

    // Inspect raw nt.ledger.v1 scopes directly to confirm strict partition isolation.
    const ledgerSnapshot = await page.evaluate(() => {
      const raw = window.localStorage.getItem('nt.ledger.v1');
      return raw
        ? (JSON.parse(raw) as {
            scopes: Record<string, Array<{ appointmentCode: string; bookedFor: string }>>;
          })
        : null;
    });
    expect(ledgerSnapshot).not.toBeNull();
    const scopes = Object.values(ledgerSnapshot!.scopes);
    const initiatorScope = scopes.find((entries) =>
      entries.some((entry) => entry.appointmentCode === 'APT-20261220-0001')
    );
    expect(initiatorScope).toBeDefined();
    expect(initiatorScope!.some((entry) => entry.appointmentCode === 'APT-20261220-0002')).toBe(
      false
    );
  });

  test('auto-syncs /account nt.ledger.v1, recovers stale entries via Thử đồng bộ lại, and clears device via Xóa thiết bị này', async ({
    page,
    context,
  }) => {
    const tomorrowIso = getTomorrowIsoUtc();

    // 1. Create a real self Appointment to establish session + ledgerScope.
    await page.goto(`${servers.baseUrl}/pk-alpha/book?serviceId=svc-1`);
    await selectBookingDate(page, tomorrowIso);
    await page.getByRole('button', { name: /09:00 - 09:30/ }).click();
    await completeEmailOtpModal(page, 'account.sync@example.vn', '222222');

    await page.getByLabel('Họ và tên').fill('Lê Đồng Bộ');
    await page.getByLabel('Số điện thoại liên hệ').fill('0905556666');
    await page.getByLabel('Nhập lại số điện thoại').fill('0905556666');
    await page
      .getByRole('checkbox', {
        name: /Tôi xác nhận số điện thoại này dùng để liên hệ và tra cứu lịch hẹn/i,
      })
      .click();
    await page.getByRole('button', { name: 'Xác nhận đặt hẹn' }).click();
    await page.waitForURL('**/pk-alpha/appointments/APT-20261220-0001');

    // 2. Seed a second Appointment in backend + initiator's nt.ledger.v1 scope, initially failing lookup.
    const staleCode = 'APT-20261220-0099';
    const secondRecord: MockAppointmentRecord = {
      id: 'appt-uuid-0099',
      appointmentCode: staleCode,
      tenantCode: 'pk-alpha',
      tenantName: 'Phòng khám Alpha',
      serviceId: 'svc-1',
      serviceCode: 'SVC-0001',
      serviceName: 'Khám tổng quát',
      slotId: `slot-${tomorrowIso}-1000`,
      workDate: tomorrowIso,
      slotStart: '10:00:00',
      slotEnd: '10:30:00',
      customerName: 'Lê Đồng Bộ',
      customerPhone: '0905556666',
      customerEmail: 'account.sync@example.vn',
      requestedProviderId: null,
      requestedProviderName: null,
      qrToken: 'qr-e2e-0099',
      status: 'CONFIRMED',
      canModify: true,
      createdAt: new Date(Date.now() - 60_000).toISOString(),
    };
    servers.state.appointments.set(staleCode, secondRecord);
    servers.state.appointmentLookupFailCodes.add(staleCode);

    await page.evaluate(
      ({ code, workDate, createdAt }) => {
        const raw = window.localStorage.getItem('nt.ledger.v1');
        if (!raw) {
          return;
        }
        const store = JSON.parse(raw) as {
          v: number;
          scopes: Record<string, Array<Record<string, unknown>>>;
        };
        const firstScopeKey = Object.keys(store.scopes)[0];
        if (!firstScopeKey) {
          return;
        }
        store.scopes[firstScopeKey].push({
          appointmentCode: code,
          tenantCode: 'pk-alpha',
          serviceName: 'Khám tổng quát',
          workDate,
          slotStart: '10:00:00',
          slotEnd: '10:30:00',
          createdAt,
          bookedFor: 'self',
        });
        window.localStorage.setItem('nt.ledger.v1', JSON.stringify(store));
      },
      { code: staleCode, workDate: tomorrowIso, createdAt: secondRecord.createdAt }
    );

    // 3. Visit /account -> first entry syncs live, second shows neutral stale state with Thử đồng bộ lại.
    await page.goto(`${servers.baseUrl}/pk-alpha/account`);

    const liveCard = page.getByTestId('ledger-card-APT-20261220-0001');
    const staleCard = page.getByTestId(`ledger-card-${staleCode}`);

    await expect(liveCard).toContainText('Đã xác nhận', { timeout: 15_000 });
    await expect(staleCard).toContainText('Chưa đồng bộ', { timeout: 15_000 });
    await expect(staleCard).toContainText('Không thể đồng bộ trạng thái');

    const retryButton = staleCard.getByRole('button', { name: 'Thử đồng bộ lại' });
    await expect(retryButton).toBeVisible();

    // 4. Restore backend lookup and click Thử đồng bộ lại -> recovers in-place without navigating away.
    servers.state.appointmentLookupFailCodes.delete(staleCode);
    await retryButton.click();

    await expect(staleCard).toContainText('Đã xác nhận', { timeout: 15_000 });
    await expect(staleCard.getByRole('button', { name: 'Thử đồng bộ lại' })).toHaveCount(0);
    expect(page.url()).toContain('/pk-alpha/account');

    // 5. Click Xóa thiết bị này -> clears Customer session cookies and nt.ledger.v1 cleanly.
    await page.getByRole('button', { name: 'Xóa thiết bị này' }).click();
    await expect(
      page.getByText(
        'Đã xóa phiên khách hàng và lịch hẹn lưu trên thiết bị này. Lịch hẹn của bạn vẫn hoạt động và không bị hủy.'
      )
    ).toBeVisible();

    const ledgerAfterClear = await page.evaluate(() => window.localStorage.getItem('nt.ledger.v1'));
    expect(ledgerAfterClear).toBeNull();

    const cookiesAfterClear = await context.cookies();
    const remainingCustomerCookies = cookiesAfterClear.filter((c) =>
      c.name.startsWith('nt_customer_')
    );
    expect(remainingCustomerCookies).toHaveLength(0);

    // 6. Re-authenticate via inline Email OTP on /account, look up the Appointment, and verify /account restores it.
    await page.getByLabel('Email nhận mã').fill('account.sync@example.vn');
    await page.getByRole('button', { name: 'Gửi mã xác minh' }).click();
    await page.getByLabel('Mã xác minh (6 chữ số)').fill('222222');
    await page.getByRole('button', { name: 'Xác nhận mã' }).click();
    await expect(page.getByText('Chưa có lịch hẹn nào trên thiết bị này.')).toBeVisible({
      timeout: 15_000,
    });

    await page.getByLabel('Mã lịch hẹn').fill('APT-20261220-0001');
    await page.getByLabel('Số điện thoại').fill('0905556666');
    await page.getByRole('button', { name: 'Tra cứu lịch hẹn', exact: true }).click();
    await page.waitForURL('**/pk-alpha/appointments/APT-20261220-0001');
    await expect(page.getByText('Khám tổng quát')).toBeVisible({ timeout: 15_000 });

    await page.waitForFunction(() => {
      const raw = window.localStorage.getItem('nt.ledger.v1');
      return Boolean(raw && raw.includes('APT-20261220-0001'));
    });

    const accountNavLink = page
      .getByRole('navigation', { name: 'Điều hướng khách hàng' })
      .getByRole('link', { name: 'Tài khoản' });
    if (await accountNavLink.isVisible()) {
      await accountNavLink.click();
      await page.waitForURL('**/pk-alpha/account');
    } else {
      await page.goto(`${servers.baseUrl}/pk-alpha/account`);
    }

    const restoredCard = page.getByTestId('ledger-card-APT-20261220-0001');
    await expect(restoredCard).toBeVisible({ timeout: 15_000 });
    await expect(restoredCard).toContainText('Đã xác nhận', { timeout: 15_000 });
  });

  test('selects bookable calendar dates, blocks no-slot dates, and reschedules on appointment detail without horizontal overflow', async ({
    page,
  }) => {
    const tomorrowIso = getTomorrowIsoUtc();
    const noSlotIso = getIsoDateUtcOffset(2);
    const rescheduleTargetIso = getIsoDateUtcOffset(3);
    servers.state.calendarSettings = {
      minLeadTimeHours: 3,
      maxAdvanceBookingDays: 14,
      cancellationDeadlineHours: 12,
    };
    servers.state.noSlotDates.add(noSlotIso);

    // 1. Booking flow: select a bookable date via calendar grid and reject disabled no-slot dates.
    await page.goto(`${servers.baseUrl}/pk-alpha/book?serviceId=svc-1`);

    const noSlotBookingDate = await revealCalendarDate(page, noSlotIso);
    await expectCalendarAvailabilitySettled(page);
    await expect(noSlotBookingDate).toBeDisabled();
    await noSlotBookingDate.click({ force: true });
    await expect(noSlotBookingDate).not.toHaveAttribute('aria-pressed', 'true');
    await expect(
      page
        .getByRole('region', { name: 'Chọn ngày hẹn' })
        .locator('button[data-day][aria-pressed="true"]')
    ).toHaveCount(0);
    await expectNoHorizontalOverflow(page);

    await selectBookingDate(page, tomorrowIso);
    await page.getByRole('button', { name: /09:00 - 09:30/ }).click();
    await completeEmailOtpModal(page, 'calendar.parity@example.vn', '333333');

    await page.getByLabel('Họ và tên').fill('Phạm Lịch');
    await page.getByLabel('Số điện thoại liên hệ').fill('0907778888');
    await page.getByLabel('Nhập lại số điện thoại').fill('0907778888');
    await page
      .getByRole('checkbox', {
        name: /Tôi xác nhận số điện thoại này dùng để liên hệ và tra cứu lịch hẹn/i,
      })
      .click();
    await page.getByRole('button', { name: 'Xác nhận đặt hẹn' }).click();
    await page.waitForURL('**/pk-alpha/appointments/APT-20261220-0001');

    // 2. Reschedule on /<tenantSlug>/appointments/[appointmentCode]: same calendar parity.
    await expect(page.getByRole('button', { name: 'Đổi lịch hẹn' })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('button', { name: 'Đổi lịch hẹn' }).click();
    const rescheduleDialog = page.getByRole('dialog');
    await expect(rescheduleDialog).toBeVisible();

    const noSlotRescheduleDate = await revealCalendarDate(rescheduleDialog, noSlotIso);
    await expectCalendarAvailabilitySettled(rescheduleDialog);
    await expect(noSlotRescheduleDate).toBeDisabled();
    await noSlotRescheduleDate.click({ force: true });
    await expect(noSlotRescheduleDate).not.toHaveAttribute('aria-pressed', 'true');
    await expectNoHorizontalOverflow(page);

    await selectCalendarDate(rescheduleDialog, rescheduleTargetIso);
    const rescheduleSlot = rescheduleDialog.getByRole('button', { name: /09:00 - 09:30/ });
    await expect(rescheduleSlot).toBeVisible({ timeout: 15_000 });

    const confirmReschedule = rescheduleDialog.getByRole('button', {
      name: 'Xác nhận đổi lịch',
    });
    await expect(confirmReschedule).toBeDisabled();
    await rescheduleSlot.click();
    await expect(confirmReschedule).toBeEnabled();
    await expect(rescheduleDialog).toBeVisible();
    await confirmReschedule.click();

    await expect(page.getByText('Đổi lịch hẹn thành công.')).toBeVisible({ timeout: 15_000 });
    await expect(rescheduleDialog).toHaveCount(0);
    expect(servers.state.appointments.get('APT-20261220-0001')?.workDate).toBe(rescheduleTargetIso);
    await expectNoHorizontalOverflow(page);
  });

  test('looks up appointments on /appointments/lookup and handles 404 APPT_001 and 503 SYS_001 errors', async ({
    page,
  }) => {
    const tomorrowIso = getTomorrowIsoUtc();
    const lookupCode = 'APT-20261220-0777';
    servers.state.appointments.set(lookupCode, {
      id: 'appt-uuid-0777',
      appointmentCode: lookupCode,
      tenantCode: 'pk-alpha',
      tenantName: 'Phòng khám Alpha',
      serviceId: 'svc-1',
      serviceCode: 'SVC-0001',
      serviceName: 'Khám tổng quát',
      slotId: `slot-${tomorrowIso}-0900`,
      workDate: tomorrowIso,
      slotStart: '09:00:00',
      slotEnd: '09:30:00',
      customerName: 'Nguyễn Tra Cứu',
      customerPhone: '0904445555',
      customerEmail: 'tracuu@example.vn',
      requestedProviderId: null,
      requestedProviderName: null,
      qrToken: 'qr-e2e-0777',
      status: 'CONFIRMED',
      canModify: true,
      createdAt: new Date().toISOString(),
    });

    await page.goto(`${servers.baseUrl}/pk-alpha/appointments/lookup`);
    await expect(page.getByLabel('Mã lịch hẹn')).toBeVisible();

    // 1. Unknown appointment code -> 404 APPT_001 Vietnamese alert without leaking raw code.
    await page.getByLabel('Mã lịch hẹn').fill('APT-20261220-9999');
    await page.getByLabel('Số điện thoại').fill('0904445555');
    await page.getByRole('button', { name: 'Tra cứu lịch hẹn', exact: true }).click();

    const notFoundAlert = page.getByRole('alert').first();
    await expect(notFoundAlert).toBeVisible();
    await expect(notFoundAlert).not.toContainText('APPT_001');

    // 2. Simulated upstream 503 SYS_001 -> shows recovery error without navigating away.
    servers.state.appointmentLookupFailCodes.add(lookupCode);
    await page.getByLabel('Mã lịch hẹn').fill(lookupCode);
    await page.getByLabel('Số điện thoại').fill('0904445555');
    await page.getByRole('button', { name: 'Tra cứu lịch hẹn', exact: true }).click();

    await expect(page.getByRole('alert').first()).toBeVisible();
    await expect(page.locator('main')).not.toContainText('SYS_001');
    expect(page.url()).toContain('/pk-alpha/appointments/lookup');

    // 3. Clear failure -> valid lookup redirects to /pk-alpha/appointments/[code] and renders details.
    servers.state.appointmentLookupFailCodes.delete(lookupCode);
    await page.getByRole('button', { name: 'Tra cứu lịch hẹn', exact: true }).click();

    await page.waitForURL(`**/pk-alpha/appointments/${lookupCode}`);
    await expect(page.getByText('Khám tổng quát')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(lookupCode).first()).toBeVisible();
  });
});
