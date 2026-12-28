import { expect, test } from '@playwright/test';

import { type E2eServerHandle, startE2eServers } from './support/e2e-harness';
import {
  type CounterMockState,
  type MockCounterBoardTicket,
  type MockCounterReceptionPoint,
  createCounterMockState,
  createMockCounterRoutes,
  resetCounterMockState,
} from './support/mock-counter-routes';
import { installLoopbackNetworkGuard, type LoopbackNetworkGuard } from './support/network-guard';

let servers: E2eServerHandle;
let counterState: CounterMockState;
let networkGuard: LoopbackNetworkGuard;

const DEFAULT_RECEPTION_POINT: MockCounterReceptionPoint = {
  id: 'rp-main',
  pointCode: 'RP-01',
  pointName: 'Quầy tiếp đón chính',
  locationLabel: 'Tầng 1 - Sảnh A',
  serviceId: null,
  serviceCode: null,
  serviceName: null,
  qrMode: 'DYNAMIC',
  rotationSeconds: 60,
  status: 'ACTIVE',
  createdAt: '2026-12-20T08:00:00Z',
  updatedAt: '2026-12-20T08:00:00Z',
};

function makeBoardTicket(
  overrides: Partial<MockCounterBoardTicket> & { id: string; ticketCode: string }
): MockCounterBoardTicket {
  return {
    sequenceNumber: 1,
    serviceId: 'svc-1',
    serviceCode: 'SVC-0001',
    serviceName: 'Khám tổng quát',
    serviceStandardDuration: 30,
    customerType: 'WALK_IN',
    customerName: 'Nguyễn Văn A',
    customerPhone: '0901234567',
    status: 'WAITING',
    priorityScore: 100,
    waitingMinutes: 5,
    recallCount: 0,
    version: 1,
    autoCompleted: false,
    actualDuration: null,
    counterStaffId: null,
    counterStaffName: null,
    counterLabel: null,
    providerId: null,
    providerName: null,
    receptionPointId: 'rp-main',
    receptionPointName: 'Quầy tiếp đón chính',
    issuedAt: new Date(Date.now() - 10 * 60_000).toISOString(),
    calledAt: null,
    servedAt: null,
    completedAt: null,
    callEligible: true,
    callIneligibilityReason: null,
    ...overrides,
  };
}

test.beforeAll(async () => {
  counterState = createCounterMockState();
  servers = await startE2eServers({
    extraRouteHandlers: createMockCounterRoutes(counterState),
  });
});

test.afterAll(async () => {
  await servers?.stop();
});

test.beforeEach(async ({ context }) => {
  servers.resetState();
  resetCounterMockState(counterState);
  await context.clearCookies();
  networkGuard = await installLoopbackNetworkGuard(context);
});

test.afterEach(() => {
  networkGuard?.assertNoExternalRequests();
});

function getVietnamTodayIso(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  const day = parts.find((part) => part.type === 'day')?.value;
  if (year && month && day) {
    return `${year}-${month}-${day}`;
  }
  return new Date().toISOString().slice(0, 10);
}

test.describe('Counter Staff Portal E2E', () => {
  test('executes call-next, recall, serve, complete, and no-show with expectedVersion, guards keyboard shortcuts, and omits HOLD/SKIP/TRANSFER', async ({
    page,
  }) => {
    counterState.waitingTickets = [
      makeBoardTicket({
        id: 'tkt-w1',
        ticketCode: 'W001',
        sequenceNumber: 1,
        status: 'WAITING',
        version: 1,
      }),
    ];
    counterState.specialists = [
      {
        staffId: 'sp-1',
        staffCode: 'SP-01',
        fullName: 'Bác sĩ Lan',
        busyServingCount: 0,
        servedCountToday: 2,
        available: true,
      },
    ];

    await page.goto(`${servers.baseUrl}/auth/callback?code=code-counter-staff`);
    await page.waitForURL('**/pk-alpha/counter');

    await expect(page.getByTestId('counter-console')).toBeVisible();

    // Confirm zero HOLD, SKIP, or TRANSFER controls exist anywhere in the workstation.
    const forbiddenControls = page
      .getByRole('button')
      .filter({ hasText: /\b(HOLD|SKIP|TRANSFER|Tạm giữ|Bỏ qua|Chuyển quầy)\b/i });
    await expect(forbiddenControls).toHaveCount(0);

    // Select active Service scope.
    await page.getByLabel('Dịch vụ đang phụ trách').selectOption('svc-1');

    // Keyboard shortcut guard: typing shortcut characters inside Quầy phục vụ never triggers mutations.
    const callLabelInput = page.getByLabel('Quầy phục vụ', { exact: true });
    await callLabelInput.click();
    await callLabelInput.pressSequentially('Quầy r s c n ');
    await page.waitForTimeout(200);
    expect(counterState.actionCalls).toHaveLength(0);

    // Set Call Label and execute call-next.
    await callLabelInput.fill('Quầy 02');
    await page.getByRole('button', { name: 'Gọi số tiếp theo' }).click();

    await expect(page.getByTestId('calling-card-tkt-w1')).toBeVisible();
    await expect.poll(() => counterState.actionCalls.length).toBe(1);
    expect(counterState.actionCalls[0]).toMatchObject({
      action: 'call-next',
      body: {
        serviceId: 'svc-1',
        counterLabel: 'Quầy 02',
      },
    });

    // Recall (version 2).
    await page.getByTestId('calling-card-tkt-w1').getByRole('button', { name: 'Gọi lại' }).click();
    await expect.poll(() => counterState.actionCalls.length).toBe(2);
    expect(counterState.actionCalls[1]).toMatchObject({
      ticketId: 'tkt-w1',
      action: 'recall',
      body: {
        expectedVersion: 2,
        counterLabel: 'Quầy 02',
      },
    });

    // Serve (version 3).
    await page
      .getByTestId('calling-card-tkt-w1')
      .getByRole('button', { name: 'Tiếp nhận phục vụ' })
      .click();
    await expect(page.getByTestId('serving-card-tkt-w1')).toBeVisible();
    await expect.poll(() => counterState.actionCalls.length).toBe(3);
    expect(counterState.actionCalls[2]).toMatchObject({
      ticketId: 'tkt-w1',
      action: 'serve',
      body: {
        expectedVersion: 3,
      },
    });

    // Complete (version 4).
    await page
      .getByTestId('serving-card-tkt-w1')
      .getByRole('button', { name: 'Hoàn thành' })
      .click();
    await expect(page.getByTestId('serving-card-tkt-w1')).toHaveCount(0);
    await expect.poll(() => counterState.actionCalls.length).toBe(4);
    expect(counterState.actionCalls[3]).toMatchObject({
      ticketId: 'tkt-w1',
      action: 'complete',
      body: {
        expectedVersion: 4,
      },
    });

    // No-show transition: seed a CALLING ticket past the 3-minute gate and trigger no-show.
    counterState.callingTickets = [
      makeBoardTicket({
        id: 'tkt-ns1',
        ticketCode: 'N001',
        sequenceNumber: 2,
        status: 'CALLING',
        counterStaffId: 'user-cs-1',
        counterStaffName: 'Lê Minh',
        counterLabel: 'Quầy 02',
        calledAt: new Date(Date.now() - 5 * 60_000).toISOString(),
        version: 5,
      }),
    ];
    await page.getByRole('button', { name: 'Làm mới' }).click();
    await expect(page.getByTestId('calling-card-tkt-ns1')).toBeVisible();

    await page
      .getByTestId('calling-card-tkt-ns1')
      .getByRole('button', { name: 'Vắng mặt' })
      .click();
    const noShowDialog = page.getByRole('alertdialog');
    await expect(noShowDialog).toBeVisible();
    await expect(noShowDialog).toContainText('N001');
    await noShowDialog.getByRole('button', { name: 'Xác nhận vắng mặt' }).click();
    await expect(page.getByTestId('calling-card-tkt-ns1')).toHaveCount(0);
    await expect.poll(() => counterState.actionCalls.length).toBe(5);
    expect(counterState.actionCalls[4]).toMatchObject({
      ticketId: 'tkt-ns1',
      action: 'no-show',
      body: {
        expectedVersion: 5,
      },
    });
  });

  test('recovers from 409 QUEUE_012 optimistic conflict with banner naming Queue Ticket, refetch, and no auto-retry', async ({
    page,
  }) => {
    counterState.callingTickets = [
      makeBoardTicket({
        id: 'tkt-c1',
        ticketCode: 'A101',
        sequenceNumber: 1,
        status: 'CALLING',
        counterStaffId: 'user-cs-1',
        counterStaffName: 'Lê Minh',
        counterLabel: 'Quầy 02',
        calledAt: new Date(Date.now() - 5 * 60_000).toISOString(),
        version: 2,
      }),
    ];
    counterState.conflictTicketIds.add('tkt-c1');
    counterState.onConflictRefetchState.set('tkt-c1', 'SERVING');

    await page.goto(`${servers.baseUrl}/auth/callback?code=code-counter-staff`);
    await page.waitForURL('**/pk-alpha/counter');

    await expect(page.getByTestId('calling-card-tkt-c1')).toBeVisible();
    const boardFetchesBefore = counterState.boardFetchCount;

    await page
      .getByTestId('calling-card-tkt-c1')
      .getByRole('button', { name: 'Tiếp nhận phục vụ' })
      .click();

    const conflictBanner = page.getByTestId('conflict-banner');
    await expect(conflictBanner).toBeVisible();
    await expect(conflictBanner).toContainText('A101');
    await expect(conflictBanner).not.toContainText('QUEUE_012');

    // Verify board refetched and updated ticket state appeared.
    await expect.poll(() => counterState.boardFetchCount).toBeGreaterThan(boardFetchesBefore);
    await expect(page.getByTestId('serving-card-tkt-c1')).toBeVisible();

    // Verify NO automatic retry occurred for the conflicted serve transition.
    const serveCalls = counterState.actionCalls.filter((call) => call.action === 'serve');
    expect(serveCalls).toHaveLength(1);
    await page.waitForTimeout(500);
    expect(counterState.actionCalls.filter((call) => call.action === 'serve')).toHaveLength(1);

    // Manual re-action after conflict refetch uses the refreshed expectedVersion (3).
    await page
      .getByTestId('serving-card-tkt-c1')
      .getByRole('button', { name: 'Hoàn thành' })
      .click();
    await expect(page.getByTestId('serving-card-tkt-c1')).toHaveCount(0);
    await expect
      .poll(() => counterState.actionCalls.filter((call) => call.action === 'complete').length)
      .toBe(1);
    expect(counterState.actionCalls.find((call) => call.action === 'complete')).toMatchObject({
      ticketId: 'tkt-c1',
      action: 'complete',
      body: {
        expectedVersion: 3,
      },
    });
  });

  test('enforces active Điểm tiếp đón selection, 10-digit phone validation, server-side receptionQrToken injection on intake, and display-only QR stand', async ({
    page,
  }) => {
    counterState.receptionPoints = [DEFAULT_RECEPTION_POINT];
    counterState.qrTokensByPointId.set('rp-main', 'dyn-qr-tok-server-999');

    servers.state.receptionPointsByToken.set('dyn-qr-tok-server-999', {
      tenantCode: 'pk-alpha',
      tenantName: 'Phòng khám Alpha',
      receptionPointId: 'rp-main',
      pointCode: 'RP-01',
      pointName: 'Quầy tiếp đón chính',
      locationLabel: 'Tầng 1 - Sảnh A',
      qrMode: 'DYNAMIC',
      scopedService: null,
      availableServices: servers.state.services,
      supportsAppointmentCheckIn: true,
      supportsWalkIn: true,
      status: 'ACTIVE',
    });

    await page.goto(`${servers.baseUrl}/auth/callback?code=code-counter-staff`);
    await page.waitForURL('**/pk-alpha/counter');

    await page.goto(`${servers.baseUrl}/pk-alpha/counter/intake`);
    await expect(page.getByTestId('counter-intake-screen')).toBeVisible();

    // Without selecting a Reception Point, intake mandates selection and disables submit.
    await expect(page.getByTestId('intake-point-required')).toBeVisible();
    await page.getByRole('tab', { name: 'Khách vãng lai' }).click();
    await expect(page.getByRole('button', { name: 'Lấy số vãng lai' })).toBeDisabled();

    // Select active Reception Point.
    await page.getByLabel('Điểm tiếp đón').selectOption('rp-main');
    await expect(page.getByTestId('intake-point-required')).toHaveCount(0);

    // Select Service and verify strict 10-digit phone validation (rejects short & placeholder).
    await page.getByLabel('Dịch vụ', { exact: true }).selectOption('svc-1');
    const phoneInput = page.getByLabel(/Số điện thoại/);
    await phoneInput.fill('09012');
    await page.getByRole('button', { name: 'Lấy số vãng lai' }).click();
    await expect(page.locator('#intake-panel-walkin [role="alert"]').first()).toContainText(
      'đúng 10 chữ số'
    );
    expect(servers.state.walkInCheckInCalls).toHaveLength(0);

    await phoneInput.fill('0000000000');
    await page.getByRole('button', { name: 'Lấy số vãng lai' }).click();
    await expect(page.locator('#intake-panel-walkin [role="alert"]').first()).toContainText(
      'không dùng số giữ chỗ'
    );
    expect(servers.state.walkInCheckInCalls).toHaveLength(0);

    // Capture browser request body to prove client never sends receptionQrToken.
    let clientRequestBody = '';
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/api/counter/intake/walk-in') {
        clientRequestBody = request.postData() ?? '';
      }
    });

    await phoneInput.fill('0901234567');
    await page.getByLabel(/Họ và tên/).fill('Trần Khách Quầy');
    await page.getByRole('button', { name: 'Lấy số vãng lai' }).click();

    const issuedNotice = page.getByTestId('intake-issued-ticket');
    await expect(issuedNotice).toBeVisible();
    await expect(issuedNotice).toContainText('Đã phát hành phiếu vãng lai');
    await expect(issuedNotice).toContainText('Quầy tiếp đón chính');

    expect(clientRequestBody).not.toContain('receptionQrToken');
    expect(clientRequestBody).not.toContain('dyn-qr-tok-server-999');
    expect(servers.state.walkInCheckInCalls).toHaveLength(1);
    expect(servers.state.walkInCheckInCalls[0]).toMatchObject({
      serviceId: 'svc-1',
      customerPhone: '0901234567',
      receptionQrToken: 'dyn-qr-tok-server-999',
    });

    // Display-only dynamic QR stand smoke check.
    await page.goto(`${servers.baseUrl}/pk-alpha/counter/qr?pointId=rp-main`);
    await expect(page.getByTestId('qr-stand-display')).toBeVisible();
    await expect(page.getByRole('img', { name: /Mã QR check-in/ })).toBeVisible();
    await expect(page.getByTestId('qr-countdown')).toBeVisible();
    await expect(
      page.getByRole('button', { name: /Gọi số tiếp theo|Lấy số vãng lai/ })
    ).toHaveCount(0);
  });

  test('renders compact wrapping desk strip with shortcut popover, zero overflow at 1280x800 and 1440x900, unclipped error, and persisted call label across navigation', async ({
    page,
  }) => {
    counterState.waitingTickets = [
      makeBoardTicket({
        id: 'tkt-w2',
        ticketCode: 'W002',
        sequenceNumber: 2,
        status: 'WAITING',
        version: 1,
      }),
    ];
    counterState.callingTickets = [
      makeBoardTicket({
        id: 'tkt-call-persist',
        ticketCode: 'B001',
        sequenceNumber: 1,
        status: 'CALLING',
        counterStaffId: 'user-cs-1',
        counterStaffName: 'Lê Minh',
        counterLabel: 'Quầy 02',
        calledAt: new Date(Date.now() - 60_000).toISOString(),
        version: 2,
      }),
    ];

    const captureScreenshots = process.env.CAPTURE_SCREENSHOTS === '1';

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${servers.baseUrl}/auth/callback?code=code-counter-staff`);
    await page.waitForURL('**/pk-alpha/counter');

    await expect(page.getByTestId('active-desk-strip')).toBeVisible();
    await page.getByLabel('Dịch vụ đang phụ trách').selectOption('svc-1');

    // Type and blur to persist Call Label, plus seed a second recent label.
    const callLabelInput = page.getByLabel('Quầy phục vụ', { exact: true });
    await callLabelInput.fill('Phòng 201');
    await callLabelInput.blur();
    await callLabelInput.fill('Quầy 02');
    await callLabelInput.blur();

    // Navigate to intake and back to counter console, then reload.
    await page.goto(`${servers.baseUrl}/pk-alpha/counter/intake`);
    await expect(page.getByTestId('counter-intake-screen')).toBeVisible();
    await page.goto(`${servers.baseUrl}/pk-alpha/counter`);
    await expect(page.getByTestId('counter-console')).toBeVisible();
    await expect(callLabelInput).toHaveValue('Quầy 02');

    await page.reload();
    await expect(page.getByTestId('calling-card-tkt-call-persist')).toBeVisible();
    await expect(callLabelInput).toHaveValue('Quầy 02');
    await expect(
      page.getByTestId('calling-card-tkt-call-persist').getByTestId('call-label-diff-note')
    ).toHaveCount(0);

    // Verify 1280x800 layout: zero horizontal overflow and all key controls inside viewport.
    for (const viewport of [
      { width: 1280, height: 800 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      const strip = page.getByTestId('active-desk-strip');
      const overflow = await strip.evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);

      for (const locator of [
        page.getByLabel('Dịch vụ đang phụ trách'),
        callLabelInput,
        page.getByTestId('toggle-shortcuts-button'),
        page.getByRole('button', { name: 'Phím tắt', exact: true }),
        page.getByTestId('active-ticket-spotlight'),
        page.getByTestId('refresh-countdown'),
        page.getByRole('button', { name: 'Làm mới' }),
      ]) {
        await expect(locator).toBeVisible();
        const box = await locator.boundingBox();
        expect(box).not.toBeNull();
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(viewport.width);
      }

      if (captureScreenshots) {
        await page.screenshot({
          path: `/tmp/counter-strip-${viewport.width}.png`,
        });
      }
    }

    // Back to 1280x800 for shortcut popover and error verification.
    await page.setViewportSize({ width: 1280, height: 800 });
    const shortcutTrigger = page.getByRole('button', { name: 'Phím tắt', exact: true });
    await shortcutTrigger.click();
    const legend = page.getByTestId('shortcut-legend');
    await expect(legend).toBeVisible();
    for (const key of ['Alt+Enter', 'Alt+R', 'Alt+S', 'Alt+C', 'Alt+N']) {
      await expect(
        legend.locator('kbd', { hasText: new RegExp(`^${key.replace('+', '\\+')}$`) })
      ).toBeVisible();
    }
    if (captureScreenshots) {
      await page.screenshot({ path: '/tmp/counter-strip-1280-popover.png' });
    }
    await page.keyboard.press('Escape');
    await expect(legend).toHaveCount(0);
    await expect(shortcutTrigger).toBeFocused();

    // First-click Call Next works immediately with restored Call Label.
    await page.getByRole('button', { name: 'Gọi số tiếp theo' }).click();
    await expect.poll(() => counterState.actionCalls.length).toBe(1);
    expect(counterState.actionCalls[0]).toMatchObject({
      action: 'call-next',
      body: {
        serviceId: 'svc-1',
        counterLabel: 'Quầy 02',
      },
    });

    // Manually clearing Call Label shows unclipped validation error.
    await callLabelInput.fill('');
    await page.getByRole('button', { name: 'Gọi số tiếp theo' }).click();
    const errorAlert = page.locator('#counter-call-label-error');
    await expect(errorAlert).toBeVisible();
    await expect(errorAlert).toContainText('Nhập quầy phục vụ trước khi gọi số');
    const stripBox = await page.getByTestId('active-desk-strip').boundingBox();
    const errorBox = await errorAlert.boundingBox();
    expect(stripBox).not.toBeNull();
    expect(errorBox).not.toBeNull();
    expect((errorBox?.y ?? 0) + (errorBox?.height ?? 0)).toBeLessThanOrEqual(
      (stripBox?.y ?? 0) + (stripBox?.height ?? 0)
    );
    if (captureScreenshots) {
      await page.screenshot({ path: '/tmp/counter-strip-1280-error.png' });
    }
  });

  test('reschedules and cancels confirmed appointments on /counter/intake and surfaces domain errors without raw codes', async ({
    page,
  }) => {
    const todayWorkDate = getVietnamTodayIso();
    servers.state.allowTodaySlots = true;
    counterState.receptionPoints = [DEFAULT_RECEPTION_POINT];
    counterState.appointments = [
      {
        id: 'appt-c-101',
        appointmentCode: 'APT-20261220-0101',
        serviceId: 'svc-1',
        serviceCode: 'SVC-0001',
        serviceName: 'Khám tổng quát',
        slotId: `slot-${todayWorkDate}-0900`,
        workDate: todayWorkDate,
        slotStart: '09:00:00',
        slotEnd: '09:30:00',
        customerName: 'Nguyễn Đổi Giờ',
        customerPhone: '0901112233',
        customerEmail: 'doigio@example.vn',
        status: 'CONFIRMED',
      },
      {
        id: 'appt-c-102',
        appointmentCode: 'APT-20261220-0102',
        serviceId: 'svc-1',
        serviceCode: 'SVC-0001',
        serviceName: 'Khám tổng quát',
        slotId: `slot-${todayWorkDate}-0900`,
        workDate: todayWorkDate,
        slotStart: '09:00:00',
        slotEnd: '09:30:00',
        customerName: 'Trần Hủy Hẹn',
        customerPhone: '0904445566',
        customerEmail: 'huyhen@example.vn',
        status: 'CONFIRMED',
      },
    ];

    await page.goto(`${servers.baseUrl}/auth/callback?code=code-counter-staff`);
    await page.waitForURL('**/pk-alpha/counter');
    await page.goto(`${servers.baseUrl}/pk-alpha/counter/intake`);
    await expect(page.getByTestId('counter-intake-screen')).toBeVisible();

    // 1. Reschedule APT-20261220-0101 to the 10:00 - 10:30 slot.
    const rescheduleRow = page.getByTestId('appointment-row-APT-20261220-0101');
    await expect(rescheduleRow).toBeVisible();
    await rescheduleRow.getByRole('button', { name: 'Đổi khung giờ' }).click();

    const rescheduleSelect = page.locator('#reschedule-slot-appt-c-101');
    await expect(rescheduleSelect).toBeVisible();
    await expect(rescheduleSelect.locator('option')).toHaveCount(3);
    await rescheduleSelect.selectOption(`slot-${todayWorkDate}-1000`);
    await page.getByRole('button', { name: 'Xác nhận đổi khung giờ' }).click();

    await expect(page.getByTestId('row-feedback-appt-c-101')).toBeVisible();
    await expect.poll(() => counterState.appointmentRescheduleCalls.length).toBe(1);
    expect(counterState.appointmentRescheduleCalls[0]).toMatchObject({
      appointmentId: 'appt-c-101',
      body: { newSlotId: `slot-${todayWorkDate}-1000` },
    });

    // 2. Cancel error handling: 409 APPT_004 surfaces Vietnamese feedback without leaking raw code.
    counterState.appointmentMutationFailures.set('appt-c-102', {
      status: 409,
      errorCode: 'APPT_004',
      message: 'Appointment cannot be cancelled after check-in',
    });

    const cancelRow = page.getByTestId('appointment-row-APT-20261220-0102');
    await expect(cancelRow).toBeVisible();
    await cancelRow.getByRole('button', { name: 'Hủy lịch hẹn' }).click();
    await page.locator('#cancel-reason-appt-c-102').fill('Khách báo bận đột xuất');
    await page.getByRole('button', { name: 'Xác nhận hủy' }).click();

    const cancelFeedback = page.getByTestId('row-feedback-appt-c-102');
    await expect(cancelFeedback).toBeVisible();
    await expect(cancelFeedback).not.toContainText('APPT_004');
    expect(counterState.appointmentCancelCalls).toHaveLength(1);

    // 3. Clear simulated error and confirm cancellation succeeds.
    counterState.appointmentMutationFailures.delete('appt-c-102');
    await page.getByRole('button', { name: 'Xác nhận hủy' }).click();

    await expect.poll(() => counterState.appointmentCancelCalls.length).toBe(2);
    expect(counterState.appointmentCancelCalls[1]).toMatchObject({
      appointmentId: 'appt-c-102',
      body: { cancellationReason: 'Khách báo bận đột xuất' },
    });
    await expect(page.getByTestId('row-feedback-appt-c-102')).toBeVisible();
  });

  test('renders current date/time and minimum check-in date/time in local timezone on TICKET_012 and TICKET_013 failures', async ({
    page,
  }) => {
    const captureScreenshots = process.env.CAPTURE_SCREENSHOTS === '1';
    counterState.receptionPoints = [DEFAULT_RECEPTION_POINT];
    counterState.qrTokensByPointId.set('rp-main', 'dyn-qr-tok-window-01');
    servers.state.receptionPointsByToken.set('dyn-qr-tok-window-01', {
      tenantCode: 'pk-alpha',
      tenantName: 'Phòng khám Alpha',
      receptionPointId: 'rp-main',
      pointCode: 'RP-01',
      pointName: 'Quầy tiếp đón chính',
      locationLabel: 'Tầng 1 - Sảnh A',
      qrMode: 'DYNAMIC',
      scopedService: null,
      availableServices: servers.state.services,
      supportsAppointmentCheckIn: true,
      supportsWalkIn: true,
      status: 'ACTIVE',
    });

    const currentDateTime = '2026-12-28T09:00:00Z';
    const earliestCheckInAt = '2026-12-28T09:45:00Z';
    const latestCheckInAt = '2026-12-28T10:15:00Z';
    const slotStartAt = '2026-12-28T10:00:00Z';

    const formatExpected = (iso: string) =>
      new Intl.DateTimeFormat('vi-VN', {
        dateStyle: 'short',
        timeStyle: 'medium',
      }).format(new Date(iso));

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${servers.baseUrl}/auth/callback?code=code-counter-staff`);
    await page.waitForURL('**/pk-alpha/counter');
    await page.goto(`${servers.baseUrl}/pk-alpha/counter/intake`);
    await expect(page.getByTestId('counter-intake-screen')).toBeVisible();

    await page.getByLabel('Điểm tiếp đón').selectOption('rp-main');
    await page.getByLabel(/Mã lịch hẹn/).fill('APT-20261228-1700');

    // 1. Early check-in (TICKET_012)
    servers.state.appointmentCheckInFailure = {
      status: 400,
      errorCode: 'TICKET_012',
      message: 'Appointment check-in is too early',
      data: {
        currentDateTime,
        earliestCheckInAt,
        latestCheckInAt,
        slotStartAt,
        slotStart: '17:00:00',
        serviceId: 'svc-1',
      },
    };

    await page.getByRole('button', { name: 'Check-in lịch hẹn' }).click();
    const earlyAlert = page.locator('[data-appointment-recovery="early"]');
    await expect(earlyAlert).toBeVisible();
    await expect(earlyAlert).toContainText('Chưa đến giờ check-in');
    await expect(earlyAlert.getByTestId('checkin-current-datetime')).toContainText(
      formatExpected(currentDateTime)
    );
    await expect(earlyAlert.getByTestId('checkin-earliest-at')).toContainText(
      formatExpected(earliestCheckInAt)
    );
    await expect(earlyAlert).not.toContainText('TICKET_012');

    if (captureScreenshots) {
      await page.screenshot({ path: '/tmp/counter-intake-early-error.png', fullPage: true });
    }

    // 2. Late check-in (TICKET_013)
    const lateNow = '2026-12-28T10:30:00Z';
    servers.state.appointmentCheckInFailure = {
      status: 400,
      errorCode: 'TICKET_013',
      message: 'Appointment check-in window expired',
      data: {
        currentDateTime: lateNow,
        earliestCheckInAt,
        latestCheckInAt,
        slotStartAt,
        slotStart: '17:00:00',
        serviceId: 'svc-1',
      },
    };

    await page.getByRole('button', { name: 'Check-in lịch hẹn' }).click();
    const lateAlert = page.locator('[data-appointment-recovery="late"]');
    await expect(lateAlert).toBeVisible();
    await expect(lateAlert).toContainText('Đã quá khung giờ check-in');
    await expect(lateAlert.getByTestId('checkin-current-datetime')).toContainText(
      formatExpected(lateNow)
    );
    await expect(lateAlert.getByTestId('checkin-earliest-at')).toContainText(
      formatExpected(earliestCheckInAt)
    );
    await expect(lateAlert.getByTestId('checkin-latest-at')).toContainText(
      formatExpected(latestCheckInAt)
    );
    await expect(lateAlert).not.toContainText('TICKET_013');

    if (captureScreenshots) {
      await page.screenshot({ path: '/tmp/counter-intake-late-error.png', fullPage: true });
    }
  });
});
