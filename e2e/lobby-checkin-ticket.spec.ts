import { expect, test } from '@playwright/test';

import {
  type E2eServerHandle,
  type MockLobbyDisplayRecord,
  type MockLobbyTicketRecord,
  type MockPublicTicketRecord,
  startE2eServers,
} from './support/e2e-harness';
import { installLoopbackNetworkGuard, type LoopbackNetworkGuard } from './support/network-guard';

let servers: E2eServerHandle;
let networkGuard: LoopbackNetworkGuard;

const SENSITIVE_PII_NAME = 'Nguyễn Văn Bí Mật';
const SENSITIVE_PII_PHONE = '0909888777';
const SENSITIVE_PII_PROVIDER = 'Bác sĩ Riêng Tư';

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

function buildLobbyTicket(
  ticketCode: string,
  column: 'calling' | 'serving',
  counterLabel: string,
  minuteOffset: number
): MockLobbyTicketRecord {
  const iso = new Date(Date.UTC(2026, 11, 20, 9, minuteOffset, 0)).toISOString();
  return {
    ticketCode,
    serviceName: 'Khám tổng quát',
    counterLabel,
    status: column === 'calling' ? 'CALLING' : 'SERVING',
    recallCount: 0,
    calledAt: column === 'calling' ? iso : null,
    servedAt: column === 'serving' ? iso : null,
    // Injected PII fields to verify strict 3-field privacy whitelist in BFF JSON and Lobby DOM.
    customerName: SENSITIVE_PII_NAME,
    customerPhone: SENSITIVE_PII_PHONE,
    providerName: SENSITIVE_PII_PROVIDER,
  };
}

function buildSeededLobbyDisplay(): MockLobbyDisplayRecord {
  return {
    tenantCode: 'pk-alpha',
    workDate: '2026-12-20',
    callingTickets: [
      buildLobbyTicket('A006', 'calling', 'Quầy 01', 16),
      buildLobbyTicket('A005', 'calling', 'Quầy 02', 15),
      buildLobbyTicket('A004', 'calling', 'Quầy 03', 14),
      buildLobbyTicket('A003', 'calling', 'Quầy 04', 13),
      buildLobbyTicket('A002', 'calling', 'Quầy 05', 12),
      buildLobbyTicket('A001', 'calling', 'Quầy 06', 11),
    ],
    servingTickets: [
      buildLobbyTicket('S001', 'serving', 'Phòng 101', 1),
      buildLobbyTicket('S002', 'serving', 'Phòng 102', 2),
      buildLobbyTicket('S003', 'serving', 'Phòng 103', 3),
      buildLobbyTicket('S004', 'serving', 'Phòng 104', 4),
      buildLobbyTicket('S005', 'serving', 'Phòng 105', 5),
    ],
    generatedAt: '2026-12-20T09:16:00Z',
  };
}

function buildPublicTicket(
  ticketCode: string,
  overrides: Partial<MockPublicTicketRecord> = {}
): MockPublicTicketRecord {
  return {
    ticketCode,
    sequenceNumber: 105,
    workDate: new Date().toISOString().slice(0, 10),
    serviceId: 'svc-1',
    serviceCode: 'SVC-0001',
    serviceName: 'Khám tổng quát',
    serviceStandardDuration: 30,
    appointmentCode: null,
    receptionPointId: 'rp-main',
    receptionPointName: 'Quầy tiếp đón chính',
    counterLabel: null,
    recallCount: 0,
    version: 1,
    autoCompleted: false,
    actualDuration: null,
    customerType: 'WALK_IN',
    status: 'WAITING',
    currentServingNumber: 'A102',
    queuePosition: 3,
    peopleAheadCount: 3,
    estimatedWaitMinutes: 15,
    approachingTurnAlert: false,
    feedbackToken: null,
    feedbackExpiresAt: null,
    issuedAt: '2026-12-20T09:00:00Z',
    calledAt: null,
    servedAt: null,
    completedAt: null,
    customerName: SENSITIVE_PII_NAME,
    customerPhone: SENSITIVE_PII_PHONE,
    providerId: 'sp-secret',
    providerName: SENSITIVE_PII_PROVIDER,
    counterStaffId: 'cs-secret',
    counterStaffName: 'Nhân viên Ẩn',
    ...overrides,
  };
}

test.describe('Lobby Display, QR Check-in, and Perforated Queue Ticket E2E', () => {
  test('renders Lobby Display with 4-card paging, 8s rotation, new-call page-1 jump, and strict 3-field privacy whitelist', async ({
    page,
  }) => {
    const seededDisplay = buildSeededLobbyDisplay();
    servers.state.lobbyDisplay = seededDisplay;

    // 1. Verify BFF Lobby JSON strips customerName, customerPhone, and providerName.
    const bffResponse = await page.request.get(
      `${servers.baseUrl}/api/public/pk-alpha/queue/display`
    );
    expect(bffResponse.status()).toBe(200);
    const bffText = await bffResponse.text();
    expect(bffText).toContain('A006');
    expect(bffText).toContain('Quầy 01');
    expect(bffText).not.toContain('customerName');
    expect(bffText).not.toContain('customerPhone');
    expect(bffText).not.toContain('providerName');
    expect(bffText).not.toContain(SENSITIVE_PII_NAME);
    expect(bffText).not.toContain(SENSITIVE_PII_PHONE);
    expect(bffText).not.toContain(SENSITIVE_PII_PROVIDER);

    // 2. Mount Lobby Display with deterministic Playwright clock for 8-second rotation.
    await page.clock.install();
    await page.goto(`${servers.baseUrl}/pk-alpha/display`);
    await servers.sse.waitForLobbyClient();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Thông báo bật âm thanh' })).toBeVisible();
    await page.getByRole('button', { name: 'Ẩn thông báo' }).click();
    await expect(page.getByRole('region', { name: 'Thông báo bật âm thanh' })).toHaveCount(0);

    // Page 1 shows strictly 4 cards per column and total counts 6 and 5.
    await expect(page.locator('[data-lobby-card="calling"]')).toHaveCount(4);
    await expect(page.locator('[data-lobby-card="serving"]')).toHaveCount(4);
    await expect(page.locator('[data-column-total="calling"]')).toHaveText('6');
    await expect(page.locator('[data-column-total="serving"]')).toHaveText('5');
    await expect(page.locator('[data-column-pager="calling"]')).toContainText('1/2');
    await expect(page.locator('[data-column-pager="serving"]')).toContainText('1/2');

    // Privacy whitelist in Lobby DOM.
    const domTextPage1 = await page.locator('main').innerText();
    expect(domTextPage1).toContain('A006');
    expect(domTextPage1).toContain('Quầy 01');
    expect(domTextPage1).not.toContain(SENSITIVE_PII_NAME);
    expect(domTextPage1).not.toContain(SENSITIVE_PII_PHONE);
    expect(domTextPage1).not.toContain(SENSITIVE_PII_PROVIDER);

    // 3. Advance 8 seconds -> both columns rotate independently to page 2/2.
    await page.clock.runFor(8_100);
    await expect(page.locator('[data-column-pager="calling"]')).toContainText('2/2');
    await expect(page.locator('[data-column-pager="serving"]')).toContainText('2/2');
    await expect(page.locator('[data-lobby-card="calling"]')).toHaveCount(2);
    await expect(page.locator('[data-lobby-card="serving"]')).toHaveCount(1);
    await expect(page.locator('[data-ticket-code="A002"]')).toBeVisible();
    await expect(page.locator('[data-ticket-code="S005"]')).toBeVisible();

    // 4. Push live TICKET_CALLED via SSE while on page 2 -> calling column jumps immediately to page 1/2.
    const updatedWithNewCall: MockLobbyDisplayRecord = {
      ...seededDisplay,
      callingTickets: [
        buildLobbyTicket('A007', 'calling', 'Quầy 02', 20),
        ...seededDisplay.callingTickets,
      ],
      generatedAt: '2026-12-20T09:20:00Z',
    };
    servers.sse.emitLobbyEvent('TICKET_CALLED', updatedWithNewCall);

    await expect(page.locator('[data-column-pager="calling"]')).toContainText('1/2');
    await expect(page.locator('[data-ticket-code="A007"]')).toBeVisible();
    await expect(page.locator('[data-callout-tag="called"]')).toContainText('Mới gọi');
    // Serving column remains untouched on page 2/2.
    await expect(page.locator('[data-column-pager="serving"]')).toContainText('2/2');

    // 5. Push live TICKET_RECALLED via SSE -> highlights with Gọi lại and still leaks zero PII.
    servers.sse.emitLobbyEvent('TICKET_RECALLED', {
      ...updatedWithNewCall,
      callingTickets: updatedWithNewCall.callingTickets.map((item) =>
        item.ticketCode === 'A007' ? { ...item, recallCount: 1 } : item
      ),
    });

    await expect(page.locator('[data-callout-tag="recalled"]')).toContainText('Gọi lại');
    const domTextAfterSse = await page.locator('main').innerText();
    expect(domTextAfterSse).not.toContain(SENSITIVE_PII_NAME);
    expect(domTextAfterSse).not.toContain(SENSITIVE_PII_PHONE);
    expect(domTextAfterSse).not.toContain(SENSITIVE_PII_PROVIDER);
  });

  test('enforces ISS-015 blank-reception rejection, CHECKIN_005 sessionStorage draft restore, and TICKET_015 filtered recovery link', async ({
    page,
  }) => {
    const services = [
      {
        id: 'svc-1',
        serviceCode: 'SVC-0001',
        serviceName: 'Khám tổng quát',
        standardDuration: 30,
        price: 200000,
        status: 'ACTIVE' as const,
      },
      {
        id: 'svc-2',
        serviceCode: 'SVC-0002',
        serviceName: 'Xét nghiệm máu',
        standardDuration: 20,
        price: 150000,
        status: 'ACTIVE' as const,
      },
    ];
    servers.state.services = services;

    // 1. ISS-015: Visiting /check-in without ?token= renders scan guidance without issuance form.
    await page.goto(`${servers.baseUrl}/pk-alpha/check-in`);
    await expect(page.locator('[data-checkin-recovery="missing_token"]')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Quét mã QR tại điểm tiếp đón' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Lấy số vãng lai' })).toHaveCount(0);

    // ISS-015 BFF pre-flight guard rejects blank receptionQrToken BEFORE calling backend.
    const blankReceptionChecks = await page.evaluate(async () => {
      const walkInRes = await fetch('/api/public/pk-alpha/check-in/walk-in', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serviceId: 'svc-1',
          customerPhone: '0907778888',
          receptionQrToken: '   ',
        }),
      });
      const apptRes = await fetch('/api/public/pk-alpha/check-in/appointment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appointmentId: 'APT-20261220-0001',
          receptionQrToken: '',
        }),
      });
      return {
        walkInStatus: walkInRes.status,
        walkInBody: (await walkInRes.json()) as { errorCode?: string },
        apptStatus: apptRes.status,
        apptBody: (await apptRes.json()) as { errorCode?: string },
      };
    });

    expect(blankReceptionChecks.walkInStatus).toBe(400);
    expect(blankReceptionChecks.walkInBody.errorCode).toBe('CHECKIN_004');
    expect(blankReceptionChecks.apptStatus).toBe(400);
    expect(blankReceptionChecks.apptBody.errorCode).toBe('CHECKIN_004');
    expect(servers.state.walkInCheckInCalls).toHaveLength(0);
    expect(servers.state.appointmentCheckInCalls).toHaveLength(0);

    // 2. CHECKIN_005: Dynamic QR expires on submit -> saves draft to sessionStorage -> restores on fresh QR scan.
    const basePoint = {
      tenantCode: 'pk-alpha',
      tenantName: 'Phòng khám Alpha',
      receptionPointId: 'rp-main',
      pointCode: 'RP-01',
      pointName: 'Quầy tiếp đón chính',
      locationLabel: 'Tầng 1 - Sảnh A',
      qrMode: 'DYNAMIC' as const,
      scopedService: null,
      availableServices: services,
      supportsAppointmentCheckIn: true,
      supportsWalkIn: true,
      status: 'ACTIVE' as const,
    };
    servers.state.receptionPointsByToken.set('qr-rot-1', basePoint);
    servers.state.receptionPointsByToken.set('qr-rot-2', basePoint);
    servers.state.expiredCheckInSubmitTokens.add('qr-rot-1');

    await page.goto(`${servers.baseUrl}/pk-alpha/check-in?token=qr-rot-1`);
    await expect(page.getByRole('heading', { name: 'Quầy tiếp đón chính' })).toBeVisible();

    await page.getByRole('tab', { name: 'Lấy số vãng lai' }).click();
    await page.getByRole('radio', { name: /Khám tổng quát/ }).click();
    await page.getByLabel(/Số điện thoại/).fill('0907778888');
    await page.getByLabel(/Họ và tên/).fill('Trần Văn Nháp');
    await page.getByRole('button', { name: 'Lấy số vãng lai' }).click();

    await expect(page.locator('[data-checkin-recovery="expired_qr"]')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Mã QR đã hết hạn' })).toBeVisible();
    await expect(
      page.getByText(
        'Thông tin biểu mẫu của bạn đã được lưu tạm cho điểm tiếp đón này và sẽ tự động điền lại sau khi quét mã mới.'
      )
    ).toBeVisible();
    await expect(page.locator('main')).not.toContainText('CHECKIN_005');

    // Rescan with fresh token for the same receptionPointId -> draft fields restore automatically.
    await page.goto(`${servers.baseUrl}/pk-alpha/check-in?token=qr-rot-2`);
    await expect(page.getByRole('tab', { name: 'Lấy số vãng lai' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(page.getByRole('radio', { name: /Khám tổng quát/ })).toHaveAttribute(
      'aria-checked',
      'true'
    );
    await expect(page.getByLabel(/Số điện thoại/)).toHaveValue('0907778888');
    await expect(page.getByLabel(/Họ và tên/)).toHaveValue('Trần Văn Nháp');

    // 3. TICKET_015: Duplicate active walk-in triggers filtered recovery lookup for the selected serviceId.
    const otherServiceTicket = buildPublicTicket('B202', {
      serviceId: 'svc-2',
      serviceCode: 'SVC-0002',
      serviceName: 'Xét nghiệm máu',
    });
    const matchingServiceTicket = buildPublicTicket('A105', {
      serviceId: 'svc-1',
      serviceCode: 'SVC-0001',
      serviceName: 'Khám tổng quát',
    });
    servers.state.tickets.set('B202', otherServiceTicket);
    servers.state.tickets.set('A105', matchingServiceTicket);
    servers.state.ticketRecoverByPhone.set('0907778888', ['B202', 'A105']);
    servers.state.walkInDuplicatePhones.set('0907778888', 'A105');

    await page.getByRole('button', { name: 'Lấy số vãng lai' }).click();

    const duplicateRecovery = page.locator('[data-walkin-recovery="duplicate"]');
    await expect(duplicateRecovery).toBeVisible();
    await expect(duplicateRecovery).toContainText('A105');
    await expect(duplicateRecovery).not.toContainText('B202');

    const openTicketLink = duplicateRecovery.getByRole('link', { name: 'Mở phiếu' });
    await expect(openTicketLink).toHaveAttribute('href', '/pk-alpha/tickets/A105');
  });

  test('auto-submits and filters recovered tickets when /tickets/recover opens with customerPhone and serviceId query params', async ({
    page,
  }) => {
    const otherServiceTicket = buildPublicTicket('B202', {
      serviceId: 'svc-2',
      serviceCode: 'SVC-0002',
      serviceName: 'Xét nghiệm máu',
    });
    const matchingServiceTicket = buildPublicTicket('A105', {
      serviceId: 'svc-1',
      serviceCode: 'SVC-0001',
      serviceName: 'Khám tổng quát',
    });
    servers.state.tickets.set('B202', otherServiceTicket);
    servers.state.tickets.set('A105', matchingServiceTicket);
    servers.state.ticketRecoverByPhone.set('0907778888', ['B202', 'A105']);

    await page.goto(
      `${servers.baseUrl}/pk-alpha/tickets/recover?customerPhone=0907778888&serviceId=svc-1`
    );

    await expect(page.getByLabel(/Số điện thoại/)).toHaveValue('0907778888');

    const ticketList = page.locator('[data-recovered-ticket-list="true"]');
    await expect(ticketList).toBeVisible();
    await expect(ticketList.locator('li')).toHaveCount(1);
    await expect(ticketList).toContainText('A105');
    await expect(ticketList).not.toContainText('B202');
    await expect(ticketList.locator('[data-service-match-badge="true"]')).toHaveText(
      'Dịch vụ đã chọn'
    );

    // Toggle to view all recovered tickets for that phone (matching service stays first).
    await page.getByRole('button', { name: 'Xem tất cả phiếu (2)' }).click();
    await expect(ticketList.locator('li')).toHaveCount(2);
    await expect(ticketList.locator('li').nth(0)).toContainText('A105');
    await expect(ticketList.locator('li').nth(0)).toHaveAttribute('data-matching-service', 'true');
    await expect(ticketList.locator('li').nth(1)).toContainText('B202');
    await expect(ticketList.locator('li').nth(1)).toHaveAttribute('data-matching-service', 'false');
  });

  test('streams live perforated Queue Ticket updates and stops cleanly on terminal 204 closure without reconnect loops', async ({
    page,
  }) => {
    const ticket = buildPublicTicket('A105', {
      status: 'WAITING',
      peopleAheadCount: 3,
      estimatedWaitMinutes: 15,
      currentServingNumber: 'A102',
      counterLabel: null,
    });
    servers.state.tickets.set('A105', ticket);

    await page.goto(`${servers.baseUrl}/pk-alpha/tickets/A105`);
    await servers.sse.waitForTicketClient('A105');

    await expect(page.locator('[data-perforated-ticket="true"]')).toBeVisible();
    await expect(page.locator('[data-ticket-hero-code="true"]')).toHaveText('A105');
    await expect(page.locator('[data-ticket-status-banner="WAITING"]')).toBeVisible();
    await expect(page.locator('[data-metric="peopleAheadCount"]')).toHaveText('3');
    await expect(page.locator('[data-metric="estimatedWaitMinutes"]')).toHaveText('15 phút');
    await expect(page.locator('[data-metric="currentServingNumber"]')).toHaveText('A102');

    // Never renders customer or staff PII on the public ticket page.
    const initialTicketText = await page.locator('main').innerText();
    expect(initialTicketText).not.toContain(SENSITIVE_PII_NAME);
    expect(initialTicketText).not.toContain(SENSITIVE_PII_PHONE);
    expect(initialTicketText).not.toContain(SENSITIVE_PII_PROVIDER);

    // Live SSE update: WAITING -> CALLING
    servers.sse.emitTicketEvent('A105', 'TICKET_CALLED', {
      status: 'CALLING',
      counterLabel: 'Quầy 03',
      peopleAheadCount: 0,
      estimatedWaitMinutes: 0,
      currentServingNumber: 'A105',
    });

    await expect(page.locator('[data-ticket-status-banner="CALLING"]')).toBeVisible();
    await expect(page.locator('[data-ticket-status-banner="CALLING"]')).toContainText(
      'Quầy phục vụ: Quầy 03'
    );
    await expect(page.locator('[data-metric="peopleAheadCount"]')).toHaveText('0');

    // Live SSE update: CALLING -> SERVING
    servers.sse.emitTicketEvent('A105', 'TICKET_SERVING', {
      status: 'SERVING',
      counterLabel: 'Quầy 03',
    });
    await expect(page.locator('[data-ticket-status-banner="SERVING"]')).toBeVisible();

    // Terminal 204 stream closure: mark COMPLETED + return 204 on stream, close active stream ->
    // EventSource reconnect gets 204 -> single REST snapshot disambiguates COMPLETED -> enters terminal
    // with zero further SSE reconnect loops.
    const snapshotsBeforeClose = servers.state.ticketSnapshotFetchCounts.get('A105') ?? 0;
    const completedRecord: MockPublicTicketRecord = {
      ...servers.state.tickets.get('A105')!,
      status: 'COMPLETED',
      feedbackToken: 'fb-tok-105',
      completedAt: '2026-12-20T09:30:00Z',
    };
    servers.state.tickets.set('A105', completedRecord);
    servers.state.ticketStreamReturn204.add('A105');
    servers.sse.closeTicketStreams('A105');

    await expect(page.locator('[data-ticket-status-banner="COMPLETED"]')).toBeVisible({
      timeout: 15_000,
    });
    const feedbackLink = page.getByRole('link', { name: 'Đánh giá trải nghiệm' });
    await expect(feedbackLink).toHaveAttribute('href', '/pk-alpha/feedback/fb-tok-105');

    // Record connection & snapshot counts after terminal settlement and verify zero reconnect loop.
    const connectsAfterTerminal = servers.state.ticketStreamConnectCounts.get('A105') ?? 0;
    const snapshotsAfterTerminal = servers.state.ticketSnapshotFetchCounts.get('A105') ?? 0;
    expect(connectsAfterTerminal).toBe(2);
    expect(snapshotsAfterTerminal).toBe(snapshotsBeforeClose + 1);

    await page.waitForTimeout(1_500);
    expect(servers.state.ticketStreamConnectCounts.get('A105')).toBe(connectsAfterTerminal);
    expect(servers.state.ticketSnapshotFetchCounts.get('A105')).toBe(snapshotsAfterTerminal);

    // Ensure feedbackToken is never persisted to nt.tickets.v1 in localStorage.
    const ticketLedgerRaw = await page.evaluate(() => window.localStorage.getItem('nt.tickets.v1'));
    expect(ticketLedgerRaw).toBeTruthy();
    expect(ticketLedgerRaw).not.toContain('fb-tok-105');
  });

  test('submits customer feedback on /feedback/[token] and handles 409 FEEDBACK_003 and 404 FEEDBACK_001', async ({
    page,
  }) => {
    servers.state.feedbackForms.set('fb-tok-valid', {
      ticketCode: 'A108',
      serviceName: 'Khám tổng quát',
      providerName: 'Bác sĩ Lan',
      tenantName: 'Phòng khám Alpha',
      completedAt: '2026-12-20T09:30:00Z',
    });

    // 1. Valid feedback token: render form, submit 5-star rating + comment, verify confirmation.
    await page.goto(`${servers.baseUrl}/pk-alpha/feedback/fb-tok-valid`);
    await expect(page.getByText('Khám tổng quát')).toBeVisible();
    await expect(page.getByText('A108')).toBeVisible();

    await page.getByRole('radio', { name: '5 sao - Rất hài lòng' }).click();
    await page.getByRole('textbox').fill('Bác sĩ tư vấn rất tận tình và chu đáo.');
    await page.getByRole('button', { name: 'Gửi đánh giá' }).click();

    await expect(page.getByRole('heading', { name: 'Cảm ơn bạn đã đánh giá' })).toBeVisible();
    expect(servers.state.feedbackSubmitCalls).toHaveLength(1);
    expect(servers.state.feedbackSubmitCalls[0]).toMatchObject({
      token: 'fb-tok-valid',
      body: {
        ratingScore: 5,
        comment: 'Bác sĩ tư vấn rất tận tình và chu đáo.',
      },
    });

    // 2. Reloading the same submitted token triggers 409 FEEDBACK_003 already-submitted state.
    await page.reload();
    await expect(
      page.getByRole('heading', { name: 'Bạn đã gửi đánh giá cho lượt phục vụ này' })
    ).toBeVisible();
    await expect(page.locator('main')).not.toContainText('FEEDBACK_003');

    // 3. Unknown token triggers 404 FEEDBACK_001 invalid-link state without leaking raw code.
    await page.goto(`${servers.baseUrl}/pk-alpha/feedback/fb-tok-unknown`);
    await expect(
      page.getByRole('heading', { name: 'Không tìm thấy liên kết đánh giá' })
    ).toBeVisible();
    await expect(page.locator('main')).not.toContainText('FEEDBACK_001');
  });

  test('recovers active Queue Tickets by phone on /tickets/recover and handles empty 404 TICKET_009 state', async ({
    page,
  }) => {
    const activeTicket = buildPublicTicket('A205', {
      status: 'WAITING',
      serviceId: 'svc-1',
      serviceCode: 'SVC-0001',
      serviceName: 'Khám tổng quát',
    });
    servers.state.tickets.set('A205', activeTicket);
    servers.state.ticketRecoverByPhone.set('0908889999', ['A205']);

    await page.goto(`${servers.baseUrl}/pk-alpha/tickets/recover`);

    // 1. Phone with no active tickets -> 404 TICKET_009 renders empty recovery state without raw code.
    const phoneInput = page.locator('#recover-phone');
    await phoneInput.fill('0900001111');
    await page.getByRole('button', { name: 'Tìm phiếu đang hoạt động' }).click();

    await expect(page.locator('[data-recover-empty="true"]')).toBeVisible();
    await expect(page.locator('main')).not.toContainText('TICKET_009');

    // 2. Phone with active ticket -> lists ticket with Mở phiếu link to /pk-alpha/tickets/A205.
    await phoneInput.fill('0908889999');
    await page.getByRole('button', { name: 'Tìm phiếu đang hoạt động' }).click();

    const resultList = page.locator('[data-recovered-ticket-list="true"]');
    await expect(resultList).toBeVisible();
    await expect(resultList).toContainText('A205');
    const openLink = resultList.getByRole('link', { name: 'Mở phiếu' });
    await expect(openLink).toHaveAttribute('href', '/pk-alpha/tickets/A205');

    await openLink.click();
    await page.waitForURL('**/pk-alpha/tickets/A205');
    await expect(page.locator('[data-ticket-hero-code="true"]')).toHaveText('A205');
  });
});
