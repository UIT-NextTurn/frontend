import { expect, type Locator, type Page, test } from '@playwright/test';

import {
  collectContrastViolations,
  collectFontAudit,
  collectMotionAudit,
  collectOverflowViolations,
  collectRenderedCopyText,
  collectTouchTargetViolations,
  computeStaticContrast,
  getGlossaryAvoidTerms,
  scanRenderedCopy,
  waitForVisualSettled,
} from './support/accessibility-audit';
import {
  type E2eServerHandle,
  type MockLobbyDisplayRecord,
  type MockPublicTicketRecord,
  startE2eServers,
} from './support/e2e-harness';
import {
  type AuditMockState,
  createAuditMockState,
  createMockAuditRoutes,
  resetAuditMockState,
} from './support/mock-audit-routes';
import {
  type CounterMockState,
  type MockCounterBoardTicket,
  type MockCounterReceptionPoint,
  createCounterMockState,
  createMockCounterRoutes,
  resetCounterMockState,
} from './support/mock-counter-routes';
import { installLoopbackNetworkGuard, type LoopbackNetworkGuard } from './support/network-guard';
import {
  type MockPlatformTenant,
  type MockQuotaWatchboardRow,
  type PlatformMockState,
  createMockPlatformRoutes,
  createPlatformMockState,
  resetPlatformMockState,
} from './support/mock-platform-routes';
import {
  type MockNotificationLog,
  type MockNotificationTemplate,
  type MockTenantService,
  type MockTenantShift,
  type MockTenantSlot,
  type MockTenantStaff,
  type TenantAdminMockState,
  createMockTenantAdminRoutes,
  createTenantAdminMockState,
  resetTenantAdminMockState,
} from './support/mock-tenant-admin-routes';

const TENANT_SLUG = 'pk-alpha';
const APPOINTMENT_CODE = 'APT-20261220-0001';
const CUSTOMER_PHONE = '0901234567';
const CUSTOMER_EMAIL = 'khach.hang@example.vn';
const FEEDBACK_TOKEN = 'fb-tok-104';
const DUPLICATE_PHONE = '0907778888';
const DESKTOP_VIEWPORT = { width: 1440, height: 900 };
const MOBILE_VIEWPORT = { width: 375, height: 812 };

let servers: E2eServerHandle;
let counterState: CounterMockState;
let tenantState: TenantAdminMockState;
let platformState: PlatformMockState;
let auditState: AuditMockState;
let networkGuard: LoopbackNetworkGuard;

function getTomorrowIsoUtc(): string {
  return new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function getTodayIsoUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function getVietnamTodayIso(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const year = parts.find((part) => part.type === 'year')?.value ?? '2026';
  const month = parts.find((part) => part.type === 'month')?.value ?? '12';
  const day = parts.find((part) => part.type === 'day')?.value ?? '21';
  return `${year}-${month}-${day}`;
}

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
    customerName: 'Nguyễn Văn An',
    customerPhone: CUSTOMER_PHONE,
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

function makePublicTicket(
  ticketCode: string,
  overrides: Partial<MockPublicTicketRecord> = {}
): MockPublicTicketRecord {
  const today = getTodayIsoUtc();
  return {
    ticketCode,
    sequenceNumber: 105,
    workDate: today,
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
    issuedAt: `${today}T09:00:00Z`,
    calledAt: null,
    servedAt: null,
    completedAt: null,
    ...overrides,
  };
}

function seedFixtures(): void {
  const tomorrow = getTomorrowIsoUtc();
  const today = getTodayIsoUtc();
  const vietnamToday = getVietnamTodayIso();
  const nowIso = new Date().toISOString();
  const activeServices = [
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

  servers.state.services = activeServices;
  servers.state.calendarSettings = {
    minLeadTimeHours: 2,
    maxAdvanceBookingDays: 14,
    cancellationDeadlineHours: 12,
    specialistSelectionMode: 'OPTIONAL',
  };
  servers.state.specialists = [
    { id: 'sp-lan', staffCode: 'SP-01', fullName: 'Bác sĩ Lan' },
    { id: 'sp-c302', staffCode: 'SP-02', fullName: 'Phòng C302' },
  ];
  servers.state.slotServicePointMap = {
    '09:00:00': ['sp-lan'],
    '10:00:00': ['sp-lan', 'sp-c302'],
  };
  servers.state.appointments.set(APPOINTMENT_CODE, {
    id: 'appt-uuid-0001',
    appointmentCode: APPOINTMENT_CODE,
    tenantCode: TENANT_SLUG,
    tenantName: 'Phòng khám Alpha',
    serviceId: 'svc-1',
    serviceCode: 'SVC-0001',
    serviceName: 'Khám tổng quát',
    slotId: `slot-${tomorrow}-0900`,
    workDate: tomorrow,
    slotStart: '09:00:00',
    slotEnd: '09:30:00',
    customerName: 'Nguyễn Văn An',
    customerPhone: CUSTOMER_PHONE,
    customerEmail: CUSTOMER_EMAIL,
    requestedProviderId: 'sp-lan',
    requestedProviderCode: 'SP-01',
    requestedProviderName: 'Bác sĩ Lan',
    qrToken: 'qr-e2e-token-0001',
    status: 'CONFIRMED',
    canModify: true,
    createdAt: nowIso,
  });

  const publicTickets: MockPublicTicketRecord[] = [
    makePublicTicket('A101', {
      approachingTurnAlert: true,
      customerType: 'APPOINTMENT',
    }),
    makePublicTicket('A102', {
      status: 'CALLING',
      counterLabel: 'Quầy 03',
      calledAt: `${today}T09:10:00Z`,
      peopleAheadCount: 0,
      estimatedWaitMinutes: 0,
      currentServingNumber: 'A102',
      customerType: 'APPOINTMENT',
    }),
    makePublicTicket('A104', {
      status: 'COMPLETED',
      completedAt: `${today}T09:30:00Z`,
      feedbackToken: FEEDBACK_TOKEN,
      feedbackExpiresAt: `${tomorrow}T09:30:00Z`,
      peopleAheadCount: 0,
      estimatedWaitMinutes: 0,
      currentServingNumber: 'A104',
    }),
    makePublicTicket('A105', {
      status: 'NO_SHOW',
      peopleAheadCount: 0,
      estimatedWaitMinutes: 0,
    }),
    makePublicTicket('W001'),
  ];
  for (const ticket of publicTickets) {
    servers.state.tickets.set(ticket.ticketCode, ticket);
  }
  servers.state.ticketRecoverByPhone.set(CUSTOMER_PHONE, ['W001']);
  servers.state.ticketRecoverByPhone.set(DUPLICATE_PHONE, ['W001']);
  servers.state.walkInDuplicatePhones.set(DUPLICATE_PHONE, 'W001');

  const baseReceptionPoint = {
    tenantCode: TENANT_SLUG,
    tenantName: 'Phòng khám Alpha',
    receptionPointId: 'rp-main',
    pointCode: 'RP-01',
    pointName: 'Quầy tiếp đón chính',
    locationLabel: 'Tầng 1 - Sảnh A',
    qrMode: 'DYNAMIC' as const,
    scopedService: null,
    availableServices: activeServices,
    supportsAppointmentCheckIn: true,
    supportsWalkIn: true,
    status: 'ACTIVE' as const,
  };
  servers.state.receptionPointsByToken.set('qr-main', baseReceptionPoint);
  servers.state.receptionPointsByToken.set('qr-expired', {
    ...baseReceptionPoint,
    status: 'EXPIRED',
  });
  servers.state.receptionPointsByToken.set('qr-inactive', {
    ...baseReceptionPoint,
    status: 'INACTIVE',
  });

  const lobbyDisplay: MockLobbyDisplayRecord = {
    tenantCode: TENANT_SLUG,
    workDate: today,
    callingTickets: [
      {
        ticketCode: 'A102',
        serviceName: 'Khám tổng quát',
        counterLabel: 'Quầy 03',
        status: 'CALLING',
        recallCount: 0,
        calledAt: `${today}T09:10:00Z`,
        servedAt: null,
      },
      {
        ticketCode: 'A103',
        serviceName: 'Xét nghiệm máu',
        counterLabel: 'Phòng 201',
        status: 'CALLING',
        recallCount: 1,
        calledAt: `${today}T09:11:00Z`,
        servedAt: null,
      },
    ],
    servingTickets: [
      {
        ticketCode: 'S001',
        serviceName: 'Khám tổng quát',
        counterLabel: 'Phòng 101',
        status: 'SERVING',
        recallCount: 0,
        calledAt: null,
        servedAt: `${today}T09:05:00Z`,
      },
    ],
    generatedAt: `${today}T09:12:00Z`,
  };
  servers.state.lobbyDisplay = lobbyDisplay;

  const receptionPoint: MockCounterReceptionPoint = {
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
  counterState.receptionPoints = [receptionPoint];
  counterState.qrTokensByPointId.set('rp-main', 'dyn-qr-tok-audit');
  counterState.specialists = [
    {
      staffId: 'sp-lan',
      staffCode: 'SP-01',
      fullName: 'Bác sĩ Lan',
      busyServingCount: 0,
      servedCountToday: 2,
      available: true,
    },
  ];
  counterState.waitingTickets = [
    makeBoardTicket({
      id: 'tkt-w1',
      ticketCode: 'W001',
      sequenceNumber: 1,
      status: 'WAITING',
      version: 1,
    }),
  ];
  counterState.callingTickets = [
    makeBoardTicket({
      id: 'tkt-c1',
      ticketCode: 'C001',
      sequenceNumber: 2,
      status: 'CALLING',
      counterStaffId: 'user-cs-1',
      counterStaffName: 'Lê Minh',
      counterLabel: 'Quầy 02',
      calledAt: new Date(Date.now() - 5 * 60_000).toISOString(),
      version: 2,
    }),
  ];
  counterState.servingTickets = [
    makeBoardTicket({
      id: 'tkt-s1',
      ticketCode: 'S001',
      sequenceNumber: 3,
      status: 'SERVING',
      counterStaffId: 'user-cs-1',
      counterStaffName: 'Lê Minh',
      counterLabel: 'Quầy 02',
      calledAt: new Date(Date.now() - 7 * 60_000).toISOString(),
      servedAt: new Date(Date.now() - 6 * 60_000).toISOString(),
      providerId: 'sp-lan',
      providerName: 'Bác sĩ Lan',
      version: 2,
    }),
  ];

  const tenantServices: MockTenantService[] = [
    {
      id: 'svc-1',
      serviceCode: 'SVC-0001',
      serviceName: 'Khám tổng quát',
      standardDuration: 30,
      price: 200000,
      status: 'ACTIVE',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'svc-2',
      serviceCode: 'SVC-0002',
      serviceName: 'Xét nghiệm máu',
      standardDuration: 20,
      price: 150000,
      status: 'INACTIVE',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
  tenantState.services = tenantServices;
  const tenantStaff: MockTenantStaff[] = [
    {
      id: 'stf-1',
      staffCode: 'STF-0001',
      keycloakUserId: null,
      fullName: 'Bác sĩ Lan',
      email: 'lan@pk-alpha.vn',
      phoneNumber: CUSTOMER_PHONE,
      role: 'SPECIALIST',
      status: 'ACTIVE',
      assignedServices: [tenantServices[0]],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'stf-2',
      staffCode: 'STF-0002',
      keycloakUserId: 'kc-2',
      fullName: 'Lê Minh',
      email: 'minh@pk-alpha.vn',
      phoneNumber: '0912345678',
      role: 'COUNTER',
      status: 'ACTIVE',
      assignedServices: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
  tenantState.staff = tenantStaff;
  const tenantShifts: MockTenantShift[] = [
    {
      id: 'shift-1',
      staffId: 'stf-1',
      staffCode: 'STF-0001',
      staffFullName: 'Bác sĩ Lan',
      serviceId: 'svc-1',
      serviceName: 'Khám tổng quát',
      workDate: vietnamToday,
      shiftStart: '08:00:00',
      shiftEnd: '12:00:00',
      status: 'SCHEDULED',
      createdAt: nowIso,
    },
  ];
  tenantState.shifts = tenantShifts;
  const tenantSlots: MockTenantSlot[] = [
    {
      id: `slot-${vietnamToday}-0900`,
      serviceId: 'svc-1',
      serviceName: 'Khám tổng quát',
      workDate: vietnamToday,
      slotStart: '09:00:00',
      slotEnd: '09:30:00',
      capacityPerSlot: 2,
      bookedCount: 1,
      availableCount: 1,
      status: 'AVAILABLE',
    },
  ];
  tenantState.slots = tenantSlots;

  const templateRows: Array<[string, string]> = [
    ['APT_CONFIRMATION', 'Xác nhận lịch hẹn'],
    ['APT_REMINDER_24H', 'Nhắc lịch hẹn trước 24 giờ'],
    ['APT_REMINDER_1H', 'Nhắc lịch hẹn trước 1 giờ'],
    ['APPROACHING_TURN_ALERT', 'Cảnh báo sắp đến lượt'],
    ['TICKET_CALLED_ALERT', 'Thông báo gọi số'],
    ['FEEDBACK_SURVEY', 'Đánh giá trải nghiệm'],
  ];
  const templates: MockNotificationTemplate[] = templateRows.map(([code, name], index) => ({
    id: index === 0 || index === 4 ? null : `tpl-${index}`,
    templateCode: code,
    templateName: name,
    channel: code === 'TICKET_CALLED_ALERT' ? 'PUSH' : 'EMAIL',
    subjectTemplate: `Tiêu đề ${name}`,
    bodyTemplate: `Xin chào {{customer_name}}, nội dung ${name.toLowerCase()} cho {{appointment_code}}.`,
    isActive: true,
    customized: index === 1,
    updatedAt: index === 1 ? nowIso : null,
  }));
  tenantState.templates = templates;

  const notificationLogs: MockNotificationLog[] = [
    {
      id: 'log-push',
      appointmentId: null,
      appointmentCode: null,
      ticketId: 'tkt-w1',
      ticketCode: 'W001',
      recipientContact: CUSTOMER_PHONE,
      channel: 'PUSH',
      templateCode: 'TICKET_CALLED_ALERT',
      messagePayload: 'Mời khách phiếu W001 đến Quầy 02',
      status: 'SUCCESS',
      errorMessage: null,
      sentAt: `${today}T09:00:00Z`,
    },
    {
      id: 'log-email',
      appointmentId: 'appt-uuid-0001',
      appointmentCode: APPOINTMENT_CODE,
      ticketId: null,
      ticketCode: null,
      recipientContact: CUSTOMER_EMAIL,
      channel: 'EMAIL',
      templateCode: 'APT_REMINDER_24H',
      messagePayload: `Nhắc lịch hẹn ${APPOINTMENT_CODE}`,
      status: 'SUCCESS',
      errorMessage: null,
      sentAt: `${today}T09:01:00Z`,
    },
    {
      id: 'log-failed',
      appointmentId: 'appt-uuid-0001',
      appointmentCode: APPOINTMENT_CODE,
      ticketId: null,
      ticketCode: null,
      recipientContact: CUSTOMER_EMAIL,
      channel: 'EMAIL',
      templateCode: 'APT_REMINDER_1H',
      messagePayload: null,
      status: 'FAILED',
      errorMessage: 'SMTP timeout',
      sentAt: `${today}T09:02:00Z`,
    },
  ];
  tenantState.notificationLogs = notificationLogs;
  tenantState.staffLeaderboard = [
    {
      staffId: 'stf-1',
      staffCode: 'STF-0001',
      staffName: 'Bác sĩ Lan',
      servedCount: 12,
      avgServeMinutes: 10,
      overtimeCount: 0,
      totalFeedbackCount: 10,
      positiveFeedbackCount: 10,
      positiveFeedbackRate: 100,
    },
  ];

  const platformTenants: MockPlatformTenant[] = [
    {
      id: 't-active',
      tenantCode: 'pk-alpha',
      tenantName: 'Phòng khám Alpha',
      adminEmail: 'admin@pk-alpha.vn',
      phoneNumber: CUSTOMER_PHONE,
      status: 'ACTIVE',
      activeStaffCount: 4,
      todayTicketsCount: 12,
      quotas: {
        maxStaffs: 200,
        dailyTicketQuota: 10000,
        maxServices: 100,
        maxAppointments: 25000,
      },
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 't-pending',
      tenantCode: 'pk-pending',
      tenantName: 'Cơ sở Chờ Duyệt',
      adminEmail: 'pending@pk.vn',
      phoneNumber: '0902222222',
      status: 'PENDING_APPROVAL',
      activeStaffCount: 0,
      todayTicketsCount: 0,
      quotas: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 't-suspended',
      tenantCode: 'pk-suspended',
      tenantName: 'Cơ sở Tạm Ngưng',
      adminEmail: 'suspended@pk.vn',
      phoneNumber: '0903333333',
      status: 'SUSPENDED',
      activeStaffCount: 2,
      todayTicketsCount: 3,
      quotas: {
        maxStaffs: 200,
        dailyTicketQuota: 10000,
        maxServices: 100,
        maxAppointments: 25000,
      },
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 't-rejected',
      tenantCode: 'pk-rejected',
      tenantName: 'Cơ sở Bị Từ Chối',
      adminEmail: 'rejected@pk.vn',
      phoneNumber: '0904444444',
      status: 'REJECTED',
      activeStaffCount: 0,
      todayTicketsCount: 0,
      quotas: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
  platformState.tenants = platformTenants;

  const quotaRows: MockQuotaWatchboardRow[] = [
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
      tenantId: 't-pending',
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
      tenantId: 't-rejected',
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
  platformState.quotaRows = quotaRows;

  auditState.feedbackForms.set(FEEDBACK_TOKEN, {
    feedbackToken: FEEDBACK_TOKEN,
    ticketId: 'tkt-104',
    ticketCode: 'A104',
    serviceId: 'svc-1',
    serviceName: 'Khám tổng quát',
    providerId: 'sp-lan',
    providerName: 'Bác sĩ Lan',
    customerName: 'Nguyễn Văn An',
    completedAt: `${today}T09:30:00Z`,
    expiresAt: `${tomorrow}T09:30:00Z`,
    availableCriteriaTags: ['Thân thiện', 'Nhanh chóng', 'Chuyên nghiệp'],
  });
  auditState.feedbackFailures.set('fb-expired', {
    status: 410,
    errorCode: 'FEEDBACK_002',
    message: 'Feedback link expired',
  });
  auditState.feedbackFailures.set('fb-submitted', {
    status: 409,
    errorCode: 'FEEDBACK_003',
    message: 'Feedback already submitted',
  });
  auditState.feedbackFailures.set('fb-incomplete', {
    status: 409,
    errorCode: 'FEEDBACK_005',
    message: 'Ticket service not completed',
  });
  auditState.feedbackSummary = {
    totalFeedbacks: 2,
    averageRating: 4.5,
    csatPercentage: 100,
    negativeCount: 1,
    ratingDistribution: { '1': 0, '2': 1, '3': 0, '4': 0, '5': 1 },
  };
  auditState.feedbackRows = [
    {
      id: 'fb-1',
      ticketId: 'tkt-104',
      ticketCode: 'A104',
      customerName: 'Nguyễn Văn An',
      customerPhone: CUSTOMER_PHONE,
      serviceId: 'svc-1',
      serviceName: 'Khám tổng quát',
      providerId: 'sp-lan',
      providerName: 'Bác sĩ Lan',
      ratingScore: 5,
      criteriaRatings: { 'Thân thiện': 5, 'Nhanh chóng': 5 },
      comment: 'Phục vụ nhanh và chu đáo.',
      negativeFlag: false,
      createdAt: `${today}T09:31:00Z`,
    },
    {
      id: 'fb-2',
      ticketId: 'tkt-105',
      ticketCode: 'A105',
      customerName: 'Trần Thị Bình',
      customerPhone: '0912345678',
      serviceId: 'svc-1',
      serviceName: 'Khám tổng quát',
      providerId: 'sp-lan',
      providerName: 'Bác sĩ Lan',
      ratingScore: 2,
      criteriaRatings: { 'Thời gian chờ': 2 },
      comment: 'Thời gian chờ hơi lâu.',
      negativeFlag: true,
      createdAt: `${today}T09:32:00Z`,
    },
  ];
  auditState.idpConfig = {
    providerId: 'google',
    displayName: 'Đăng nhập Google',
    clientId: 'pk-alpha-google-0001',
    emailDomains: ['pk-alpha.vn'],
    enabled: true,
  };
  auditState.calendarSettings = {
    id: 'cal-settings-1',
    minLeadTimeHours: 2,
    maxAdvanceBookingDays: 14,
    cancellationDeadlineHours: 12,
    specialistSelectionMode: 'OPTIONAL',
    updatedAt: '2026-12-20T08:00:00Z',
  };
}

test.beforeAll(async () => {
  counterState = createCounterMockState();
  tenantState = createTenantAdminMockState();
  platformState = createPlatformMockState();
  auditState = createAuditMockState();
  servers = await startE2eServers({
    extraRouteHandlers: [
      ...createMockCounterRoutes(counterState),
      ...createMockTenantAdminRoutes(tenantState),
      ...createMockPlatformRoutes(platformState),
      ...createMockAuditRoutes(auditState),
    ],
  });
});

test.afterAll(async () => {
  await servers?.stop();
});

test.beforeEach(async ({ context }) => {
  servers.resetState();
  resetCounterMockState(counterState);
  resetTenantAdminMockState(tenantState);
  resetPlatformMockState(platformState);
  resetAuditMockState(auditState);
  seedFixtures();
  await context.clearCookies();
  networkGuard = await installLoopbackNetworkGuard(context);
});

test.afterEach(() => {
  networkGuard?.assertNoExternalRequests();
});

async function loginWithCode(
  page: Page,
  code: 'code-tenant-admin' | 'code-counter-staff' | 'code-superadmin',
  expectedPath: string
): Promise<void> {
  await page.goto(`${servers.baseUrl}/auth/callback?code=${code}`);
  await page.waitForURL(`**${expectedPath}`);
}

async function assertFontsLoaded(page: Page, label: string): Promise<void> {
  const fontAudit = await collectFontAudit(page);
  const diagnostics = `mono=${fontAudit.monoProbeFontFamily}; loaded=[${fontAudit.loadedFamilies.join(', ')}]`;
  expect(fontAudit.lang, `${label}: html lang`).toBe('vi');
  expect(fontAudit.monoProbeFontFamily, `${label}: mono font family (${diagnostics})`).toMatch(
    /jetbrains[\s_-]*mono/i
  );
  expect(fontAudit.beVietnamProLoaded, `${label}: Be Vietnam Pro loaded (${diagnostics})`).toBe(
    true
  );
  expect(fontAudit.jetBrainsMonoLoaded, `${label}: JetBrains Mono loaded (${diagnostics})`).toBe(
    true
  );
  expect(
    fontAudit.beVietnamProFaceCount,
    `${label}: Be Vietnam Pro faces (${diagnostics})`
  ).toBeGreaterThan(0);
  expect(
    fontAudit.jetBrainsMonoFaceCount,
    `${label}: JetBrains Mono faces (${diagnostics})`
  ).toBeGreaterThan(0);
  expect(fontAudit.bodyFontFamily, `${label}: body font family`).toMatch(
    /be[\s_-]*vietnam[\s_-]*pro/i
  );
  expect(fontAudit.bodyLineHeightRatio, `${label}: body line height`).toBeGreaterThanOrEqual(1.4);
  expect(fontAudit.diacriticProbeFontFamily, `${label}: diacritic font family`).toMatch(
    /be[\s_-]*vietnam[\s_-]*pro/i
  );
  expect(fontAudit.diacriticProbeWidth, `${label}: diacritic glyph width`).toBeGreaterThan(0);
  expect(fontAudit.diacriticFontCheck, `${label}: diacritic font check`).toBe(true);
  console.log(`[audit:fonts] ${label} ${JSON.stringify(fontAudit)}`);
}

async function auditRoute(
  page: Page,
  label: string,
  ready: Locator,
  options: {
    fonts?: boolean;
    expectLiveRegion?: boolean;
    expectMain?: boolean;
    expectHeading?: boolean;
  } = {}
): Promise<void> {
  await expect(ready).toBeVisible({ timeout: 15_000 });
  await waitForVisualSettled(page);

  if (options.expectMain ?? true) {
    await expect(page.locator('main').first(), `${label}: main landmark visible`).toBeVisible();
  }
  if (options.expectHeading ?? true) {
    await expect(page.locator('h1').first(), `${label}: visible h1 heading`).toBeVisible();
  }

  const contrastViolations = await collectContrastViolations(page);
  expect(
    contrastViolations,
    `${label} WCAG AA contrast violations:\n${JSON.stringify(contrastViolations, null, 2)}`
  ).toEqual([]);

  const renderedText = await collectRenderedCopyText(page);
  const copyScan = scanRenderedCopy(renderedText);
  expect(
    copyScan.internalCodes,
    `${label} raw internal error codes:\n${JSON.stringify(copyScan.internalCodes, null, 2)}`
  ).toEqual([]);
  expect(
    copyScan.avoidTerms,
    `${label} banned glossary terms:\n${JSON.stringify(copyScan.avoidTerms, null, 2)}`
  ).toEqual([]);

  if (options.expectLiveRegion) {
    const liveRegionCount = await page.locator('[aria-live="polite"]').count();
    expect(liveRegionCount, `${label}: aria-live polite regions`).toBeGreaterThan(0);
  }

  if (options.fonts) {
    await assertFontsLoaded(page, label);
  }
}

async function completeEmailOtp(
  scope: Page | Locator,
  email: string,
  otp = '123456'
): Promise<void> {
  await scope.getByLabel('Email nhận mã').fill(email);
  await scope.getByRole('button', { name: 'Gửi mã xác minh' }).click();
  await scope.getByLabel('Mã xác minh (6 chữ số)').fill(otp);
  await scope.getByRole('button', { name: 'Xác nhận mã' }).click();
}

async function findFirstEnabledBookingDate(page: Page): Promise<Locator> {
  const dateSection = page.getByRole('region', { name: 'Chọn ngày hẹn' });
  const loadingText = page.getByText('Đang kiểm tra ngày còn khung giờ trống...');
  await expect(dateSection).toBeVisible({ timeout: 15_000 });
  await expect(loadingText).toHaveCount(0, { timeout: 15_000 });

  const enabledDates = dateSection.locator('button[data-day]:not([disabled])');
  if ((await enabledDates.count()) === 0) {
    // On the last day of a calendar month, all days in the current month are <= today
    // so the earliest bookable date (tomorrow) is in the next month.
    await dateSection.getByRole('button', { name: 'Tháng sau' }).click();
    await expect(loadingText).toHaveCount(0, { timeout: 15_000 });
  }

  const firstEnabledDate = enabledDates.first();
  await expect(firstEnabledDate).toBeVisible({ timeout: 15_000 });
  return firstEnabledDate;
}

async function performAppointmentLookup(page: Page): Promise<void> {
  await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/appointments/lookup`);
  await expect(page.getByRole('heading', { name: 'Tra cứu lịch hẹn' })).toBeVisible();
  await page.getByLabel('Mã lịch hẹn').fill(APPOINTMENT_CODE);
  await page.getByLabel('Số điện thoại').fill(CUSTOMER_PHONE);
  await page.getByRole('button', { name: 'Tra cứu lịch hẹn' }).click();
  await page.waitForURL(`**/${TENANT_SLUG}/appointments/${APPOINTMENT_CODE}`);
  await expect(page.getByRole('heading', { name: 'Lịch hẹn của bạn' })).toBeVisible({
    timeout: 15_000,
  });
}

async function auditMobilePage(
  page: Page,
  label: string
): Promise<{
  checkedCount: number;
  primaryCheckedCount: number;
  smallestWidth: number;
  smallestHeight: number;
  primarySmallestWidth: number;
  primarySmallestHeight: number;
  documentScrollWidth: number;
  documentClientWidth: number;
}> {
  const overflow = await collectOverflowViolations(page);
  expect(
    overflow.documentScrollWidth,
    `${label} document scrollWidth ${overflow.documentScrollWidth} > clientWidth ${overflow.documentClientWidth}; offenders=${JSON.stringify(overflow.offenders)}`
  ).toBeLessThanOrEqual(overflow.documentClientWidth);
  expect(
    overflow.bodyScrollWidth,
    `${label} body scrollWidth ${overflow.bodyScrollWidth} > clientWidth ${overflow.bodyClientWidth}; offenders=${JSON.stringify(overflow.offenders)}`
  ).toBeLessThanOrEqual(overflow.bodyClientWidth);

  const touchAudit = await collectTouchTargetViolations(page);
  expect(
    touchAudit.violations,
    `${label} touch target violations:\n${JSON.stringify(touchAudit.violations, null, 2)}`
  ).toEqual([]);

  return {
    checkedCount: touchAudit.checkedCount,
    primaryCheckedCount: touchAudit.primaryCheckedCount,
    smallestWidth: touchAudit.smallestWidth,
    smallestHeight: touchAudit.smallestHeight,
    primarySmallestWidth: touchAudit.primarySmallestWidth,
    primarySmallestHeight: touchAudit.primarySmallestHeight,
    documentScrollWidth: overflow.documentScrollWidth,
    documentClientWidth: overflow.documentClientWidth,
  };
}

test.describe('Cross-Portal Accessibility, Glossary Copy, and Design Token Audit', () => {
  test('desktop Entry and Platform Governance routes pass WCAG AA contrast, font, landmark, and copy checks', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP_VIEWPORT);
    const routes: string[] = [];

    await page.goto(`${servers.baseUrl}/login`);
    await auditRoute(page, '/login', page.getByLabel('Mã cơ sở'), { fonts: true });
    routes.push('/login');

    await page.goto(`${servers.baseUrl}/admin/login`);
    await auditRoute(
      page,
      '/admin/login',
      page.getByRole('heading', { name: 'Đăng nhập cổng nền tảng' })
    );
    routes.push('/admin/login');

    await page.goto(`${servers.baseUrl}/register`);
    await auditRoute(page, '/register', page.locator('#reg-tenant-name'));
    routes.push('/register');

    await loginWithCode(page, 'code-superadmin', '/admin');
    await auditRoute(page, '/admin', page.getByRole('heading', { name: 'Tổng quan nền tảng' }), {
      fonts: true,
    });
    routes.push('/admin');

    await page.goto(`${servers.baseUrl}/admin/tenants`);
    await auditRoute(page, '/admin/tenants', page.getByRole('heading', { name: 'Quản lý cơ sở' }));
    routes.push('/admin/tenants');

    await page.goto(`${servers.baseUrl}/admin/quotas`);
    await auditRoute(
      page,
      '/admin/quotas',
      page.getByRole('heading', { name: 'Giám sát hạn ngạch toàn nền tảng' })
    );
    routes.push('/admin/quotas');

    console.log(`[audit:sweep] Entry+Platform routes=${routes.length} ${routes.join(',')}`);
  });

  test('desktop End-user, Widget, and Queue Ticket routes pass WCAG AA contrast, live landmarks, font, and copy checks', async ({
    page,
    context,
  }) => {
    await page.setViewportSize(DESKTOP_VIEWPORT);
    const routes: string[] = [];

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}`);
    await auditRoute(
      page,
      '/pk-alpha',
      page.getByRole('link', { name: 'Đặt lịch hẹn cho Khám tổng quát' }),
      { fonts: true }
    );
    routes.push('/pk-alpha');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/account`);
    await expect(page.getByLabel('Email nhận mã')).toBeVisible({ timeout: 15_000 });
    await auditRoute(
      page,
      '/pk-alpha/account',
      page.getByRole('heading', { name: 'Tài khoản khách hàng' })
    );
    routes.push('/pk-alpha/account');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/book?serviceId=svc-1`);
    const firstEnabledDate = await findFirstEnabledBookingDate(page);
    await auditRoute(
      page,
      '/pk-alpha/book (step 1)',
      page.getByRole('region', { name: 'Chọn ngày hẹn' })
    );
    routes.push('/pk-alpha/book (step 1)');

    await firstEnabledDate.click();
    const slotButton = page.getByRole('button', { name: /09:00 - 09:30/ });
    await expect(slotButton).toBeVisible({ timeout: 15_000 });
    await auditRoute(page, '/pk-alpha/book (step 2)', slotButton);
    routes.push('/pk-alpha/book (step 2)');

    await slotButton.click();
    const otpDialog = page.getByRole('dialog');
    await expect(otpDialog).toBeVisible({ timeout: 15_000 });
    await completeEmailOtp(otpDialog, CUSTOMER_EMAIL, '123456');
    await expect(page.getByLabel('Email xác nhận')).toBeVisible({ timeout: 15_000 });
    await auditRoute(page, '/pk-alpha/book (step 3)', page.getByLabel('Email xác nhận'));
    routes.push('/pk-alpha/book (step 3)');

    // Authenticated /account shares the customer session established above.
    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/account`);
    await expect(page.getByRole('button', { name: 'Xóa thiết bị này' })).toBeVisible({
      timeout: 15_000,
    });
    await auditRoute(
      page,
      '/pk-alpha/account (authenticated)',
      page.getByRole('button', { name: 'Xóa thiết bị này' })
    );
    routes.push('/pk-alpha/account (authenticated)');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/appointments/lookup`);
    await auditRoute(
      page,
      '/pk-alpha/appointments/lookup',
      page.getByRole('heading', { name: 'Tra cứu lịch hẹn' })
    );
    routes.push('/pk-alpha/appointments/lookup');

    await performAppointmentLookup(page);
    await auditRoute(
      page,
      '/pk-alpha/appointments/[appointmentCode]',
      page.getByRole('heading', { name: 'Lịch hẹn của bạn' })
    );
    routes.push(`/pk-alpha/appointments/${APPOINTMENT_CODE}`);

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/feedback/${FEEDBACK_TOKEN}`);
    await auditRoute(
      page,
      '/pk-alpha/feedback/[token]',
      page.getByRole('radiogroup', { name: 'Mức độ hài lòng' })
    );
    routes.push('/pk-alpha/feedback/[token]');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/widget`);
    await auditRoute(page, '/pk-alpha/widget', page.locator('main[data-presentation="widget"]'), {
      fonts: true,
      expectHeading: false,
    });
    routes.push('/pk-alpha/widget');

    // Widget post-OTP fallback state renders real interactive Widget booking controls.
    const widgetFallbackPage = await context.newPage();
    await widgetFallbackPage.setViewportSize(DESKTOP_VIEWPORT);
    await widgetFallbackPage.clock.install();
    await widgetFallbackPage.goto(`${servers.baseUrl}/${TENANT_SLUG}/widget`);
    await widgetFallbackPage.clock.runFor(8_200);
    await widgetFallbackPage.clock.resume();
    await expect(
      widgetFallbackPage.getByRole('button', { name: 'Xác thực bằng email' })
    ).toBeVisible({ timeout: 15_000 });
    await widgetFallbackPage.getByRole('button', { name: 'Xác thực bằng email' }).click();
    await completeEmailOtp(widgetFallbackPage, CUSTOMER_EMAIL, '123456');
    await expect(
      widgetFallbackPage.getByRole('button', { name: 'Đặt lịch hẹn cho Khám tổng quát' })
    ).toBeVisible({ timeout: 15_000 });
    await auditRoute(
      widgetFallbackPage,
      '/pk-alpha/widget (post-OTP)',
      widgetFallbackPage.locator('main[data-presentation="widget"]'),
      { fonts: true }
    );
    await widgetFallbackPage.close();
    routes.push('/pk-alpha/widget (post-OTP)');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/tickets/A101`);
    await auditRoute(
      page,
      '/pk-alpha/tickets/A101',
      page.locator('[data-perforated-ticket="true"]'),
      { expectLiveRegion: true, fonts: true }
    );
    routes.push('/pk-alpha/tickets/A101');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/tickets/A102`);
    await auditRoute(
      page,
      '/pk-alpha/tickets/A102',
      page.locator('[data-ticket-status-banner="CALLING"]'),
      { expectLiveRegion: true }
    );
    routes.push('/pk-alpha/tickets/A102');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/tickets/A104`);
    await auditRoute(
      page,
      '/pk-alpha/tickets/A104',
      page.locator('[data-ticket-status-banner="COMPLETED"]')
    );
    routes.push('/pk-alpha/tickets/A104');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/tickets/A105`);
    await auditRoute(
      page,
      '/pk-alpha/tickets/A105',
      page.locator('[data-ticket-status-banner="NO_SHOW"]')
    );
    routes.push('/pk-alpha/tickets/A105');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/tickets/recover`);
    await auditRoute(
      page,
      '/pk-alpha/tickets/recover',
      page.getByRole('heading', { name: 'Phiếu của bạn' })
    );
    routes.push('/pk-alpha/tickets/recover');

    console.log(`[audit:sweep] End-user+Widget+Ticket routes=${routes.length} ${routes.join(',')}`);
  });

  test('desktop Lobby Display, QR Check-in, Counter Staff, and Tenant Administrator routes pass WCAG AA contrast, landmark, and copy checks', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP_VIEWPORT);
    const routes: string[] = [];

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/display`);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const audioPromptRegion = page.getByRole('region', { name: 'Thông báo bật âm thanh' });
    await expect(audioPromptRegion).toBeVisible({ timeout: 15_000 });
    await auditRoute(page, '/pk-alpha/display (audio prompt bar)', audioPromptRegion, {
      expectLiveRegion: true,
    });
    await page.getByRole('button', { name: 'Ẩn thông báo' }).click();
    await expect(audioPromptRegion).toHaveCount(0);
    await auditRoute(
      page,
      '/pk-alpha/display',
      page.locator('[data-lobby-card="calling"]').first(),
      { fonts: true, expectLiveRegion: true }
    );
    routes.push('/pk-alpha/display');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/check-in`);
    await auditRoute(
      page,
      '/pk-alpha/check-in (missing token)',
      page.locator('[data-checkin-recovery="missing_token"]')
    );
    routes.push('/pk-alpha/check-in (missing token)');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/check-in?token=qr-expired`);
    await auditRoute(
      page,
      '/pk-alpha/check-in (expired QR)',
      page.locator('[data-checkin-recovery="expired_qr"]')
    );
    routes.push('/pk-alpha/check-in (expired QR)');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/check-in?token=qr-inactive`);
    await auditRoute(
      page,
      '/pk-alpha/check-in (inactive point)',
      page.locator('[data-checkin-recovery="inactive_point"]')
    );
    routes.push('/pk-alpha/check-in (inactive point)');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/check-in?token=qr-main`);
    await auditRoute(
      page,
      '/pk-alpha/check-in',
      page.getByRole('heading', { name: 'Quầy tiếp đón chính' })
    );
    await page.getByRole('tab', { name: 'Lấy số vãng lai' }).click();
    await auditRoute(
      page,
      '/pk-alpha/check-in (walk-in tab)',
      page.getByRole('radiogroup', { name: 'Chọn dịch vụ' })
    );
    routes.push('/pk-alpha/check-in');

    await loginWithCode(page, 'code-counter-staff', `/${TENANT_SLUG}/counter`);
    await expect(page.getByTestId('counter-console')).toBeVisible({ timeout: 15_000 });
    await page.getByLabel('Dịch vụ đang phụ trách').selectOption('svc-1');
    await auditRoute(page, '/pk-alpha/counter', page.getByTestId('active-desk-strip'));
    routes.push('/pk-alpha/counter');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/counter/intake`);
    await expect(page.getByTestId('counter-intake-screen')).toBeVisible({ timeout: 15_000 });
    await page.getByLabel('Điểm tiếp đón').selectOption('rp-main');
    await expect(page.getByRole('button', { name: 'Check-in lịch hẹn' })).toBeEnabled();
    await auditRoute(
      page,
      '/pk-alpha/counter/intake',
      page.getByRole('tablist', { name: 'Hình thức tiếp nhận' })
    );
    await page.getByRole('tab', { name: 'Khách vãng lai' }).click();
    await auditRoute(
      page,
      '/pk-alpha/counter/intake (walk-in tab)',
      page.locator('#intake-panel-walkin')
    );
    routes.push('/pk-alpha/counter/intake');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/counter/qr?pointId=rp-main`);
    await auditRoute(page, '/pk-alpha/counter/qr', page.getByTestId('qr-stand-display'), {
      fonts: true,
    });
    routes.push('/pk-alpha/counter/qr');

    await loginWithCode(page, 'code-tenant-admin', `/${TENANT_SLUG}/tenant`);
    await auditRoute(
      page,
      '/pk-alpha/tenant',
      page.getByRole('heading', { name: 'Tổng quan cơ sở' })
    );
    routes.push('/pk-alpha/tenant');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/tenant/services`);
    await auditRoute(
      page,
      '/pk-alpha/tenant/services',
      page.getByRole('heading', { name: 'Danh mục dịch vụ' })
    );
    routes.push('/pk-alpha/tenant/services');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/tenant/staff`);
    await auditRoute(
      page,
      '/pk-alpha/tenant/staff',
      page.getByRole('heading', { name: 'Nhân sự' })
    );
    routes.push('/pk-alpha/tenant/staff');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/tenant/schedule`);
    await auditRoute(
      page,
      '/pk-alpha/tenant/schedule',
      page.getByRole('heading', { name: 'Lịch ca làm việc' })
    );
    routes.push('/pk-alpha/tenant/schedule');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/tenant/reception-points`);
    await auditRoute(
      page,
      '/pk-alpha/tenant/reception-points',
      page.getByRole('heading', { name: 'Điểm tiếp đón' })
    );
    routes.push('/pk-alpha/tenant/reception-points');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/tenant/sso`);
    await auditRoute(
      page,
      '/pk-alpha/tenant/sso',
      page.getByRole('heading', { name: 'Đăng nhập doanh nghiệp' })
    );
    routes.push('/pk-alpha/tenant/sso');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/tenant/analytics`);
    await auditRoute(
      page,
      '/pk-alpha/tenant/analytics',
      page.getByRole('heading', { name: 'Phân tích và báo cáo' })
    );
    routes.push('/pk-alpha/tenant/analytics');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/tenant/feedback`);
    await auditRoute(page, '/pk-alpha/tenant/feedback', page.getByTestId('feedback-summary-strip'));
    routes.push('/pk-alpha/tenant/feedback');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/tenant/notifications`);
    await auditRoute(
      page,
      '/pk-alpha/tenant/notifications',
      page.getByRole('heading', { name: 'Thông báo', exact: true })
    );
    routes.push('/pk-alpha/tenant/notifications');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/tenant/widget`);
    await auditRoute(
      page,
      '/pk-alpha/tenant/widget',
      page.getByRole('heading', { name: 'Tích hợp Widget đặt lịch' })
    );
    routes.push('/pk-alpha/tenant/widget');

    console.log(
      `[audit:sweep] Lobby+Check-in+Counter+TenantAdmin routes=${routes.length} ${routes.join(',')}`
    );
  });

  test('mobile 375x812 End-user and QR Check-in routes have >=44px targets (>=48px primary) and zero horizontal overflow', async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
    let totalChecked = 0;
    let totalPrimary = 0;
    let maxScrollWidth = 0;
    let viewportWidth = MOBILE_VIEWPORT.width;
    let smallestWidth = Number.POSITIVE_INFINITY;
    let smallestHeight = Number.POSITIVE_INFINITY;
    let primarySmallestWidth = Number.POSITIVE_INFINITY;
    let primarySmallestHeight = Number.POSITIVE_INFINITY;
    const routes: string[] = [];

    async function recordMobile(label: string): Promise<void> {
      const result = await auditMobilePage(page, label);
      totalChecked += result.checkedCount;
      totalPrimary += result.primaryCheckedCount;
      maxScrollWidth = Math.max(maxScrollWidth, result.documentScrollWidth);
      viewportWidth = result.documentClientWidth;
      if (result.checkedCount > 0) {
        smallestWidth = Math.min(smallestWidth, result.smallestWidth);
        smallestHeight = Math.min(smallestHeight, result.smallestHeight);
      }
      if (result.primaryCheckedCount > 0) {
        primarySmallestWidth = Math.min(primarySmallestWidth, result.primarySmallestWidth);
        primarySmallestHeight = Math.min(primarySmallestHeight, result.primarySmallestHeight);
      }
      routes.push(
        `${label}(controls=${result.checkedCount},primary=${result.primaryCheckedCount})`
      );
    }

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}`);
    await expect(page.getByRole('link', { name: 'Đặt lịch hẹn cho Khám tổng quát' })).toBeVisible({
      timeout: 15_000,
    });
    await recordMobile('/pk-alpha');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/account`);
    await expect(page.getByLabel('Email nhận mã')).toBeVisible({ timeout: 15_000 });
    await recordMobile('/pk-alpha/account');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/book?serviceId=svc-1`);
    const firstEnabledMobileDate = await findFirstEnabledBookingDate(page);
    await recordMobile('/pk-alpha/book (step 1)');
    await firstEnabledMobileDate.click();
    const mobileSlotButton = page.getByRole('button', { name: /09:00 - 09:30/ });
    await expect(mobileSlotButton).toBeVisible({
      timeout: 15_000,
    });
    await recordMobile('/pk-alpha/book (step 2)');

    await mobileSlotButton.click();
    const mobileOtpDialog = page.getByRole('dialog');
    await expect(mobileOtpDialog).toBeVisible({ timeout: 15_000 });
    await completeEmailOtp(mobileOtpDialog, CUSTOMER_EMAIL, '123456');
    await expect(page.getByLabel('Email xác nhận')).toBeVisible({ timeout: 15_000 });
    await recordMobile('/pk-alpha/book (step 3)');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/account`);
    await expect(page.getByRole('button', { name: 'Xóa thiết bị này' })).toBeVisible({
      timeout: 15_000,
    });
    await recordMobile('/pk-alpha/account (authenticated)');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/appointments/lookup`);
    await expect(page.getByRole('heading', { name: 'Tra cứu lịch hẹn' })).toBeVisible();
    await recordMobile('/pk-alpha/appointments/lookup');
    await page.getByLabel('Mã lịch hẹn').fill(APPOINTMENT_CODE);
    await page.getByLabel('Số điện thoại').fill(CUSTOMER_PHONE);
    await page.getByRole('button', { name: 'Tra cứu lịch hẹn' }).click();
    await page.waitForURL(`**/${TENANT_SLUG}/appointments/${APPOINTMENT_CODE}`);
    await expect(page.getByRole('heading', { name: 'Lịch hẹn của bạn' })).toBeVisible({
      timeout: 15_000,
    });
    await recordMobile('/pk-alpha/appointments/[appointmentCode]');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/feedback/${FEEDBACK_TOKEN}`);
    await expect(page.getByRole('radiogroup', { name: 'Mức độ hài lòng' })).toBeVisible({
      timeout: 15_000,
    });
    await recordMobile('/pk-alpha/feedback/[token]');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/check-in`);
    await expect(page.locator('[data-checkin-recovery="missing_token"]')).toBeVisible({
      timeout: 15_000,
    });
    await recordMobile('/pk-alpha/check-in (missing token)');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/check-in?token=qr-expired`);
    await expect(page.locator('[data-checkin-recovery="expired_qr"]')).toBeVisible({
      timeout: 15_000,
    });
    await recordMobile('/pk-alpha/check-in (expired QR)');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/check-in?token=qr-main`);
    await expect(page.getByRole('heading', { name: 'Quầy tiếp đón chính' })).toBeVisible({
      timeout: 15_000,
    });
    await recordMobile('/pk-alpha/check-in (appointment tab)');
    await page.getByRole('tab', { name: 'Lấy số vãng lai' }).click();
    await expect(page.getByRole('radiogroup', { name: 'Chọn dịch vụ' })).toBeVisible();
    await recordMobile('/pk-alpha/check-in (walk-in tab)');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/tickets/W001`);
    await expect(page.locator('[data-perforated-ticket="true"]')).toBeVisible({
      timeout: 15_000,
    });
    await recordMobile('/pk-alpha/tickets/[code]');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/tickets/recover`);
    await expect(page.getByRole('heading', { name: 'Phiếu của bạn' })).toBeVisible();
    await recordMobile('/pk-alpha/tickets/recover');
    await page.getByLabel('Số điện thoại (10 chữ số)').fill(CUSTOMER_PHONE);
    await page.getByRole('button', { name: 'Tìm phiếu đang hoạt động' }).click();
    await expect(page.locator('[data-recovered-ticket-list="true"]')).toBeVisible({
      timeout: 15_000,
    });
    await recordMobile('/pk-alpha/tickets/recover (recovered list)');

    console.log(
      `[audit:mobile] routes=${routes.length} checked=${totalChecked} primary=${totalPrimary} smallest=${smallestWidth}x${smallestHeight} primarySmallest=${primarySmallestWidth}x${primarySmallestHeight} maxDocumentScrollWidth=${maxScrollWidth} viewportWidth=${viewportWidth} ${routes.join('; ')}`
    );
  });

  test('reduced motion suppresses Lobby Display, Queue Ticket, and Counter Staff pulse and transforms while preserving callout contrast', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP_VIEWPORT);
    await page.emulateMedia({ reducedMotion: 'reduce' });

    // Lobby Display CALLING highlight after SSE call event.
    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/display`);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Thông báo bật âm thanh' })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('button', { name: 'Ẩn thông báo' }).click();
    await servers.sse.waitForLobbyClient();
    const updatedDisplay: MockLobbyDisplayRecord = {
      ...servers.state.lobbyDisplay,
      callingTickets: [
        {
          ticketCode: 'A109',
          serviceName: 'Khám tổng quát',
          counterLabel: 'Quầy 04',
          status: 'CALLING',
          recallCount: 0,
          calledAt: `${getTodayIsoUtc()}T09:20:00Z`,
          servedAt: null,
        },
        ...servers.state.lobbyDisplay.callingTickets,
      ],
    };
    servers.state.lobbyDisplay = updatedDisplay;
    servers.sse.emitLobbyEvent('TICKET_CALLED', updatedDisplay);
    const callingCard = page.locator('[data-lobby-card="calling"][data-ticket-code="A109"]');
    await expect(callingCard).toBeVisible();
    await expect(callingCard).toHaveAttribute('data-highlight', 'called');
    await expect(callingCard.locator('[data-callout-tag="called"]')).toContainText('Mới gọi');
    await expect(callingCard).toHaveCSS('border-top-color', 'rgb(245, 158, 11)');

    const lobbyMotion = await collectMotionAudit(page, '[data-lobby-board="true"]');
    expect(
      lobbyMotion.animatedElements,
      `Lobby reduced motion animations:\n${JSON.stringify(lobbyMotion.animatedElements, null, 2)}`
    ).toEqual([]);
    expect(
      lobbyMotion.transitionedElements,
      `Lobby reduced motion transitions:\n${JSON.stringify(lobbyMotion.transitionedElements, null, 2)}`
    ).toEqual([]);

    const lobbyStyles = await callingCard.evaluate((element) => {
      const style = getComputedStyle(element);
      const badge = element.querySelector('[data-callout-tag="called"]');
      const badgeStyle = badge ? getComputedStyle(badge) : null;
      const cardRect = element.getBoundingClientRect();
      const board = document.querySelector('[data-lobby-board="true"]');
      const panel = board ? getComputedStyle(board).backgroundColor : '';
      return {
        animationName: style.animationName,
        animationDuration: style.animationDuration,
        animationIterationCount: style.animationIterationCount,
        transitionDuration: style.transitionDuration,
        transform: style.transform,
        borderColor: style.borderTopColor,
        borderWidth: style.borderTopWidth,
        cardBackground: style.backgroundColor,
        parentBackground: panel,
        cardRectWidth: cardRect.width,
        badgeBackground: badgeStyle?.backgroundColor ?? '',
        badgeColor: badgeStyle?.color ?? '',
      };
    });
    expect(lobbyStyles.animationName === 'none' || lobbyStyles.animationDuration === '0.01ms').toBe(
      true
    );
    expect(
      lobbyStyles.animationIterationCount === '1' || lobbyStyles.animationName === 'none'
    ).toBe(true);
    expect(
      lobbyStyles.transform === 'none' || lobbyStyles.transform === 'matrix(1, 0, 0, 1, 0, 0)'
    ).toBe(true);
    expect(lobbyStyles.borderWidth).toBe('3px');
    expect(lobbyStyles.borderColor).toBe('rgb(245, 158, 11)');
    const lobbyBorderContrast = computeStaticContrast(
      lobbyStyles.borderColor,
      lobbyStyles.parentBackground
    );
    expect(lobbyBorderContrast.ratio).toBeGreaterThanOrEqual(3);
    const lobbyBadgeContrast = computeStaticContrast(
      lobbyStyles.badgeColor,
      lobbyStyles.badgeBackground
    );
    expect(lobbyBadgeContrast.ratio).toBeGreaterThanOrEqual(4.5);

    // Digital Queue Ticket CALLING banner.
    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/tickets/A102`);
    const ticketBanner = page.locator('[data-ticket-status-banner="CALLING"]');
    await expect(ticketBanner).toBeVisible({ timeout: 15_000 });
    await expect(ticketBanner).toHaveAttribute('role', 'status');
    await expect(page.locator('[data-live-announcer="polite"]')).toHaveAttribute(
      'aria-live',
      'polite'
    );
    const ticketMotion = await collectMotionAudit(page, 'main');
    expect(
      ticketMotion.animatedElements,
      `Ticket reduced motion animations:\n${JSON.stringify(ticketMotion.animatedElements, null, 2)}`
    ).toEqual([]);
    expect(
      ticketMotion.transitionedElements,
      `Ticket reduced motion transitions:\n${JSON.stringify(ticketMotion.transitionedElements, null, 2)}`
    ).toEqual([]);
    const ticketStyles = await ticketBanner.evaluate((element) => {
      const style = getComputedStyle(element);
      const badge = element.querySelector('[data-status]');
      const badgeStyle = badge ? getComputedStyle(badge) : null;
      return {
        animationName: style.animationName,
        animationDuration: style.animationDuration,
        animationIterationCount: style.animationIterationCount,
        transform: style.transform,
        borderColor: style.borderTopColor,
        borderWidth: style.borderTopWidth,
        backgroundColor: style.backgroundColor,
        badgeBackground: badgeStyle?.backgroundColor ?? '',
        badgeColor: badgeStyle?.color ?? '',
      };
    });
    expect(
      ticketStyles.animationName === 'none' || ticketStyles.animationDuration === '0.01ms'
    ).toBe(true);
    expect(
      ticketStyles.animationIterationCount === '1' || ticketStyles.animationName === 'none'
    ).toBe(true);
    expect(
      ticketStyles.transform === 'none' || ticketStyles.transform === 'matrix(1, 0, 0, 1, 0, 0)'
    ).toBe(true);
    expect(ticketStyles.borderColor).toBe('rgb(245, 158, 11)');
    expect(ticketStyles.badgeBackground).toBe('rgb(254, 243, 199)');
    expect(ticketStyles.badgeColor).toBe('rgb(146, 64, 14)');
    const ticketBadgeContrast = computeStaticContrast(
      ticketStyles.badgeColor,
      ticketStyles.badgeBackground
    );
    expect(ticketBadgeContrast.ratio).toBeGreaterThanOrEqual(4.5);

    // Counter Staff transitions and refresh spinner suppression.
    await loginWithCode(page, 'code-counter-staff', `/${TENANT_SLUG}/counter`);
    await expect(page.getByTestId('counter-console')).toBeVisible({ timeout: 15_000 });
    await page.getByLabel('Dịch vụ đang phụ trách').selectOption('svc-1');
    await expect(page.getByTestId('calling-card-tkt-c1')).toBeVisible();

    const counterShellStyles = await page.locator('aside[data-collapsed]').evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        transitionProperty: style.transitionProperty,
        transitionDuration: style.transitionDuration,
        transform: style.transform,
      };
    });
    expect(
      counterShellStyles.transitionProperty === 'none' ||
        counterShellStyles.transitionDuration === '0.01ms'
    ).toBe(true);

    await page.route('**/api/counter/snapshot*', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 400));
      await route.continue();
    });
    await page.getByRole('button', { name: 'Làm mới' }).click();
    const spinner = page.locator('[data-testid="active-desk-strip"] svg.animate-spin').first();
    await expect(spinner).toBeVisible({ timeout: 5_000 });
    const spinnerStyles = await spinner.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        animationName: style.animationName,
        animationDuration: style.animationDuration,
        animationIterationCount: style.animationIterationCount,
        transform: style.transform,
      };
    });
    expect(
      spinnerStyles.animationName === 'none' || spinnerStyles.animationDuration === '0.01ms'
    ).toBe(true);
    expect(
      spinnerStyles.animationIterationCount === '1' || spinnerStyles.animationName === 'none'
    ).toBe(true);
    expect(
      spinnerStyles.transform === 'none' || spinnerStyles.transform === 'matrix(1, 0, 0, 1, 0, 0)'
    ).toBe(true);

    const counterMotion = await collectMotionAudit(page, 'body');
    expect(
      counterMotion.animatedElements,
      `Counter reduced motion animations:\n${JSON.stringify(counterMotion.animatedElements, null, 2)}`
    ).toEqual([]);
    expect(
      counterMotion.transitionedElements,
      `Counter reduced motion transitions:\n${JSON.stringify(counterMotion.transitionedElements, null, 2)}`
    ).toEqual([]);
    expect(
      counterMotion.activeAnimations.filter(
        (animation) =>
          animation.iterations === Infinity || animation.iterations === Number.POSITIVE_INFINITY
      )
    ).toEqual([]);

    console.log(
      `[audit:reduced-motion] lobbyBorderContrast=${lobbyBorderContrast.ratio} lobbyBadgeContrast=${lobbyBadgeContrast.ratio} ticketBadgeContrast=${ticketBadgeContrast.ratio} counterAnimated=${counterMotion.animatedElements.length} counterTransitions=${counterMotion.transitionedElements.length}`
    );
  });

  test('rendered-DOM copy scanner and semantic alert/alertdialog landmarks stay clean across happy and error recovery states', async ({
    page,
    context,
  }) => {
    await page.setViewportSize(DESKTOP_VIEWPORT);
    const glossaryTerms = getGlossaryAvoidTerms();
    expect(glossaryTerms.length).toBeGreaterThan(40);
    const states: string[] = [];

    async function scanCurrentDom(label: string, targetPage: Page = page): Promise<void> {
      const renderedText = await collectRenderedCopyText(targetPage);
      const copyScan = scanRenderedCopy(renderedText);
      expect(
        copyScan.internalCodes,
        `${label} raw internal error codes:\n${JSON.stringify(copyScan.internalCodes, null, 2)}`
      ).toEqual([]);
      expect(
        copyScan.avoidTerms,
        `${label} banned glossary terms:\n${JSON.stringify(copyScan.avoidTerms, null, 2)}`
      ).toEqual([]);
      states.push(label);
    }

    // Entry error states.
    await page.goto(`${servers.baseUrl}/login`);
    await page.getByLabel('Mã cơ sở').fill('PK_Alpha');
    await page.getByRole('button', { name: 'Tiếp tục' }).click();
    await expect(page.locator('main [role="alert"]').first()).toBeVisible();
    await scanCurrentDom('/login (validation alert)');

    await page.getByLabel('Mã cơ sở').fill('pk-unknown');
    await page.getByRole('button', { name: 'Tiếp tục' }).click();
    await expect(page.locator('main [role="alert"]').first()).toContainText('Không tìm thấy cơ sở');
    await scanCurrentDom('/login (AUTH_003 recovery alert)');

    await page.goto(`${servers.baseUrl}/admin/login?error=outage`);
    await expect(page.locator('main [role="alert"]').first()).toBeVisible();
    await scanCurrentDom('/admin/login (outage alert)');

    await page.goto(`${servers.baseUrl}/register`);
    await page.getByRole('button', { name: 'Gửi hồ sơ đăng ký' }).click();
    await expect(page.locator('main [role="alert"]').first()).toBeVisible();
    await scanCurrentDom('/register (validation alerts)');
    await page.locator('#reg-tenant-name').fill('Phòng khám Đa khoa Sài Gòn');
    await page.locator('#reg-tenant-code').fill('pk-sai-gon');
    await page.locator('#reg-admin-email').fill('admin@saigonclinic.vn');
    await page.locator('#reg-admin-name').fill('Trần Thị Mai');
    await page.locator('#reg-phone').fill('0912345678');
    await page.getByRole('button', { name: 'Gửi hồ sơ đăng ký' }).click();
    await expect(page.locator('[data-registration-confirmation="true"]')).toBeVisible({
      timeout: 15_000,
    });
    await scanCurrentDom('/register (pending approval confirmation)');

    // Widget timeout recovery state in an isolated page with a deterministic clock.
    const widgetPage = await context.newPage();
    await widgetPage.clock.install();
    await widgetPage.goto(`${servers.baseUrl}/${TENANT_SLUG}/widget`);
    await widgetPage.clock.runFor(8_200);
    await widgetPage.clock.resume();
    await expect(
      widgetPage.getByRole('heading', { name: 'Không thể kết nối phiên tài khoản', exact: true })
    ).toBeVisible({ timeout: 15_000 });
    await expect(widgetPage.locator('main [role="alert"]').first()).toBeVisible();
    await scanCurrentDom('/pk-alpha/widget (timeout recovery)', widgetPage);
    await widgetPage.close();

    // End-user confirmation and feedback error recovery states.
    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/appointments/lookup`);
    await page.getByLabel('Mã lịch hẹn').fill('APT-20261220-9999');
    await page.getByLabel('Số điện thoại').fill(CUSTOMER_PHONE);
    await page.getByRole('button', { name: 'Tra cứu lịch hẹn' }).click();
    await expect(page.locator('main [role="alert"]').first()).toBeVisible();
    await scanCurrentDom('/pk-alpha/appointments/lookup (not found alert)');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/feedback/${FEEDBACK_TOKEN}`);
    await expect(page.getByRole('radiogroup', { name: 'Mức độ hài lòng' })).toBeVisible();
    await page.getByRole('button', { name: 'Gửi đánh giá' }).click();
    await expect(page.locator('main [role="alert"]').first()).toContainText(
      'Vui lòng chọn số sao hài lòng'
    );
    await scanCurrentDom('/pk-alpha/feedback (validation alert)');
    await page.getByRole('radio', { name: /5 sao/ }).click();
    await page.getByRole('button', { name: 'Gửi đánh giá' }).click();
    await expect(page.getByText('Cảm ơn bạn đã đánh giá')).toBeVisible({ timeout: 15_000 });
    await scanCurrentDom('/pk-alpha/feedback (submitted confirmation)');

    for (const failure of [
      { token: 'fb-expired', expected: 'Liên kết đánh giá đã hết hạn' },
      { token: 'fb-submitted', expected: 'Bạn đã gửi đánh giá cho lượt phục vụ này' },
      { token: 'fb-incomplete', expected: 'Lượt phục vụ chưa hoàn tất' },
    ]) {
      await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/feedback/${failure.token}`);
      await expect(page.locator('main [role="alert"]').first()).toContainText(failure.expected);
      await scanCurrentDom(`/pk-alpha/feedback/${failure.token} (error card)`);
    }

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/tickets/NOPE`);
    await expect(page.getByRole('heading', { name: 'Không tìm thấy phiếu thứ tự' })).toBeVisible();
    await scanCurrentDom('/pk-alpha/tickets/[code] (not found)');

    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/tickets/recover`);
    await page.getByLabel('Số điện thoại (10 chữ số)').fill('09012');
    await page.getByRole('button', { name: 'Tìm phiếu đang hoạt động' }).click();
    await expect(page.locator('main [role="alert"]').first()).toContainText('đúng 10 chữ số');
    await scanCurrentDom('/pk-alpha/tickets/recover (validation alert)');
    await page.getByLabel('Số điện thoại (10 chữ số)').fill('0999999999');
    await page.getByRole('button', { name: 'Tìm phiếu đang hoạt động' }).click();
    await expect(page.locator('[data-recover-empty="true"]')).toBeVisible({ timeout: 15_000 });
    await scanCurrentDom('/pk-alpha/tickets/recover (empty result)');

    // QR Check-in duplicate recovery.
    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/check-in?token=qr-main`);
    await expect(page.getByRole('heading', { name: 'Quầy tiếp đón chính' })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole('tab', { name: 'Lấy số vãng lai' }).click();
    await page.getByRole('radio', { name: /Khám tổng quát/ }).click();
    await page.getByLabel(/Số điện thoại/).fill(DUPLICATE_PHONE);
    await page.getByRole('button', { name: 'Lấy số vãng lai' }).click();
    await expect(page.locator('[data-walkin-recovery="duplicate"]')).toBeVisible({
      timeout: 15_000,
    });
    await scanCurrentDom('/pk-alpha/check-in (TICKET_015 duplicate recovery)');

    // Counter Staff conflict recovery.
    await loginWithCode(page, 'code-counter-staff', `/${TENANT_SLUG}/counter`);
    await expect(page.getByTestId('counter-console')).toBeVisible({ timeout: 15_000 });
    counterState.conflictTicketIds.add('tkt-c1');
    counterState.onConflictRefetchState.set('tkt-c1', 'SERVING');
    await page.getByLabel('Dịch vụ đang phụ trách').selectOption('svc-1');
    await page
      .getByTestId('calling-card-tkt-c1')
      .getByRole('button', { name: 'Tiếp nhận phục vụ' })
      .click();
    await expect(page.getByTestId('conflict-banner')).toContainText('C001');
    await scanCurrentDom('/pk-alpha/counter (QUEUE_012 conflict banner)');

    // Tenant Administrator alertdialog + backend error recovery.
    await loginWithCode(page, 'code-tenant-admin', `/${TENANT_SLUG}/tenant`);
    await page.goto(`${servers.baseUrl}/${TENANT_SLUG}/tenant/schedule`);
    await expect(page.getByRole('heading', { name: 'Lịch ca làm việc' })).toBeVisible();
    await page.getByRole('button', { name: 'Hủy ca 08:00' }).click();
    const alertDialog = page.getByRole('alertdialog');
    await expect(alertDialog).toBeVisible();
    await expect(alertDialog.getByRole('alert')).toBeVisible();
    await scanCurrentDom('/pk-alpha/tenant/schedule (alertdialog + alert)');
    await alertDialog.getByRole('button', { name: 'Hủy', exact: true }).click();

    // Platform governance partial quota elevation warning alert.
    await loginWithCode(page, 'code-superadmin', '/admin');
    platformState.failQuotaPutRemaining.set('t-pending', 5);
    await page.goto(`${servers.baseUrl}/admin/tenants`);
    await page
      .locator('tr', { hasText: 'Cơ sở Chờ Duyệt' })
      .getByRole('button', { name: 'Phê duyệt' })
      .click();
    await expect(page.locator('[data-quota-elevation-warning="true"]')).toBeVisible({
      timeout: 15_000,
    });
    await scanCurrentDom('/admin/tenants (quota elevation warning alert)');

    console.log(
      `[audit:copy] states=${states.length} glossaryAvoidTerms=${glossaryTerms.length} terms=${glossaryTerms
        .map((term) => term.term)
        .join('|')}`
    );
  });
});
