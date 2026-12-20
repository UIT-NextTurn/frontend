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

      if (request.method === 'GET' && pathName === '/api/v1/notifications/logs') {
        const page = Number(requestUrl.searchParams.get('page') ?? '0');
        const size = Number(requestUrl.searchParams.get('size') ?? '20');
        writeJson(response, 200, buildPageEnvelope(tenantState.notificationLogs, page, size));
        return true;
      }

      return false;
    },
  ];
}
