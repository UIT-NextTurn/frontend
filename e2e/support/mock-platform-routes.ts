import type { MockRouteHandler } from './mock-backend-types';

export interface MockPlatformQuota {
  maxStaffs: number;
  dailyTicketQuota: number;
  maxServices: number;
  maxAppointments: number;
}

export interface MockPlatformTenant {
  id: string;
  tenantCode: string;
  tenantName: string;
  adminEmail: string;
  phoneNumber: string;
  status: 'ACTIVE' | 'PENDING_APPROVAL' | 'SUSPENDED' | 'REJECTED';
  rejectionReason?: string | null;
  activeStaffCount: number;
  todayTicketsCount: number;
  quotas: MockPlatformQuota | null;
  createdAt: string;
  updatedAt: string;
}

export interface MockQuotaWatchboardRow {
  tenantId: string;
  tenantCode: string;
  tenantName: string;
  status: 'ACTIVE' | 'PENDING_APPROVAL' | 'SUSPENDED' | 'REJECTED';
  dailyTicketsUsed: number;
  dailyTicketQuota: number;
  ticketUsagePercentage: number;
  activeStaffCount: number;
  maxStaffQuota: number;
  staffUsagePercentage: number;
  activeServicesCount: number;
  maxServicesQuota: number;
  quotaExceeded: boolean;
  alertLevel: 'UNLIMITED' | 'NORMAL' | 'WARNING' | 'CRITICAL';
}

export interface PlatformMockState {
  tenants: MockPlatformTenant[];
  quotaRows: MockQuotaWatchboardRow[];
  overview: Record<string, unknown>;
  overviewFetchCount: number;
  registerCalls: Array<Record<string, unknown>>;
  approveCalls: string[];
  rejectCalls: Array<{ tenantId: string; reason: string }>;
  suspendCalls: string[];
  activateCalls: string[];
  quotaPutCalls: Array<{ tenantId: string; body: Record<string, unknown> }>;
  failQuotaPutRemaining: Map<string, number>;
}

function createDefaultOverview(): Record<string, unknown> {
  const today = new Date().toISOString().slice(0, 10);
  return {
    generatedAt: `${today}T09:00:00Z`,
    activeTenants: 2,
    suspendedTenants: 0,
    pendingApprovalTenants: 1,
    totalTenants: 4,
    totalPlatformTicketsToday: 42,
    completedTicketsToday: 28,
    noShowTicketsToday: 3,
    totalActiveUsers: 120,
    trafficHistoryDays: 7,
    trafficSeries: [
      {
        reportDate: today,
        ticketsIssued: 42,
        ticketsCompleted: 28,
        ticketsNoShow: 3,
      },
    ],
  };
}

export function createPlatformMockState(): PlatformMockState {
  return {
    tenants: [],
    quotaRows: [],
    overview: createDefaultOverview(),
    overviewFetchCount: 0,
    registerCalls: [],
    approveCalls: [],
    rejectCalls: [],
    suspendCalls: [],
    activateCalls: [],
    quotaPutCalls: [],
    failQuotaPutRemaining: new Map(),
  };
}

export function resetPlatformMockState(state: PlatformMockState): void {
  state.tenants = [];
  state.quotaRows = [];
  state.overview = createDefaultOverview();
  state.overviewFetchCount = 0;
  state.registerCalls = [];
  state.approveCalls = [];
  state.rejectCalls = [];
  state.suspendCalls = [];
  state.activateCalls = [];
  state.quotaPutCalls = [];
  state.failQuotaPutRemaining.clear();
}

/**
 * Platform Governance mock routes covering public tenant registration
 * (`status: 0` upstream quirk), central overview telemetry, unpaged quota
 * watchboard, tenant approval orchestration, and Standard Quota elevation.
 */
export function createMockPlatformRoutes(platformState: PlatformMockState): MockRouteHandler[] {
  return [
    async (ctx) => {
      const { request, response, requestUrl, pathName, readJsonBody, writeJson } = ctx;

      if (request.method === 'POST' && pathName === '/api/v1/public/tenants/register') {
        const body = await readJsonBody(request);
        platformState.registerCalls.push(body);
        const now = new Date().toISOString();
        // Intentionally emit upstream `status: 0` quirk to prove BFF drops it.
        writeJson(response, 200, {
          status: 0,
          success: true,
          data: {
            id: 't-new-reg',
            tenantCode: typeof body.tenantCode === 'string' ? body.tenantCode : 'pk-moi',
            tenantName: typeof body.tenantName === 'string' ? body.tenantName : 'Phòng khám Mới',
            adminEmail: typeof body.adminEmail === 'string' ? body.adminEmail : 'admin@pk-moi.vn',
            phoneNumber: typeof body.phoneNumber === 'string' ? body.phoneNumber : '0912345678',
            logoUrl: null,
            status: 'PENDING_APPROVAL',
            createdAt: now,
          },
        });
        return true;
      }

      if (request.method === 'GET' && pathName === '/api/v1/central/dashboard/overview') {
        platformState.overviewFetchCount += 1;
        writeJson(response, 200, {
          success: true,
          data: platformState.overview,
        });
        return true;
      }

      if (request.method === 'GET' && pathName === '/api/v1/central/dashboard/quotas') {
        const filter = (requestUrl.searchParams.get('filter') ?? 'ALL').toUpperCase();
        const rows = platformState.quotaRows.filter((row) => {
          if (filter === 'TICKET_EXCEEDED') {
            return row.quotaExceeded;
          }
          if (filter === 'STAFF_WARNING') {
            return row.alertLevel === 'WARNING' || row.alertLevel === 'CRITICAL';
          }
          return true;
        });
        writeJson(response, 200, {
          success: true,
          data: {
            generatedAt: new Date().toISOString(),
            filter,
            totalTenants: platformState.quotaRows.length,
            warningCount: platformState.quotaRows.filter((r) => r.alertLevel === 'WARNING').length,
            criticalCount: platformState.quotaRows.filter((r) => r.alertLevel === 'CRITICAL')
              .length,
            tenants: rows,
          },
        });
        return true;
      }

      if (request.method === 'GET' && pathName === '/api/v1/central/tenants') {
        const statusFilter = requestUrl.searchParams.get('status')?.trim() ?? '';
        const keyword = requestUrl.searchParams.get('keyword')?.trim().toLowerCase() ?? '';
        const page = Number(requestUrl.searchParams.get('page') ?? '0');
        const limit = Number(requestUrl.searchParams.get('limit') ?? '20');

        const filtered = platformState.tenants.filter((tenant) => {
          if (statusFilter && tenant.status !== statusFilter) {
            return false;
          }
          if (
            keyword &&
            !tenant.tenantName.toLowerCase().includes(keyword) &&
            !tenant.tenantCode.toLowerCase().includes(keyword)
          ) {
            return false;
          }
          return true;
        });

        const start = page * limit;
        const paged = filtered.slice(start, start + limit);
        writeJson(response, 200, {
          success: true,
          data: paged,
          pagination: {
            page,
            size: limit,
            totalElements: filtered.length,
            totalPages: Math.max(1, Math.ceil(filtered.length / limit)),
          },
        });
        return true;
      }

      const tenantIdMatch = /^\/api\/v1\/central\/tenants\/([^/]+)$/.exec(pathName);
      if (tenantIdMatch && request.method === 'GET') {
        const tenantId = decodeURIComponent(tenantIdMatch[1]);
        const tenant = platformState.tenants.find((item) => item.id === tenantId);
        if (!tenant) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'TENANT_001',
            message: 'Tenant not found',
          });
          return true;
        }
        writeJson(response, 200, { success: true, data: tenant });
        return true;
      }

      const approveMatch = /^\/api\/v1\/central\/tenants\/([^/]+)\/approve$/.exec(pathName);
      if (approveMatch && request.method === 'POST') {
        const tenantId = decodeURIComponent(approveMatch[1]);
        platformState.approveCalls.push(tenantId);
        const tenant = platformState.tenants.find((item) => item.id === tenantId);
        if (!tenant) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'TENANT_001',
            message: 'Tenant not found',
          });
          return true;
        }
        if (tenant.status !== 'PENDING_APPROVAL') {
          writeJson(response, 409, {
            success: false,
            errorCode: 'TENANT_019',
            message: 'Tenant already processed',
          });
          return true;
        }
        tenant.status = 'ACTIVE';
        tenant.quotas = {
          maxStaffs: 5,
          dailyTicketQuota: 200,
          maxServices: 20,
          maxAppointments: 500,
        };
        tenant.updatedAt = new Date().toISOString();
        writeJson(response, 200, { success: true, data: tenant });
        return true;
      }

      const rejectMatch = /^\/api\/v1\/central\/tenants\/([^/]+)\/reject$/.exec(pathName);
      if (rejectMatch && request.method === 'POST') {
        const tenantId = decodeURIComponent(rejectMatch[1]);
        const body = await readJsonBody(request);
        const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
        platformState.rejectCalls.push({ tenantId, reason });
        const tenant = platformState.tenants.find((item) => item.id === tenantId);
        if (!tenant) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'TENANT_001',
            message: 'Tenant not found',
          });
          return true;
        }
        if (!reason) {
          writeJson(response, 400, {
            success: false,
            errorCode: 'TENANT_020',
            message: 'Rejection reason is required',
          });
          return true;
        }
        if (tenant.status !== 'PENDING_APPROVAL') {
          writeJson(response, 409, {
            success: false,
            errorCode: 'TENANT_019',
            message: 'Tenant is not pending approval',
          });
          return true;
        }
        tenant.status = 'REJECTED';
        tenant.rejectionReason = reason;
        tenant.updatedAt = new Date().toISOString();
        writeJson(response, 200, { success: true, data: tenant });
        return true;
      }

      const suspendMatch = /^\/api\/v1\/central\/tenants\/([^/]+)\/suspend$/.exec(pathName);
      if (suspendMatch && request.method === 'POST') {
        const tenantId = decodeURIComponent(suspendMatch[1]);
        platformState.suspendCalls.push(tenantId);
        const tenant = platformState.tenants.find((item) => item.id === tenantId);
        if (!tenant) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'TENANT_001',
            message: 'Tenant not found',
          });
          return true;
        }
        if (tenant.status !== 'ACTIVE') {
          writeJson(response, 409, {
            success: false,
            errorCode: 'TENANT_019',
            message: 'Only active tenants can be suspended',
          });
          return true;
        }
        tenant.status = 'SUSPENDED';
        tenant.updatedAt = new Date().toISOString();
        writeJson(response, 200, { success: true, data: tenant });
        return true;
      }

      const activateMatch = /^\/api\/v1\/central\/tenants\/([^/]+)\/activate$/.exec(pathName);
      if (activateMatch && request.method === 'POST') {
        const tenantId = decodeURIComponent(activateMatch[1]);
        platformState.activateCalls.push(tenantId);
        const tenant = platformState.tenants.find((item) => item.id === tenantId);
        if (!tenant) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'TENANT_001',
            message: 'Tenant not found',
          });
          return true;
        }
        if (tenant.status !== 'SUSPENDED') {
          writeJson(response, 409, {
            success: false,
            errorCode: 'TENANT_019',
            message: 'Only suspended tenants can be activated',
          });
          return true;
        }
        tenant.status = 'ACTIVE';
        tenant.updatedAt = new Date().toISOString();
        writeJson(response, 200, { success: true, data: tenant });
        return true;
      }

      const quotaMatch = /^\/api\/v1\/central\/tenants\/([^/]+)\/quotas$/.exec(pathName);
      if (quotaMatch && request.method === 'PUT') {
        const tenantId = decodeURIComponent(quotaMatch[1]);
        const body = await readJsonBody(request);
        platformState.quotaPutCalls.push({ tenantId, body });

        const remainingFails = platformState.failQuotaPutRemaining.get(tenantId) ?? 0;
        if (remainingFails > 0) {
          platformState.failQuotaPutRemaining.set(tenantId, remainingFails - 1);
          writeJson(response, 500, {
            success: false,
            errorCode: 'SYS_005',
            message: 'Simulated quota elevation failure',
          });
          return true;
        }

        const tenant = platformState.tenants.find((item) => item.id === tenantId);
        if (!tenant) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'TENANT_001',
            message: 'Tenant not found',
          });
          return true;
        }
        tenant.quotas = {
          maxStaffs: Number(body.maxStaffs),
          dailyTicketQuota: Number(body.dailyTicketQuota),
          maxServices: Number(body.maxServices),
          maxAppointments: Number(body.maxAppointments),
        };
        tenant.updatedAt = new Date().toISOString();
        writeJson(response, 200, { success: true, data: tenant.quotas });
        return true;
      }

      return false;
    },
  ];
}
