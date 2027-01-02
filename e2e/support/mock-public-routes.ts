import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import type {
  MockAppointmentRecord,
  MockPublicTicketRecord,
  MockRouteHandler,
  MockWidgetConfigRecord,
} from './mock-backend-types';

function toPublicWidgetConfigResponse(config: MockWidgetConfigRecord) {
  const allowedOrigins = config.domains.map((domain) => domain.normalizedOrigin);
  const hasSecret = Boolean(config.widgetSecretKey);
  return {
    tenantCode: config.tenantCode,
    tenantName: config.tenantName,
    configured: Boolean(config.widgetApiKey) && hasSecret && allowedOrigins.length > 0,
    widgetApiKey: config.widgetApiKey,
    hasSecret,
    allowedOrigins,
  };
}

function toAdminWidgetConfigResponse(config: MockWidgetConfigRecord) {
  const allowedOrigins = config.domains.map((domain) => domain.normalizedOrigin);
  const hasSecret = Boolean(config.widgetSecretKey);
  return {
    tenantId: config.tenantId,
    tenantCode: config.tenantCode,
    tenantName: config.tenantName,
    configured: Boolean(config.widgetApiKey) && hasSecret && allowedOrigins.length > 0,
    widgetApiKey: config.widgetApiKey,
    hasSecret,
    allowedOrigins,
    domains: config.domains,
  };
}

function findWidgetConfigByTenantId(
  widgetConfigs: Map<string, MockWidgetConfigRecord>,
  tenantId: string
): MockWidgetConfigRecord | undefined {
  for (const config of widgetConfigs.values()) {
    if (config.tenantId === tenantId) {
      return config;
    }
  }
  return undefined;
}

function verifyWidgetHmacSignature(body: Record<string, unknown>, secretKey: string): boolean {
  const signature = typeof body.signature === 'string' ? body.signature.trim().toLowerCase() : '';
  if (!signature || !/^[0-9a-f]{64}$/.test(signature)) {
    return false;
  }

  const widgetApiKey = typeof body.widgetApiKey === 'string' ? body.widgetApiKey : '';
  const externalMemberId = typeof body.externalMemberId === 'string' ? body.externalMemberId : '';
  const email = typeof body.email === 'string' ? body.email : '';
  const phoneNumber = typeof body.phoneNumber === 'string' ? body.phoneNumber : '';
  const fullName = typeof body.fullName === 'string' ? body.fullName : '';
  const timestamp =
    typeof body.timestamp === 'number' || typeof body.timestamp === 'string'
      ? String(body.timestamp)
      : '';
  const originDomain = typeof body.originDomain === 'string' ? body.originDomain : '';
  const nonce = typeof body.nonce === 'string' ? body.nonce : '';

  const canonical = [
    widgetApiKey,
    externalMemberId,
    email,
    phoneNumber,
    fullName,
    timestamp,
    originDomain,
    nonce,
  ].join('|');

  const expectedHex = createHmac('sha256', Buffer.from(secretKey, 'utf8'))
    .update(canonical, 'utf8')
    .digest('hex');

  const actualBuf = Buffer.from(signature, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  return actualBuf.length === expectedBuf.length && timingSafeEqual(actualBuf, expectedBuf);
}

function readTenantHeader(headers: Record<string, string | string[] | undefined>): string {
  const raw = headers['x-tenant-code'];
  if (Array.isArray(raw)) {
    return raw[0] ?? 'pk-alpha';
  }
  return raw ?? 'pk-alpha';
}

function deterministicOtpUserId(email: string): string {
  const normalized = email.trim().toLowerCase();
  const digest = createHash('sha256').update(normalized, 'utf8').digest('hex').slice(0, 12);
  return `usr-otp-${digest}`;
}

/**
 * Public, End-user Customer, Widget SSO, QR Check-in, Lobby Display, and Queue Ticket mock routes.
 */
export function createMockPublicRoutes(widgetApiKey: string): MockRouteHandler[] {
  return [
    async (ctx) => {
      const { request, response, requestUrl, pathName, state, sse, readJsonBody, writeJson } = ctx;

      if (request.method === 'GET' && pathName === '/api/v1/health') {
        writeJson(response, 200, {
          success: true,
          data: {
            status: 'UP',
            system: 'nextturn-mock',
            version: '1.0.0',
          },
        });
        return true;
      }

      if (request.method === 'GET' && pathName === '/api/v1/auth/tenant/pk-alpha') {
        writeJson(response, 200, {
          success: true,
          data: {
            tenantCode: 'pk-alpha',
            tenantName: 'Phòng khám Alpha',
          },
        });
        return true;
      }

      if (request.method === 'GET' && pathName === '/api/v1/auth/tenant/pk-beta') {
        writeJson(response, 200, {
          success: true,
          data: {
            tenantCode: 'pk-beta',
            tenantName: 'Phòng khám Beta',
          },
        });
        return true;
      }

      if (request.method === 'GET' && pathName === '/api/v1/public/services') {
        writeJson(response, 200, {
          success: true,
          data: state.services,
        });
        return true;
      }

      if (request.method === 'GET' && pathName === '/api/v1/public/calendar/settings') {
        writeJson(response, 200, {
          success: true,
          data: state.calendarSettings,
        });
        return true;
      }

      if (request.method === 'GET' && pathName === '/api/v1/public/specialists') {
        const requestedDate = requestUrl.searchParams.get('date');
        const matchingSpecialists = state.specialists
          .filter((sp) => {
            if (!requestedDate || !sp.availableDates) {
              return true;
            }
            return sp.availableDates.includes(requestedDate);
          })
          .map((sp) => ({
            id: sp.id,
            staffCode: sp.staffCode,
            fullName: sp.fullName,
          }));

        writeJson(response, 200, {
          success: true,
          data: matchingSpecialists,
        });
        return true;
      }

      if (request.method === 'GET' && pathName === '/api/v1/public/appointments/slots') {
        const serviceId = requestUrl.searchParams.get('serviceId') ?? 'svc-1';
        const matchedService =
          state.services.find((svc) => svc.id === serviceId) ?? state.services[0];
        const appointmentDate =
          requestUrl.searchParams.get('appointmentDate') ??
          new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        const todayIso = new Date().toISOString().slice(0, 10);
        const dateBlocked = state.allowTodaySlots
          ? appointmentDate < todayIso
          : appointmentDate <= todayIso;
        if (dateBlocked || state.noSlotDates.has(appointmentDate)) {
          writeJson(response, 200, { success: true, data: [] });
          return true;
        }

        const slot09Providers = state.slotServicePointMap['09:00:00'];
        const slot10Providers = state.slotServicePointMap['10:00:00'];

        writeJson(response, 200, {
          success: true,
          data: [
            {
              id: `slot-${appointmentDate}-0900`,
              serviceId: matchedService?.id ?? 'svc-1',
              serviceName: matchedService?.serviceName ?? 'Khám tổng quát',
              workDate: appointmentDate,
              slotStart: '09:00:00',
              slotEnd: '09:30:00',
              capacityPerSlot: 2,
              bookedCount: 0,
              availableCount: 2,
              status: 'AVAILABLE',
              ...(slot09Providers ? { availableServicePointIds: slot09Providers } : {}),
            },
            {
              id: `slot-${appointmentDate}-1000`,
              serviceId: matchedService?.id ?? 'svc-1',
              serviceName: matchedService?.serviceName ?? 'Khám tổng quát',
              workDate: appointmentDate,
              slotStart: '10:00:00',
              slotEnd: '10:30:00',
              capacityPerSlot: 2,
              bookedCount: 0,
              availableCount: 2,
              status: 'AVAILABLE',
              ...(slot10Providers ? { availableServicePointIds: slot10Providers } : {}),
            },
          ],
        });
        return true;
      }

      const holdMatch = /^\/api\/v1\/public\/appointments\/slots\/([^/]+)\/hold$/.exec(pathName);
      if (request.method === 'POST' && holdMatch) {
        const slotId = decodeURIComponent(holdMatch[1] ?? 'slot-1');
        const tenantCode = readTenantHeader(request.headers);
        state.holdCalls.push({ slotId, tenantCode });
        const expiresAtIso = new Date(Date.now() + 10 * 60 * 1000).toISOString().slice(0, 19);
        writeJson(response, 200, {
          success: true,
          data: {
            slotId,
            holdingToken: `hold-${slotId}`,
            holdingExpiresAt: expiresAtIso,
            status: 'HOLDING',
          },
        });
        return true;
      }

      const releaseMatch = /^\/api\/v1\/public\/calendar\/slots\/([^/]+)\/release$/.exec(pathName);
      if (request.method === 'POST' && releaseMatch) {
        const slotId = decodeURIComponent(releaseMatch[1] ?? 'slot-1');
        const tenantCode = readTenantHeader(request.headers);
        state.releaseCalls.push({ slotId, tenantCode });
        writeJson(response, 200, {
          success: true,
          data: { released: true },
        });
        return true;
      }

      if (request.method === 'POST' && pathName === '/api/v1/public/appointments') {
        const body = await readJsonBody(request);
        state.createAppointmentCalls.push(body);
        state.appointmentSeq += 1;
        const seq = String(state.appointmentSeq).padStart(4, '0');
        const slotId = typeof body.slotId === 'string' ? body.slotId : 'slot-1';
        const slotMatch = /^slot-(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})$/.exec(slotId);
        const workDate =
          slotMatch?.[1] ?? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        const startHour = slotMatch?.[2] ?? '09';
        const startMin = slotMatch?.[3] ?? '00';
        const slotStart = `${startHour}:${startMin}:00`;
        const slotEnd = `${startHour}:30:00`;
        const appointmentCode = `APT-20261220-${seq}`;

        const requestedProviderId =
          typeof body.requestedProviderId === 'string' && body.requestedProviderId.trim()
            ? body.requestedProviderId.trim()
            : null;
        const matchedSpecialist = requestedProviderId
          ? (state.specialists.find((sp) => sp.id === requestedProviderId) ?? null)
          : null;

        const record: MockAppointmentRecord = {
          id: `appt-uuid-${seq}`,
          appointmentCode,
          tenantCode: readTenantHeader(request.headers),
          tenantName: 'Phòng khám Alpha',
          serviceId: state.services[0]?.id ?? 'svc-1',
          serviceCode: state.services[0]?.serviceCode ?? 'SVC-0001',
          serviceName: state.services[0]?.serviceName ?? 'Khám tổng quát',
          slotId,
          workDate,
          slotStart,
          slotEnd,
          customerName:
            typeof body.customerName === 'string' ? body.customerName : 'Nguyễn Văn Khách',
          customerPhone: typeof body.customerPhone === 'string' ? body.customerPhone : '0901234567',
          customerEmail: typeof body.customerEmail === 'string' ? body.customerEmail : null,
          requestedProviderId,
          requestedProviderCode: matchedSpecialist?.staffCode ?? null,
          requestedProviderName: matchedSpecialist?.fullName ?? null,
          qrToken: `qr-e2e-${seq}`,
          status: 'CONFIRMED',
          canModify: true,
          createdAt: new Date().toISOString(),
        };
        state.appointments.set(appointmentCode, record);
        writeJson(response, 201, {
          success: true,
          data: record,
        });
        return true;
      }

      if (request.method === 'GET' && pathName === '/api/v1/public/appointments/lookup') {
        const code = requestUrl.searchParams.get('appointmentCode') ?? '';
        const phone = requestUrl.searchParams.get('customerPhone') ?? '';
        state.appointmentLookupCalls.push({ appointmentCode: code, customerPhone: phone });

        if (state.appointmentLookupFailCodes.has(code)) {
          writeJson(response, 503, {
            success: false,
            errorCode: 'SYS_001',
            message: 'Simulated temporary lookup outage',
          });
          return true;
        }

        const found = state.appointments.get(code);
        if (!found || found.customerPhone !== phone) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'APPT_001',
            message: 'Appointment not found',
          });
          return true;
        }
        writeJson(response, 200, {
          success: true,
          data: found,
        });
        return true;
      }

      const cancelMatch = /^\/api\/v1\/public\/appointments\/([^/]+)\/cancel$/.exec(pathName);
      if (request.method === 'POST' && cancelMatch) {
        const apptId = decodeURIComponent(cancelMatch[1] ?? '');
        const record = [...state.appointments.values()].find((item) => item.id === apptId);
        if (!record) {
          writeJson(response, 404, { success: false, errorCode: 'APPT_001', message: 'Not found' });
          return true;
        }
        record.status = 'CANCELLED';
        record.canModify = false;
        writeJson(response, 200, { success: true, data: record });
        return true;
      }

      const rescheduleMatch = /^\/api\/v1\/public\/appointments\/([^/]+)\/reschedule$/.exec(
        pathName
      );
      if (request.method === 'PUT' && rescheduleMatch) {
        const apptId = decodeURIComponent(rescheduleMatch[1] ?? '');
        const body = await readJsonBody(request);
        const record = [...state.appointments.values()].find((item) => item.id === apptId);
        if (!record) {
          writeJson(response, 404, { success: false, errorCode: 'APPT_001', message: 'Not found' });
          return true;
        }
        if (typeof body.newSlotId === 'string') {
          record.slotId = body.newSlotId;
          const slotMatch = /^slot-(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})$/.exec(body.newSlotId);
          if (slotMatch) {
            record.workDate = slotMatch[1];
            record.slotStart = `${slotMatch[2]}:${slotMatch[3]}:00`;
            record.slotEnd = `${slotMatch[2]}:30:00`;
          }
        }
        writeJson(response, 200, { success: true, data: record });
        return true;
      }

      if (request.method === 'POST' && pathName === '/api/v1/auth/customer/otp/send') {
        const body = await readJsonBody(request);
        const email = typeof body.email === 'string' ? body.email : '';
        const tenantCode = readTenantHeader(request.headers);
        state.otpSendCalls.push({ email, tenantCode });
        writeJson(response, 200, {
          success: true,
          data: {
            email,
            expiresInSeconds: 300,
            resendCooldownSeconds: 60,
          },
        });
        return true;
      }

      if (request.method === 'POST' && pathName === '/api/v1/auth/customer/otp/verify') {
        const body = await readJsonBody(request);
        const email = typeof body.email === 'string' ? body.email : 'otp@example.vn';
        const otp = typeof body.otp === 'string' ? body.otp : '';
        const tenantCode = readTenantHeader(request.headers);
        state.otpVerifyCalls.push({ email, otp, tenantCode });
        writeJson(response, 200, {
          success: true,
          data: {
            accessToken: 'jwt-otp-customer-access',
            refreshToken: 'jwt-otp-customer-refresh',
            tokenType: 'Bearer',
            expiresIn: 300,
            refreshExpiresIn: 300,
            userId: deterministicOtpUserId(email),
            email,
            fullName: 'Khách OTP',
            roles: ['END_USER'],
            primaryRole: 'END_USER',
            tenantCode,
          },
        });
        return true;
      }

      if (request.method === 'POST' && pathName === '/api/v1/auth/customer/logout') {
        writeJson(response, 200, { success: true, message: 'OK' });
        return true;
      }

      // DB-backed public Widget config endpoint
      const publicWidgetConfigMatch = /^\/api\/v1\/public\/tenants\/([^/]+)\/widget-config$/.exec(
        pathName
      );
      if (request.method === 'GET' && publicWidgetConfigMatch) {
        const tenantCode = decodeURIComponent(publicWidgetConfigMatch[1] ?? '');
        const config = state.widgetConfigs.get(tenantCode);
        if (!config) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'AUTH_003',
            message: 'Widget configuration not found',
          });
          return true;
        }
        writeJson(response, 200, {
          success: true,
          data: toPublicWidgetConfigResponse(config),
        });
        return true;
      }

      // Tenant Administrator Widget management endpoints
      if (request.method === 'GET' && pathName === '/api/v1/tenant/admin/widget') {
        const tenantCode = readTenantHeader(request.headers);
        const config = state.widgetConfigs.get(tenantCode);
        if (!config) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'AUTH_003',
            message: 'Widget configuration not found',
          });
          return true;
        }
        writeJson(response, 200, {
          success: true,
          data: toAdminWidgetConfigResponse(config),
        });
        return true;
      }

      if (request.method === 'POST' && pathName === '/api/v1/tenant/admin/widget/domains') {
        const tenantCode = readTenantHeader(request.headers);
        const config = state.widgetConfigs.get(tenantCode);
        if (!config) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'AUTH_003',
            message: 'Widget configuration not found',
          });
          return true;
        }
        const body = await readJsonBody(request);
        const domainName = typeof body.domainName === 'string' ? body.domainName.trim() : '';
        if (!domainName) {
          writeJson(response, 400, {
            success: false,
            errorCode: 'SYS_002',
            message: 'Invalid domain name',
          });
          return true;
        }
        if (config.domains.some((d) => d.normalizedOrigin === domainName)) {
          writeJson(response, 409, {
            success: false,
            errorCode: 'WIDGET_001',
            message: 'Origin already exists',
          });
          return true;
        }
        config.domains.push({
          id: `dom-${randomBytes(4).toString('hex')}`,
          domainName,
          normalizedOrigin: domainName,
          createdAt: new Date().toISOString(),
        });
        writeJson(response, 201, {
          success: true,
          data: toAdminWidgetConfigResponse(config),
        });
        return true;
      }

      const tenantDeleteDomainMatch = /^\/api\/v1\/tenant\/admin\/widget\/domains\/([^/]+)$/.exec(
        pathName
      );
      if (request.method === 'DELETE' && tenantDeleteDomainMatch) {
        const tenantCode = readTenantHeader(request.headers);
        const domainId = decodeURIComponent(tenantDeleteDomainMatch[1] ?? '');
        const config = state.widgetConfigs.get(tenantCode);
        if (!config) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'AUTH_003',
            message: 'Widget configuration not found',
          });
          return true;
        }
        const idx = config.domains.findIndex((d) => d.id === domainId);
        if (idx === -1) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'WIDGET_002',
            message: 'Allowed origin not found',
          });
          return true;
        }
        config.domains.splice(idx, 1);
        writeJson(response, 200, {
          success: true,
          data: toAdminWidgetConfigResponse(config),
        });
        return true;
      }

      if (request.method === 'POST' && pathName === '/api/v1/tenant/admin/widget/rotate-secret') {
        const tenantCode = readTenantHeader(request.headers);
        const config = state.widgetConfigs.get(tenantCode);
        if (!config) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'AUTH_003',
            message: 'Widget configuration not found',
          });
          return true;
        }
        const nextSecret = `nt_sec_${randomBytes(16).toString('hex')}`;
        config.widgetSecretKey = nextSecret;
        writeJson(response, 200, {
          success: true,
          data: {
            tenantId: config.tenantId,
            tenantCode: config.tenantCode,
            widgetApiKey: config.widgetApiKey ?? widgetApiKey,
            widgetSecretKey: nextSecret,
          },
        });
        return true;
      }

      // Platform Administrator Widget management endpoints
      const centralWidgetMatch = /^\/api\/v1\/central\/tenants\/([^/]+)\/widget$/.exec(pathName);
      if (request.method === 'GET' && centralWidgetMatch) {
        const tenantId = decodeURIComponent(centralWidgetMatch[1] ?? '');
        const config = findWidgetConfigByTenantId(state.widgetConfigs, tenantId);
        if (!config) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'AUTH_003',
            message: 'Widget configuration not found',
          });
          return true;
        }
        writeJson(response, 200, {
          success: true,
          data: toAdminWidgetConfigResponse(config),
        });
        return true;
      }

      const centralAddDomainMatch = /^\/api\/v1\/central\/tenants\/([^/]+)\/widget\/domains$/.exec(
        pathName
      );
      if (request.method === 'POST' && centralAddDomainMatch) {
        const tenantId = decodeURIComponent(centralAddDomainMatch[1] ?? '');
        const config = findWidgetConfigByTenantId(state.widgetConfigs, tenantId);
        if (!config) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'AUTH_003',
            message: 'Widget configuration not found',
          });
          return true;
        }
        const body = await readJsonBody(request);
        const domainName = typeof body.domainName === 'string' ? body.domainName.trim() : '';
        if (!domainName) {
          writeJson(response, 400, {
            success: false,
            errorCode: 'SYS_002',
            message: 'Invalid domain name',
          });
          return true;
        }
        config.domains.push({
          id: `dom-${randomBytes(4).toString('hex')}`,
          domainName,
          normalizedOrigin: domainName,
          createdAt: new Date().toISOString(),
        });
        writeJson(response, 201, {
          success: true,
          data: toAdminWidgetConfigResponse(config),
        });
        return true;
      }

      const centralDeleteDomainMatch =
        /^\/api\/v1\/central\/tenants\/([^/]+)\/widget\/domains\/([^/]+)$/.exec(pathName);
      if (request.method === 'DELETE' && centralDeleteDomainMatch) {
        const tenantId = decodeURIComponent(centralDeleteDomainMatch[1] ?? '');
        const domainId = decodeURIComponent(centralDeleteDomainMatch[2] ?? '');
        const config = findWidgetConfigByTenantId(state.widgetConfigs, tenantId);
        if (!config) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'AUTH_003',
            message: 'Widget configuration not found',
          });
          return true;
        }
        const idx = config.domains.findIndex((d) => d.id === domainId);
        if (idx === -1) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'WIDGET_002',
            message: 'Allowed origin not found',
          });
          return true;
        }
        config.domains.splice(idx, 1);
        writeJson(response, 200, {
          success: true,
          data: toAdminWidgetConfigResponse(config),
        });
        return true;
      }

      const centralRotateSecretMatch =
        /^\/api\/v1\/central\/tenants\/([^/]+)\/widget\/rotate-secret$/.exec(pathName);
      if (request.method === 'POST' && centralRotateSecretMatch) {
        const tenantId = decodeURIComponent(centralRotateSecretMatch[1] ?? '');
        const config = findWidgetConfigByTenantId(state.widgetConfigs, tenantId);
        if (!config) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'AUTH_003',
            message: 'Widget configuration not found',
          });
          return true;
        }
        const nextSecret = `nt_sec_${randomBytes(16).toString('hex')}`;
        config.widgetSecretKey = nextSecret;
        writeJson(response, 200, {
          success: true,
          data: {
            tenantId: config.tenantId,
            tenantCode: config.tenantCode,
            widgetApiKey: config.widgetApiKey ?? widgetApiKey,
            widgetSecretKey: nextSecret,
          },
        });
        return true;
      }

      if (request.method === 'POST' && pathName === '/api/v1/auth/customer/widget/sso') {
        state.widgetSsoCalls += 1;
        const widgetKeyHeader = request.headers['x-widget-key'];
        const body = await readJsonBody(request);
        state.widgetSsoPayloads.push(body);

        const matchedConfig = [...state.widgetConfigs.values()].find(
          (config) => config.widgetApiKey && config.widgetApiKey === widgetKeyHeader
        );
        if (!matchedConfig || body.widgetApiKey !== matchedConfig.widgetApiKey) {
          writeJson(response, 401, {
            success: false,
            errorCode: 'AUTH_019',
            message: 'Invalid widget key',
          });
          return true;
        }

        const originDomain = typeof body.originDomain === 'string' ? body.originDomain : '';
        if (!matchedConfig.domains.some((domain) => domain.normalizedOrigin === originDomain)) {
          writeJson(response, 403, {
            success: false,
            errorCode: 'AUTH_020',
            message: 'Untrusted widget origin',
          });
          return true;
        }

        const timestampRaw =
          typeof body.timestamp === 'number'
            ? body.timestamp
            : typeof body.timestamp === 'string'
              ? Number(body.timestamp)
              : NaN;
        const nowSec = Math.floor(Date.now() / 1000);
        if (!Number.isFinite(timestampRaw) || Math.abs(nowSec - timestampRaw) > 300) {
          writeJson(response, 401, {
            success: false,
            errorCode: 'AUTH_022',
            message: 'Widget signature timestamp expired',
          });
          return true;
        }

        if (
          !matchedConfig.widgetSecretKey ||
          !verifyWidgetHmacSignature(body, matchedConfig.widgetSecretKey)
        ) {
          writeJson(response, 401, {
            success: false,
            errorCode: 'AUTH_021',
            message: 'Invalid widget signature',
          });
          return true;
        }

        const nonce = typeof body.nonce === 'string' ? body.nonce.trim() : '';
        if (!nonce) {
          writeJson(response, 400, {
            success: false,
            errorCode: 'SYS_002',
            message: 'Missing widget nonce',
          });
          return true;
        }

        const replayKey = `${matchedConfig.tenantCode}:${nonce}`;
        if (state.usedWidgetNonces.has(replayKey)) {
          writeJson(response, 409, {
            success: false,
            errorCode: 'AUTH_024',
            message: 'Widget nonce already used',
          });
          return true;
        }
        state.usedWidgetNonces.add(replayKey);

        writeJson(response, 200, {
          success: true,
          data: {
            accessToken: 'jwt-widget-customer-access',
            refreshToken: 'jwt-widget-customer-refresh',
            tokenType: 'Bearer',
            expiresIn: 1800,
            refreshExpiresIn: 1800,
            userId: 'usr-widget-1',
            email: typeof body.email === 'string' ? body.email : '',
            fullName: typeof body.fullName === 'string' ? body.fullName : 'Nguyễn Văn Khách',
            roles: ['END_USER'],
            primaryRole: 'END_USER',
            tenantCode: matchedConfig.tenantCode,
          },
        });
        return true;
      }

      // Lobby Display REST snapshot and SSE stream
      if (request.method === 'GET' && pathName === '/api/v1/public/queue/display') {
        writeJson(response, 200, {
          success: true,
          data: state.lobbyDisplay,
        });
        return true;
      }

      if (request.method === 'GET' && pathName === '/api/v1/public/queue/display/stream') {
        sse.handleLobbyStream(response, state);
        return true;
      }

      // Mobile QR Check-in Resolve, Appointment Check-in, and Walk-in Check-in
      if (request.method === 'GET' && pathName === '/api/v1/public/check-in/resolve') {
        const token = requestUrl.searchParams.get('token')?.trim() ?? '';
        const point = state.receptionPointsByToken.get(token);
        if (!point) {
          writeJson(response, 400, {
            success: false,
            errorCode: 'CHECKIN_004',
            message: 'Invalid reception QR token',
          });
          return true;
        }
        if (point.status === 'EXPIRED') {
          writeJson(response, 400, {
            success: false,
            errorCode: 'CHECKIN_005',
            message: 'Dynamic reception QR expired',
          });
          return true;
        }
        if (point.status === 'INACTIVE') {
          writeJson(response, 400, {
            success: false,
            errorCode: 'CHECKIN_003',
            message: 'Reception point is inactive',
          });
          return true;
        }
        writeJson(response, 200, {
          success: true,
          data: point,
        });
        return true;
      }

      if (request.method === 'POST' && pathName === '/api/v1/public/check-in/appointment') {
        const body = await readJsonBody(request);
        state.appointmentCheckInCalls.push(body);
        const token = typeof body.receptionQrToken === 'string' ? body.receptionQrToken.trim() : '';
        const point = state.receptionPointsByToken.get(token);
        if (!point) {
          writeJson(response, 400, {
            success: false,
            errorCode: 'CHECKIN_004',
            message: 'Invalid reception QR token',
          });
          return true;
        }
        if (point.status === 'EXPIRED' || state.expiredCheckInSubmitTokens.has(token)) {
          writeJson(response, 400, {
            success: false,
            errorCode: 'CHECKIN_005',
            message: 'Dynamic reception QR expired',
          });
          return true;
        }
        if (state.appointmentCheckInFailure) {
          const failure = state.appointmentCheckInFailure;
          writeJson(response, failure.status, {
            success: false,
            errorCode: failure.errorCode,
            message: failure.message,
            ...(failure.data ? { data: failure.data } : {}),
          });
          return true;
        }

        state.ticketSeq += 1;
        const ticketCode = `A${String(state.ticketSeq).padStart(3, '0')}`;
        const issued: MockPublicTicketRecord = {
          id: `tkt-${state.ticketSeq}`,
          ticketCode,
          sequenceNumber: state.ticketSeq,
          workDate: new Date().toISOString().slice(0, 10),
          serviceId: state.services[0]?.id ?? 'svc-1',
          serviceCode: state.services[0]?.serviceCode ?? 'SVC-0001',
          serviceName: state.services[0]?.serviceName ?? 'Khám tổng quát',
          serviceStandardDuration: state.services[0]?.standardDuration ?? 30,
          appointmentCode: typeof body.appointmentId === 'string' ? body.appointmentId : null,
          receptionPointId: point.receptionPointId,
          receptionPointName: point.pointName,
          counterLabel: null,
          recallCount: 0,
          version: 1,
          autoCompleted: false,
          actualDuration: null,
          customerType: 'APPOINTMENT',
          status: 'WAITING',
          currentServingNumber: 'A001',
          queuePosition: 1,
          peopleAheadCount: 1,
          estimatedWaitMinutes: 10,
          approachingTurnAlert: true,
          feedbackToken: null,
          feedbackExpiresAt: null,
          issuedAt: new Date().toISOString(),
          calledAt: null,
          servedAt: null,
          completedAt: null,
          customerName: 'Nguyễn Bí Mật',
          customerPhone: '0909888777',
          providerName: 'Bác sĩ Riêng Tư',
        };
        state.tickets.set(ticketCode, issued);
        writeJson(response, 200, { success: true, data: issued });
        return true;
      }

      if (request.method === 'POST' && pathName === '/api/v1/public/check-in/walk-in') {
        const body = await readJsonBody(request);
        state.walkInCheckInCalls.push(body);
        const token = typeof body.receptionQrToken === 'string' ? body.receptionQrToken.trim() : '';
        const point = state.receptionPointsByToken.get(token);
        if (!point) {
          writeJson(response, 400, {
            success: false,
            errorCode: 'CHECKIN_004',
            message: 'Invalid reception QR token',
          });
          return true;
        }
        if (point.status === 'EXPIRED' || state.expiredCheckInSubmitTokens.has(token)) {
          writeJson(response, 400, {
            success: false,
            errorCode: 'CHECKIN_005',
            message: 'Dynamic reception QR expired',
          });
          return true;
        }

        const phone = typeof body.customerPhone === 'string' ? body.customerPhone.trim() : '';
        if (state.walkInDuplicatePhones.has(phone)) {
          writeJson(response, 409, {
            success: false,
            errorCode: 'TICKET_015',
            message: 'Duplicate active walk-in ticket for phone and service',
          });
          return true;
        }

        const requestedServiceId =
          typeof body.serviceId === 'string' && body.serviceId.trim()
            ? body.serviceId.trim()
            : (point.scopedService?.id ?? state.services[0]?.id ?? 'svc-1');
        const matchedService =
          state.services.find((svc) => svc.id === requestedServiceId) ?? state.services[0];

        state.ticketSeq += 1;
        const ticketCode = `W${String(state.ticketSeq).padStart(3, '0')}`;
        const issued: MockPublicTicketRecord = {
          id: `tkt-${state.ticketSeq}`,
          ticketCode,
          sequenceNumber: state.ticketSeq,
          workDate: new Date().toISOString().slice(0, 10),
          serviceId: matchedService?.id ?? requestedServiceId,
          serviceCode: matchedService?.serviceCode ?? 'SVC-0001',
          serviceName: matchedService?.serviceName ?? 'Khám tổng quát',
          serviceStandardDuration: matchedService?.standardDuration ?? 30,
          appointmentCode: null,
          receptionPointId: point.receptionPointId,
          receptionPointName: point.pointName,
          counterLabel: null,
          recallCount: 0,
          version: 1,
          autoCompleted: false,
          actualDuration: null,
          customerType: 'WALK_IN',
          status: 'WAITING',
          currentServingNumber: 'W001',
          queuePosition: 2,
          peopleAheadCount: 2,
          estimatedWaitMinutes: 15,
          approachingTurnAlert: false,
          feedbackToken: null,
          feedbackExpiresAt: null,
          issuedAt: new Date().toISOString(),
          calledAt: null,
          servedAt: null,
          completedAt: null,
          customerName: typeof body.customerName === 'string' ? body.customerName : 'Khách Bí Mật',
          customerPhone: phone,
          providerName: 'Bác sĩ Riêng Tư',
        };
        state.tickets.set(ticketCode, issued);
        const existingList = state.ticketRecoverByPhone.get(phone) ?? [];
        state.ticketRecoverByPhone.set(phone, [...existingList, ticketCode]);
        writeJson(response, 200, { success: true, data: issued });
        return true;
      }

      // Queue Ticket phone recovery, SSE stream, and single snapshot
      if (request.method === 'GET' && pathName === '/api/v1/public/tickets/recover') {
        const phone = requestUrl.searchParams.get('customerPhone')?.trim() ?? '';
        const codes = state.ticketRecoverByPhone.get(phone) ?? [];
        const matched = codes
          .map((code) => state.tickets.get(code))
          .filter((item): item is MockPublicTicketRecord => Boolean(item));

        if (matched.length === 0) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'TICKET_009',
            message: 'No active tickets found for phone',
          });
          return true;
        }

        writeJson(response, 200, {
          success: true,
          data: matched,
        });
        return true;
      }

      const ticketStreamMatch = /^\/api\/v1\/public\/tickets\/([^/]+)\/stream$/.exec(pathName);
      if (request.method === 'GET' && ticketStreamMatch) {
        const ticketCode = decodeURIComponent(ticketStreamMatch[1] ?? '');
        sse.handlePublicTicketStream(ticketCode, response, state);
        return true;
      }

      const ticketSnapshotMatch = /^\/api\/v1\/public\/tickets\/([^/]+)$/.exec(pathName);
      if (request.method === 'GET' && ticketSnapshotMatch) {
        const ticketCode = decodeURIComponent(ticketSnapshotMatch[1] ?? '');
        const prevCount = state.ticketSnapshotFetchCounts.get(ticketCode) ?? 0;
        state.ticketSnapshotFetchCounts.set(ticketCode, prevCount + 1);

        const ticket = state.tickets.get(ticketCode);
        if (!ticket) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'TICKET_001',
            message: 'Ticket not found',
          });
          return true;
        }

        writeJson(response, 200, {
          success: true,
          data: ticket,
        });
        return true;
      }

      const publicFeedbackMatch = /^\/api\/v1\/public\/feedback\/([^/]+)$/.exec(pathName);
      if (publicFeedbackMatch) {
        const token = decodeURIComponent(publicFeedbackMatch[1] ?? '');
        const hasPublicFeedbackState =
          state.feedbackForms.has(token) ||
          state.feedbackFailures.has(token) ||
          state.feedbackSubmittedTokens.has(token);

        if (hasPublicFeedbackState) {
          if (request.method === 'GET') {
            const failure = state.feedbackFailures.get(token);
            if (failure) {
              writeJson(response, failure.status, {
                success: false,
                errorCode: failure.errorCode,
                message: failure.message,
              });
              return true;
            }
            if (state.feedbackSubmittedTokens.has(token)) {
              writeJson(response, 409, {
                success: false,
                errorCode: 'FEEDBACK_003',
                message: 'Feedback already submitted',
              });
              return true;
            }
            const form = state.feedbackForms.get(token);
            if (!form) {
              writeJson(response, 404, {
                success: false,
                errorCode: 'FEEDBACK_001',
                message: 'Feedback link not found',
              });
              return true;
            }
            writeJson(response, 200, { success: true, data: form });
            return true;
          }

          if (request.method === 'POST') {
            const body = await readJsonBody(request);
            const failure = state.feedbackFailures.get(token);
            if (failure) {
              writeJson(response, failure.status, {
                success: false,
                errorCode: failure.errorCode,
                message: failure.message,
              });
              return true;
            }
            if (state.feedbackSubmittedTokens.has(token)) {
              writeJson(response, 409, {
                success: false,
                errorCode: 'FEEDBACK_003',
                message: 'Feedback already submitted',
              });
              return true;
            }
            const form = state.feedbackForms.get(token);
            if (!form) {
              writeJson(response, 404, {
                success: false,
                errorCode: 'FEEDBACK_001',
                message: 'Feedback link not found',
              });
              return true;
            }
            state.feedbackSubmittedTokens.add(token);
            state.feedbackSubmitCalls.push({ token, body });
            writeJson(response, 200, {
              success: true,
              data: {
                ...form,
                ratingScore: typeof body.ratingScore === 'number' ? body.ratingScore : null,
              },
            });
            return true;
          }
        }
      }

      return false;
    },
  ];
}
