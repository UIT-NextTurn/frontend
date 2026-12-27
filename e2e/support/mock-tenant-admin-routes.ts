import type { MockRouteHandler } from './mock-backend-types';

export interface MockTenantService {
  id: string;
  serviceCode: string;
  serviceName: string;
  standardDuration: number;
  price: number;
  status: 'ACTIVE' | 'INACTIVE';
  createdAt: string;
  updatedAt: string;
}

export interface MockTenantStaff {
  id: string;
  staffCode: string;
  keycloakUserId: string | null;
  fullName: string;
  email: string;
  phoneNumber: string;
  role: 'ADMIN' | 'COUNTER' | 'SPECIALIST';
  status: 'ACTIVE' | 'INACTIVE';
  assignedServices: MockTenantService[];
  createdAt: string;
  updatedAt: string;
}

export interface MockTenantShift {
  id: string;
  staffId: string;
  staffCode: string;
  staffFullName: string;
  serviceId: string;
  serviceName: string;
  workDate: string;
  shiftStart: string;
  shiftEnd: string;
  status: 'SCHEDULED' | 'COMPLETED' | 'CANCELLED';
  createdAt: string;
}

export interface MockTenantSlot {
  id: string;
  serviceId: string;
  serviceName: string;
  workDate: string;
  slotStart: string;
  slotEnd: string;
  capacityPerSlot: number;
  bookedCount: number;
  availableCount: number;
  status: 'AVAILABLE' | 'HOLDING' | 'BOOKED';
}

export interface MockNotificationTemplate {
  id: string | null;
  templateCode: string;
  templateName: string;
  channel: 'EMAIL' | 'PUSH' | 'SMS';
  subjectTemplate: string | null;
  bodyTemplate: string;
  isActive: boolean;
  customized: boolean;
  updatedAt: string | null;
}

export interface MockNotificationLog {
  id: string;
  appointmentId: string | null;
  appointmentCode: string | null;
  ticketId: string | null;
  ticketCode: string | null;
  recipientContact: string;
  channel: 'EMAIL' | 'PUSH' | 'SMS';
  templateCode: string;
  messagePayload: string | null;
  status: 'SUCCESS' | 'FAILED';
  errorMessage: string | null;
  sentAt: string;
}

export interface MockTenantReceptionPoint {
  id: string;
  pointCode: string;
  pointName: string;
  locationLabel: string | null;
  serviceId: string | null;
  serviceCode: string | null;
  serviceName: string | null;
  qrMode: 'DYNAMIC' | 'STATIC';
  rotationSeconds: number | null;
  status: 'ACTIVE' | 'INACTIVE';
  createdAt: string;
  updatedAt: string;
}

export interface MockTenantIdpConfig {
  providerId: string;
  displayName: string;
  clientId: string;
  emailDomains: string[];
  enabled: boolean;
}

export interface MockTenantFeedbackSummary {
  totalFeedbacks: number;
  averageRating: number;
  csatPercentage: number;
  negativeCount: number;
  ratingDistribution: Record<string, number>;
}

export interface MockTenantFeedbackItem {
  id: string;
  ticketId: string | null;
  ticketCode: string | null;
  customerName: string | null;
  customerPhone: string | null;
  serviceId: string | null;
  serviceName: string | null;
  providerId: string | null;
  providerName: string | null;
  ratingScore: number;
  criteriaRatings: Record<string, unknown>;
  comment: string | null;
  negativeFlag: boolean;
  createdAt: string | null;
}

export interface TenantAdminMockState {
  overview: Record<string, unknown>;
  services: MockTenantService[];
  staff: MockTenantStaff[];
  shifts: MockTenantShift[];
  slots: MockTenantSlot[];
  shiftCancelSys005Ids: Set<string>;
  templates: MockNotificationTemplate[];
  notificationLogs: MockNotificationLog[];
  staffLeaderboard: Array<Record<string, unknown>>;
  receptionPoints: MockTenantReceptionPoint[];
  receptionPointSeq: number;
  receptionPointQrTokens: Map<string, string>;
  receptionPointQrRotateCount: Map<string, number>;
  idpMockEnabled: boolean;
  idpConfig: MockTenantIdpConfig | null;
  feedbackSummary: MockTenantFeedbackSummary | null;
  feedbackRows: MockTenantFeedbackItem[] | null;
  templateUpdateCalls: Array<{ templateCode: string; body: Record<string, unknown> }>;
  reminderRunCalls: number;
  reminderRunSummary: { reminders24hSent: number; reminders1hSent: number; failedCount: number };
  serviceListQueries: string[];
  staffListQueries: string[];
  staffDeleteQueries: string[];
  exportCalls: Array<{ format: string; query: string }>;
  serviceSeq: number;
  staffSeq: number;
  streamTokenCalls: number;
  streamSessionCalls: number;
}

function createDefaultOverview(): Record<string, unknown> {
  return {
    workDate: new Date().toISOString().slice(0, 10),
    generatedAt: '2026-12-20T09:00:00Z',
    totalTickets: 12,
    appointmentTickets: 5,
    walkInTickets: 7,
    completedTickets: 6,
    waitingTickets: 4,
    servingTickets: 2,
    noShowTickets: 0,
    totalAppointments: 8,
    cancelledAppointments: 1,
    noShowRate: 0,
    cancellationRate: 12.5,
    noShowSeverity: 'GREEN',
    avgServeMinutes: 14,
    avgCsatRating: 4.8,
    totalFeedbacksToday: 5,
  };
}

function createDefaultTemplates(): MockNotificationTemplate[] {
  return [
    {
      id: null,
      templateCode: 'APT_CONFIRMATION',
      templateName: 'Xác nhận lịch hẹn',
      channel: 'EMAIL',
      subjectTemplate: 'Xác nhận lịch hẹn {{service_name}} tại {{tenant_name}}',
      bodyTemplate: 'Xin chào {{customer_name}}, lịch hẹn {{appointment_code}} đã xác nhận.',
      isActive: true,
      customized: false,
      updatedAt: null,
    },
    {
      id: 'tpl-rem-24h',
      templateCode: 'APT_REMINDER_24H',
      templateName: 'Nhắc lịch hẹn trước 24 giờ',
      channel: 'EMAIL',
      subjectTemplate: 'Nhắc lịch hẹn {{service_name}}',
      bodyTemplate: 'Xin chào {{customer_name}}, bạn có lịch hẹn {{appointment_code}}.',
      isActive: true,
      customized: false,
      updatedAt: null,
    },
    {
      id: null,
      templateCode: 'TICKET_CALLED_ALERT',
      templateName: 'Thông báo gọi số',
      channel: 'PUSH',
      subjectTemplate: null,
      bodyTemplate: 'Mời {{customer_name}} phiếu {{ticket_code}} đến {{counter_label}}.',
      isActive: true,
      customized: false,
      updatedAt: null,
    },
  ];
}

export function createTenantAdminMockState(): TenantAdminMockState {
  return {
    overview: createDefaultOverview(),
    services: [],
    staff: [],
    shifts: [],
    slots: [],
    shiftCancelSys005Ids: new Set(),
    templates: createDefaultTemplates(),
    notificationLogs: [],
    staffLeaderboard: [],
    receptionPoints: [],
    receptionPointSeq: 10,
    receptionPointQrTokens: new Map(),
    receptionPointQrRotateCount: new Map(),
    idpMockEnabled: false,
    idpConfig: null,
    feedbackSummary: null,
    feedbackRows: null,
    templateUpdateCalls: [],
    reminderRunCalls: 0,
    reminderRunSummary: { reminders24hSent: 4, reminders1hSent: 2, failedCount: 0 },
    serviceListQueries: [],
    staffListQueries: [],
    staffDeleteQueries: [],
    exportCalls: [],
    serviceSeq: 10,
    staffSeq: 10,
    streamTokenCalls: 0,
    streamSessionCalls: 0,
  };
}

export function resetTenantAdminMockState(state: TenantAdminMockState): void {
  state.overview = createDefaultOverview();
  state.services = [];
  state.staff = [];
  state.shifts = [];
  state.slots = [];
  state.shiftCancelSys005Ids.clear();
  state.templates = createDefaultTemplates();
  state.notificationLogs = [];
  state.staffLeaderboard = [];
  state.receptionPoints = [];
  state.receptionPointSeq = 10;
  state.receptionPointQrTokens.clear();
  state.receptionPointQrRotateCount.clear();
  state.idpMockEnabled = false;
  state.idpConfig = null;
  state.feedbackSummary = null;
  state.feedbackRows = null;
  state.templateUpdateCalls = [];
  state.reminderRunCalls = 0;
  state.reminderRunSummary = { reminders24hSent: 4, reminders1hSent: 2, failedCount: 0 };
  state.serviceListQueries = [];
  state.staffListQueries = [];
  state.staffDeleteQueries = [];
  state.exportCalls = [];
  state.serviceSeq = 10;
  state.staffSeq = 10;
  state.streamTokenCalls = 0;
  state.streamSessionCalls = 0;
}

function buildPageEnvelope<T>(items: T[], page: number, size: number) {
  const start = page * size;
  const paged = items.slice(start, start + size);
  const totalPages = Math.max(1, Math.ceil(items.length / size));
  return {
    success: true,
    data: {
      content: paged,
      number: page,
      size,
      totalElements: items.length,
      totalPages,
    },
  };
}

/**
 * Tenant Administrator portal mock routes covering live SSE overview, CRUD
 * with sort tracking, Shift Schedule, Analytics/export sanitization, and
 * Notifications.
 */
export function createMockTenantAdminRoutes(tenantState: TenantAdminMockState): MockRouteHandler[] {
  return [
    async (ctx) => {
      const { request, response, requestUrl, pathName, state, sse, readJsonBody, writeJson } = ctx;

      // Dashboard overview & SSE bootstrap/stream
      if (request.method === 'GET' && pathName === '/api/v1/dashboard/overview') {
        writeJson(response, 200, { success: true, data: tenantState.overview });
        return true;
      }

      if (request.method === 'POST' && pathName === '/api/v1/dashboard/overview/stream-token') {
        tenantState.streamTokenCalls += 1;
        writeJson(response, 200, {
          success: true,
          data: { streamToken: `mock-stream-tok-${tenantState.streamTokenCalls}` },
        });
        return true;
      }

      if (request.method === 'POST' && pathName === '/api/v1/dashboard/overview/stream-session') {
        tenantState.streamSessionCalls += 1;
        const body = await readJsonBody(request);
        if (typeof body.streamToken !== 'string' || !body.streamToken.trim()) {
          writeJson(response, 400, {
            success: false,
            errorCode: 'SYS_002',
            message: 'Missing streamToken',
          });
          return true;
        }
        response.writeHead(204, {
          'Set-Cookie':
            'nt_stream_session=mock-dashboard-sse-session; Path=/; HttpOnly; SameSite=Lax',
          'Cache-Control': 'no-store',
        });
        response.end();
        return true;
      }

      if (request.method === 'GET' && pathName === '/api/v1/dashboard/overview/stream') {
        sse.handleTenantDashboardStream(response, state);
        return true;
      }

      // Analytics & Export
      if (
        request.method === 'GET' &&
        pathName === '/api/v1/dashboard/analytics/cancellations-noshows'
      ) {
        writeJson(response, 200, {
          success: true,
          data: {
            fromDate: requestUrl.searchParams.get('fromDate') ?? '2026-12-20',
            toDate: requestUrl.searchParams.get('toDate') ?? '2026-12-20',
            totalTickets: 12,
            completedTickets: 6,
            noShowTickets: 1,
            noShowRate: 8.3,
            totalAppointments: 8,
            cancelledAppointments: 1,
            cancellationRate: 12.5,
            appointmentTickets: 5,
            walkInTickets: 7,
            appointmentShareRate: 41.7,
            walkInShareRate: 58.3,
            hourlyBreakdown: [],
            serviceBreakdown: [],
          },
        });
        return true;
      }

      if (
        request.method === 'GET' &&
        pathName === '/api/v1/dashboard/analytics/service-performance'
      ) {
        writeJson(response, 200, {
          success: true,
          data: {
            fromDate: requestUrl.searchParams.get('fromDate') ?? '2026-12-20',
            toDate: requestUrl.searchParams.get('toDate') ?? '2026-12-20',
            totalCompletedServed: 18,
            overallAvgServeMinutes: 14,
            hourlyServeTrend: [],
            serviceVariances: [],
            staffLeaderboard: tenantState.staffLeaderboard,
            counterOvertimeAlerts: [],
          },
        });
        return true;
      }

      if (request.method === 'GET' && pathName === '/api/v1/dashboard/analytics/feedback-trends') {
        writeJson(response, 200, {
          success: true,
          data: {
            fromDate: requestUrl.searchParams.get('fromDate') ?? '2026-12-20',
            toDate: requestUrl.searchParams.get('toDate') ?? '2026-12-20',
            totalFeedbacks: 5,
            averageRating: 4.6,
            csatPercentage: 90,
            negativeCount: 0,
            ratingDistribution: { '5': 4, '4': 1, '3': 0, '2': 0, '1': 0 },
            weeklyTrends: [],
            monthlyTrends: [],
          },
        });
        return true;
      }

      if (request.method === 'GET' && pathName === '/api/v1/dashboard/export') {
        const format = (requestUrl.searchParams.get('format') ?? 'CSV').toUpperCase();
        tenantState.exportCalls.push({ format, query: requestUrl.search });
        if (format === 'XLSX') {
          response.writeHead(200, {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': 'attachment; filename="../../bao cao <evil>;.xlsx"',
          });
          response.end(Buffer.from('PK-MOCK-XLSX'));
          return true;
        }
        response.writeHead(200, {
          'Content-Type': 'text/csv; charset=UTF-8',
          'Content-Disposition': 'attachment; filename="../../bao cao <evil>;.csv"',
        });
        response.end('ticketCode,status\nA001,COMPLETED\n');
        return true;
      }

      // Services CRUD
      if (request.method === 'GET' && pathName === '/api/v1/services') {
        tenantState.serviceListQueries.push(requestUrl.search);
        const page = Number(requestUrl.searchParams.get('page') ?? '0');
        const size = Number(requestUrl.searchParams.get('size') ?? '20');
        const keyword = requestUrl.searchParams.get('keyword')?.trim().toLowerCase() ?? '';
        const status = requestUrl.searchParams.get('status')?.trim() ?? '';

        const filtered = tenantState.services.filter((svc) => {
          if (status && svc.status !== status) {
            return false;
          }
          if (
            keyword &&
            !svc.serviceName.toLowerCase().includes(keyword) &&
            !svc.serviceCode.toLowerCase().includes(keyword)
          ) {
            return false;
          }
          return true;
        });
        writeJson(response, 200, buildPageEnvelope(filtered, page, size));
        return true;
      }

      if (request.method === 'POST' && pathName === '/api/v1/services') {
        const body = await readJsonBody(request);
        tenantState.serviceSeq += 1;
        const now = new Date().toISOString();
        const created: MockTenantService = {
          id: `svc-${tenantState.serviceSeq}`,
          serviceCode: `SVC-${String(tenantState.serviceSeq).padStart(4, '0')}`,
          serviceName: typeof body.serviceName === 'string' ? body.serviceName : 'Dịch vụ mới',
          standardDuration: typeof body.standardDuration === 'number' ? body.standardDuration : 20,
          price: typeof body.price === 'number' ? body.price : 0,
          status: 'ACTIVE',
          createdAt: now,
          updatedAt: now,
        };
        tenantState.services.push(created);
        writeJson(response, 201, { success: true, data: created });
        return true;
      }

      const serviceIdMatch = /^\/api\/v1\/services\/([^/]+)$/.exec(pathName);
      if (serviceIdMatch) {
        const serviceId = decodeURIComponent(serviceIdMatch[1]);
        const target = tenantState.services.find((item) => item.id === serviceId);
        if (!target) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'SVC_002',
            message: 'Service not found',
          });
          return true;
        }

        if (request.method === 'GET') {
          writeJson(response, 200, { success: true, data: target });
          return true;
        }

        if (request.method === 'PUT') {
          const body = await readJsonBody(request);
          if (typeof body.serviceName === 'string') {
            target.serviceName = body.serviceName;
          }
          if (typeof body.standardDuration === 'number') {
            target.standardDuration = body.standardDuration;
          }
          if (typeof body.price === 'number') {
            target.price = body.price;
          }
          if (body.status === 'ACTIVE' || body.status === 'INACTIVE') {
            target.status = body.status;
          }
          target.updatedAt = new Date().toISOString();
          writeJson(response, 200, { success: true, data: target });
          return true;
        }

        if (request.method === 'DELETE') {
          target.status = 'INACTIVE';
          target.updatedAt = new Date().toISOString();
          writeJson(response, 200, { success: true, data: null });
          return true;
        }
      }

      // Staff CRUD
      if (request.method === 'GET' && pathName === '/api/v1/staff') {
        tenantState.staffListQueries.push(requestUrl.search);
        const page = Number(requestUrl.searchParams.get('page') ?? '0');
        const size = Number(requestUrl.searchParams.get('size') ?? '20');
        const keyword = requestUrl.searchParams.get('keyword')?.trim().toLowerCase() ?? '';
        const role = requestUrl.searchParams.get('role')?.trim() ?? '';
        const status = requestUrl.searchParams.get('status')?.trim() ?? '';

        const filtered = tenantState.staff.filter((member) => {
          if (role && member.role !== role) {
            return false;
          }
          if (status && member.status !== status) {
            return false;
          }
          if (
            keyword &&
            !member.fullName.toLowerCase().includes(keyword) &&
            !member.staffCode.toLowerCase().includes(keyword) &&
            !member.email.toLowerCase().includes(keyword)
          ) {
            return false;
          }
          return true;
        });
        writeJson(response, 200, buildPageEnvelope(filtered, page, size));
        return true;
      }

      if (request.method === 'POST' && pathName === '/api/v1/staff') {
        const body = await readJsonBody(request);
        tenantState.staffSeq += 1;
        const now = new Date().toISOString();
        const role =
          body.role === 'ADMIN' || body.role === 'COUNTER' || body.role === 'SPECIALIST'
            ? body.role
            : 'COUNTER';
        const created: MockTenantStaff = {
          id: `stf-${tenantState.staffSeq}`,
          staffCode: `STF-${String(tenantState.staffSeq).padStart(4, '0')}`,
          keycloakUserId: role === 'SPECIALIST' ? null : `kc-${tenantState.staffSeq}`,
          fullName: typeof body.fullName === 'string' ? body.fullName : 'Nhân sự mới',
          email: typeof body.email === 'string' ? body.email : 'new@pk-alpha.vn',
          phoneNumber: typeof body.phoneNumber === 'string' ? body.phoneNumber : '0901234567',
          role,
          status: 'ACTIVE',
          assignedServices: [],
          createdAt: now,
          updatedAt: now,
        };
        tenantState.staff.push(created);
        writeJson(response, 201, { success: true, data: created });
        return true;
      }

      const staffIdMatch = /^\/api\/v1\/staff\/([^/]+)$/.exec(pathName);
      if (staffIdMatch) {
        const staffId = decodeURIComponent(staffIdMatch[1]);
        const target = tenantState.staff.find((item) => item.id === staffId);
        if (!target) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'STF_003',
            message: 'Staff not found',
          });
          return true;
        }

        if (request.method === 'GET') {
          writeJson(response, 200, { success: true, data: target });
          return true;
        }

        if (request.method === 'PUT') {
          const body = await readJsonBody(request);
          if (typeof body.fullName === 'string') {
            target.fullName = body.fullName;
          }
          if (typeof body.phoneNumber === 'string') {
            target.phoneNumber = body.phoneNumber;
          }
          if (body.role === 'ADMIN' || body.role === 'COUNTER' || body.role === 'SPECIALIST') {
            target.role = body.role;
          }
          if (body.status === 'ACTIVE' || body.status === 'INACTIVE') {
            target.status = body.status;
          }
          target.updatedAt = new Date().toISOString();
          writeJson(response, 200, { success: true, data: target });
          return true;
        }

        if (request.method === 'DELETE') {
          tenantState.staffDeleteQueries.push(requestUrl.search);
          target.status = 'INACTIVE';
          target.updatedAt = new Date().toISOString();
          writeJson(response, 200, { success: true, data: null });
          return true;
        }
      }

      // Calendar shifts & slots
      if (request.method === 'GET' && pathName === '/api/v1/calendar/shifts') {
        writeJson(response, 200, { success: true, data: tenantState.shifts });
        return true;
      }

      if (request.method === 'POST' && pathName === '/api/v1/calendar/shifts') {
        const body = await readJsonBody(request);
        const staffId = typeof body.staffId === 'string' ? body.staffId : '';
        const serviceId = typeof body.serviceId === 'string' ? body.serviceId : '';
        const workDate = typeof body.workDate === 'string' ? body.workDate : '';
        const shiftStart = typeof body.shiftStart === 'string' ? body.shiftStart : '08:00:00';
        const shiftEnd = typeof body.shiftEnd === 'string' ? body.shiftEnd : '12:00:00';
        const hasConflict = tenantState.shifts.some(
          (item) =>
            item.staffId === staffId &&
            item.workDate === workDate &&
            item.status === 'SCHEDULED' &&
            item.shiftStart < shiftEnd &&
            item.shiftEnd > shiftStart
        );
        if (hasConflict) {
          writeJson(response, 409, {
            success: false,
            errorCode: 'CAL_010',
            message: 'Shift time window overlaps an existing shift.',
          });
          return true;
        }
        const staffRecord = tenantState.staff.find((item) => item.id === staffId);
        const serviceRecord = tenantState.services.find((item) => item.id === serviceId);
        const created = {
          id: `shift-created-${tenantState.shifts.length + 1}`,
          staffId,
          staffCode: staffRecord?.staffCode ?? 'SP-01',
          staffFullName: staffRecord?.fullName ?? 'Điểm phục vụ',
          serviceId,
          serviceName: serviceRecord?.serviceName ?? 'Dịch vụ',
          workDate,
          shiftStart,
          shiftEnd,
          status: 'SCHEDULED' as const,
          createdAt: new Date().toISOString(),
        };
        tenantState.shifts.push(created);
        writeJson(response, 201, { success: true, data: [created] });
        return true;
      }

      if (request.method === 'GET' && pathName === '/api/v1/calendar/slots') {
        const serviceId = requestUrl.searchParams.get('serviceId');
        const workDate = requestUrl.searchParams.get('workDate');
        const matched = tenantState.slots.filter(
          (slot) =>
            (!serviceId || slot.serviceId === serviceId) &&
            (!workDate || slot.workDate === workDate)
        );
        writeJson(response, 200, { success: true, data: matched });
        return true;
      }

      const shiftCancelMatch = /^\/api\/v1\/calendar\/shifts\/([^/]+)\/cancel$/.exec(pathName);
      if (request.method === 'PUT' && shiftCancelMatch) {
        const shiftId = decodeURIComponent(shiftCancelMatch[1]);
        if (tenantState.shiftCancelSys005Ids.has(shiftId)) {
          writeJson(response, 500, {
            success: false,
            errorCode: 'SYS_005',
            message: 'Foreign key constraint violation',
          });
          return true;
        }
        const shift = tenantState.shifts.find((item) => item.id === shiftId);
        if (shift) {
          shift.status = 'CANCELLED';
        }
        writeJson(response, 200, { success: true, data: shift ?? null });
        return true;
      }

      // Notifications
      if (request.method === 'GET' && pathName === '/api/v1/notifications/templates') {
        writeJson(response, 200, { success: true, data: tenantState.templates });
        return true;
      }

      const templatePutMatch = /^\/api\/v1\/notifications\/templates\/([^/]+)$/.exec(pathName);
      if (request.method === 'PUT' && templatePutMatch) {
        const templateCode = decodeURIComponent(templatePutMatch[1]);
        const body = await readJsonBody(request);
        tenantState.templateUpdateCalls.push({ templateCode, body });
        const target = tenantState.templates.find((item) => item.templateCode === templateCode);
        if (!target) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'NOTIF_001',
            message: 'Template not found',
          });
          return true;
        }
        if (typeof body.templateName === 'string') {
          target.templateName = body.templateName;
        }
        if (typeof body.subjectTemplate === 'string' || body.subjectTemplate === null) {
          target.subjectTemplate = body.subjectTemplate;
        }
        if (typeof body.bodyTemplate === 'string') {
          target.bodyTemplate = body.bodyTemplate;
        }
        target.id = target.id ?? `tpl-${templateCode.toLowerCase()}`;
        target.customized = true;
        target.updatedAt = new Date().toISOString();
        writeJson(response, 200, { success: true, data: target });
        return true;
      }

      if (request.method === 'POST' && pathName === '/api/v1/notifications/reminders/run') {
        tenantState.reminderRunCalls += 1;
        writeJson(response, 200, {
          success: true,
          data: tenantState.reminderRunSummary,
        });
        return true;
      }

      if (request.method === 'GET' && pathName === '/api/v1/notifications/logs') {
        const page = Number(requestUrl.searchParams.get('page') ?? '0');
        const size = Number(requestUrl.searchParams.get('size') ?? '20');
        writeJson(response, 200, buildPageEnvelope(tenantState.notificationLogs, page, size));
        return true;
      }

      // Reception points CRUD, status toggle, QR fetch & static QR rotation
      if (request.method === 'GET' && pathName === '/api/v1/check-in/reception-points') {
        writeJson(response, 200, { success: true, data: tenantState.receptionPoints });
        return true;
      }

      if (request.method === 'POST' && pathName === '/api/v1/check-in/reception-points') {
        const body = await readJsonBody(request);
        const pointCode =
          typeof body.pointCode === 'string' ? body.pointCode.trim().toUpperCase() : '';
        if (tenantState.receptionPoints.some((item) => item.pointCode === pointCode)) {
          writeJson(response, 409, {
            success: false,
            errorCode: 'CHECKIN_006',
            message: 'Duplicate reception point code',
          });
          return true;
        }
        tenantState.receptionPointSeq += 1;
        const now = new Date().toISOString();
        const qrMode = body.qrMode === 'STATIC' ? 'STATIC' : 'DYNAMIC';
        const matchedService =
          typeof body.serviceId === 'string' && body.serviceId
            ? tenantState.services.find((svc) => svc.id === body.serviceId)
            : undefined;
        const created: MockTenantReceptionPoint = {
          id: `rp-${tenantState.receptionPointSeq}`,
          pointCode: pointCode || `RP-${tenantState.receptionPointSeq}`,
          pointName:
            typeof body.pointName === 'string' ? body.pointName.trim() : 'Điểm tiếp đón mới',
          locationLabel:
            typeof body.locationLabel === 'string' && body.locationLabel.trim()
              ? body.locationLabel.trim()
              : null,
          serviceId: matchedService?.id ?? null,
          serviceCode: matchedService?.serviceCode ?? null,
          serviceName: matchedService?.serviceName ?? null,
          qrMode,
          rotationSeconds:
            qrMode === 'DYNAMIC' && typeof body.rotationSeconds === 'number'
              ? body.rotationSeconds
              : null,
          status: 'ACTIVE',
          createdAt: now,
          updatedAt: now,
        };
        tenantState.receptionPoints.push(created);
        tenantState.receptionPointQrTokens.set(created.id, `qr-tok-${created.pointCode}-v1`);
        writeJson(response, 201, { success: true, data: created });
        return true;
      }

      const rpStatusMatch = /^\/api\/v1\/check-in\/reception-points\/([^/]+)\/status$/.exec(
        pathName
      );
      if (request.method === 'PATCH' && rpStatusMatch) {
        const pointId = decodeURIComponent(rpStatusMatch[1]);
        const target = tenantState.receptionPoints.find((item) => item.id === pointId);
        if (!target) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'CHECKIN_005',
            message: 'Reception point not found',
          });
          return true;
        }
        const body = await readJsonBody(request);
        if (body.status === 'ACTIVE' || body.status === 'INACTIVE') {
          target.status = body.status;
          target.updatedAt = new Date().toISOString();
        }
        writeJson(response, 200, { success: true, data: target });
        return true;
      }

      const rpQrMatch = /^\/api\/v1\/check-in\/reception-points\/([^/]+)\/qr$/.exec(pathName);
      if (request.method === 'GET' && rpQrMatch) {
        const pointId = decodeURIComponent(rpQrMatch[1]);
        const target = tenantState.receptionPoints.find((item) => item.id === pointId);
        if (!target) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'CHECKIN_005',
            message: 'Reception point not found',
          });
          return true;
        }
        if (target.status !== 'ACTIVE') {
          writeJson(response, 400, {
            success: false,
            errorCode: 'CHECKIN_008',
            message: 'Reception point is inactive',
          });
          return true;
        }
        const qrToken =
          tenantState.receptionPointQrTokens.get(target.id) ?? `qr-tok-${target.pointCode}-v1`;
        tenantState.receptionPointQrTokens.set(target.id, qrToken);
        const now = new Date();
        writeJson(response, 200, {
          success: true,
          data: {
            receptionPointId: target.id,
            pointCode: target.pointCode,
            pointName: target.pointName,
            locationLabel: target.locationLabel,
            tenantCode: 'pk-alpha',
            serviceId: target.serviceId,
            serviceCode: target.serviceCode,
            serviceName: target.serviceName,
            qrMode: target.qrMode,
            qrToken,
            checkInUrl: `/pk-alpha/check-in?token=${encodeURIComponent(qrToken)}`,
            rotationSeconds: target.rotationSeconds,
            issuedAt: now.toISOString(),
            expiresAt:
              target.qrMode === 'DYNAMIC'
                ? new Date(now.getTime() + (target.rotationSeconds ?? 60) * 1000).toISOString()
                : null,
            remainingSeconds: target.qrMode === 'DYNAMIC' ? (target.rotationSeconds ?? 60) : null,
          },
        });
        return true;
      }

      const rpRotateMatch =
        /^\/api\/v1\/check-in\/reception-points\/([^/]+)\/rotate-static-qr$/.exec(pathName);
      if (request.method === 'POST' && rpRotateMatch) {
        const pointId = decodeURIComponent(rpRotateMatch[1]);
        const target = tenantState.receptionPoints.find((item) => item.id === pointId);
        if (!target) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'CHECKIN_005',
            message: 'Reception point not found',
          });
          return true;
        }
        if (target.qrMode !== 'STATIC') {
          writeJson(response, 400, {
            success: false,
            errorCode: 'CHECKIN_009',
            message: 'Static QR rotation is only supported for STATIC reception points',
          });
          return true;
        }
        const nextCount = (tenantState.receptionPointQrRotateCount.get(target.id) ?? 1) + 1;
        tenantState.receptionPointQrRotateCount.set(target.id, nextCount);
        const qrToken = `qr-tok-${target.pointCode}-v${nextCount}`;
        tenantState.receptionPointQrTokens.set(target.id, qrToken);
        writeJson(response, 200, {
          success: true,
          data: {
            receptionPointId: target.id,
            pointCode: target.pointCode,
            pointName: target.pointName,
            locationLabel: target.locationLabel,
            tenantCode: 'pk-alpha',
            serviceId: target.serviceId,
            serviceCode: target.serviceCode,
            serviceName: target.serviceName,
            qrMode: target.qrMode,
            qrToken,
            checkInUrl: `/pk-alpha/check-in?token=${encodeURIComponent(qrToken)}`,
            rotationSeconds: null,
            issuedAt: new Date().toISOString(),
            expiresAt: null,
            remainingSeconds: null,
          },
        });
        return true;
      }

      // Tenant SSO / Identity Provider configuration (gated to avoid shadowing audit routes)
      if (
        pathName === '/api/v1/auth/idp' &&
        (tenantState.idpMockEnabled || tenantState.idpConfig !== null)
      ) {
        if (request.method === 'GET') {
          if (!tenantState.idpConfig) {
            writeJson(response, 404, {
              success: false,
              errorCode: 'ADMIN_008',
              message: 'Identity Provider not configured',
            });
            return true;
          }
          writeJson(response, 200, { success: true, data: tenantState.idpConfig });
          return true;
        }

        if (request.method === 'POST') {
          const body = await readJsonBody(request);
          tenantState.idpConfig = {
            providerId:
              typeof body.providerType === 'string' ? body.providerType.toLowerCase() : 'google',
            displayName:
              typeof body.displayName === 'string' ? body.displayName : 'Đăng nhập Google',
            clientId: typeof body.clientId === 'string' ? body.clientId : 'pk-alpha-google-0001',
            emailDomains: [typeof body.emailDomain === 'string' ? body.emailDomain : 'pk-alpha.vn'],
            enabled: true,
          };
          writeJson(response, 200, { success: true, data: tenantState.idpConfig });
          return true;
        }

        if (request.method === 'DELETE') {
          tenantState.idpConfig = null;
          writeJson(response, 200, {
            success: true,
            data: { configured: false, config: null },
          });
          return true;
        }
      }

      // Tenant Feedback monitor (gated to avoid shadowing audit routes)
      if (
        request.method === 'GET' &&
        pathName === '/api/v1/feedbacks/summary' &&
        tenantState.feedbackSummary !== null
      ) {
        writeJson(response, 200, { success: true, data: tenantState.feedbackSummary });
        return true;
      }

      if (
        request.method === 'GET' &&
        pathName === '/api/v1/feedbacks' &&
        tenantState.feedbackRows !== null
      ) {
        const page = Number(requestUrl.searchParams.get('page') ?? '0');
        const size = Number(requestUrl.searchParams.get('size') ?? '20');
        const ratingParam = requestUrl.searchParams.get('ratingScore');
        const negativeOnly = requestUrl.searchParams.get('negativeOnly') === 'true';
        const filtered = tenantState.feedbackRows.filter((row) => {
          if (ratingParam && row.ratingScore !== Number(ratingParam)) {
            return false;
          }
          if (negativeOnly && !row.negativeFlag) {
            return false;
          }
          return true;
        });
        writeJson(response, 200, buildPageEnvelope(filtered, page, size));
        return true;
      }

      return false;
    },
  ];
}
